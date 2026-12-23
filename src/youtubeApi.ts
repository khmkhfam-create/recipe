// YouTube の公式の窓口(YouTube Data API)から、動画の題名と説明をもらう。
// 鍵(API キー)は スマホの中だけに保存する。送るのは 動画の番号と 鍵だけ。

export interface VideoInfo {
  title: string;
  description: string;
}

/** うまくいかなかった わけ */
export type VideoInfoError = 'bad-key' | 'not-enabled' | 'referrer' | 'quota' | 'not-found' | 'offline' | 'other';

export type VideoInfoResult = { ok: true; info: VideoInfo } | { ok: false; error: VideoInfoError };

/** 鍵を ためすときに使う 動画(YouTube で いちばん はじめに公開された動画) */
export const TEST_VIDEO_ID = 'jNQXAC9IVRw';

/** Google の鍵らしい形か(「AIza」で始まる 39文字) */
export function isLikelyApiKey(key: string): boolean {
  return /^AIza[0-9A-Za-z_-]{35}$/.test(key.trim());
}

/** 鍵を 画面に出すときは、うしろの 4文字だけ見せる */
export function maskKey(key: string): string {
  return key.length > 8 ? `AIza…${key.slice(-4)}` : '…';
}

/** うまくいかなかったときの 答えから、わけを読みとる */
export function readError(status: number, body: unknown): VideoInfoError {
  const err = (body as { error?: { message?: unknown; errors?: { reason?: unknown }[]; details?: { reason?: unknown }[] } })?.error;
  const reasons = [...(err?.errors ?? []), ...(err?.details ?? [])].map((e) => String(e?.reason ?? ''));
  const message = String(err?.message ?? '');
  const has = (...words: string[]) => words.some((w) => reasons.includes(w));
  if (has('quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded', 'RATE_LIMIT_EXCEEDED')) return 'quota';
  if (has('API_KEY_HTTP_REFERRER_BLOCKED') || /referer|referrer/i.test(message)) return 'referrer';
  if (has('accessNotConfigured', 'SERVICE_DISABLED', 'API_KEY_SERVICE_BLOCKED') || /has not been used|is disabled|are blocked/i.test(message)) return 'not-enabled';
  if (has('keyInvalid', 'API_KEY_INVALID', 'badRequest') && /key/i.test(message + reasons.join(' '))) return 'bad-key';
  if (status === 400 && /api key/i.test(message)) return 'bad-key';
  if (status === 404) return 'not-found';
  return 'other';
}

/** 動画の題名と説明を もらう */
export async function fetchVideoInfo(videoId: string, key: string, fetchFn: typeof fetch = fetch): Promise<VideoInfoResult> {
  const url =
    'https://www.googleapis.com/youtube/v3/videos?part=snippet' +
    `&id=${encodeURIComponent(videoId)}&key=${encodeURIComponent(key.trim())}` +
    '&fields=' +
    encodeURIComponent('items(snippet(title,description))');
  let res: Response;
  try {
    res = await fetchFn(url, { mode: 'cors' });
  } catch {
    return { ok: false, error: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'other' };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // 中身が読めないときは、下で「その他」にする
  }
  if (!res.ok) return { ok: false, error: readError(res.status, body) };
  const snippet = (body as { items?: { snippet?: { title?: unknown; description?: unknown } }[] })?.items?.[0]?.snippet;
  if (!snippet) return { ok: false, error: 'not-found' };
  return {
    ok: true,
    info: {
      title: typeof snippet.title === 'string' ? snippet.title : '',
      description: typeof snippet.description === 'string' ? snippet.description : '',
    },
  };
}

/** わけを、やさしい文にする */
export function errorMessage(e: VideoInfoError): string {
  switch (e) {
    case 'bad-key':
      return '鍵が ちがうようです。コピーした鍵を、もう一度 貼りつけてください。';
    case 'not-enabled':
      return 'Google のページで「YouTube Data API v3」を 有効にしていないか、鍵の「API の制限」に 入っていないようです。';
    case 'referrer':
      return '鍵の「ウェブサイトの制限」に、このアプリのアドレスが 入っていないようです。';
    case 'quota':
      return '今日 使える回数を こえました。あしたになると、また使えます。';
    case 'not-found':
      return '動画が見つかりませんでした。消された動画や、非公開の動画かもしれません。';
    case 'offline':
      return '電波がないため、動画の説明を 取れませんでした。';
    default:
      return '動画の説明を 取れませんでした。時間をおいて、もう一度ためしてください。';
  }
}
