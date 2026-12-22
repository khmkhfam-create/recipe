/** 文字のゆれをそろえる(全角英数字→半角、前後の空白をとる、空白を1つにまとめる) */
export function normalize(s: string): string {
  return s.normalize('NFKC').replace(/\s+/g, ' ').trim();
}

/** 同じもの(ゆれをそろえたら同じ)がなければ、うしろに足す */
export function addUnique(list: string[], item: string): string[] {
  const v = normalize(item);
  if (!v) return list;
  if (list.some((x) => normalize(x) === v)) return list;
  return [...list, v];
}

/** 文の中から、さいしょの URL を取り出す(「おいしい! https://…」など) */
export function extractUrl(text: string): string | null {
  const m = text.match(/https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'*+,;=%]+/);
  if (!m) return null;
  // 文の終わりの 「.」「,」「!」 などは URL に入れない
  return m[0].replace(/[.,;:!?'\]]+$/, '');
}

/** リンクとして開いてよい URL か(http / https だけ) */
export function isWebUrl(s: string): boolean {
  try {
    const u = new URL(s.trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

const SITES: [RegExp, string][] = [
  [/(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/, 'YouTube'],
  [/(^|\.)instagram\.com$/, 'Instagram'],
  [/(^|\.)tiktok\.com$/, 'TikTok'],
  [/(^|\.)(x\.com|twitter\.com|t\.co)$/, 'X'],
  [/(^|\.)threads\.(net|com)$/, 'Threads'],
  [/(^|\.)(facebook\.com|fb\.watch)$/, 'Facebook'],
  [/(^|\.)(pinterest\.[a-z.]+|pin\.it)$/, 'Pinterest'],
  [/(^|\.)lemon8-app\.com$/, 'Lemon8'],
  [/(^|\.)cookpad\.com$/, 'クックパッド'],
  [/(^|\.)kurashiru\.com$/, 'クラシル'],
  [/(^|\.)delishkitchen\.tv$/, 'デリッシュキッチン'],
  [/(^|\.)oceans-nadia\.com$/, 'Nadia'],
];

/** URL から、サイトの名前を作る(知らないサイトは ドメイン名) */
export function siteLabel(url: string): string {
  let host: string;
  try {
    host = new URL(url.trim()).hostname.toLowerCase();
  } catch {
    return '';
  }
  for (const [re, label] of SITES) if (re.test(host)) return label;
  return host.replace(/^www\./, '');
}

/** 日付を 「2026/12/22」 の形にする */
export function formatDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

/** 新しい番号を作る */
export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    try {
      return crypto.randomUUID();
    } catch {
      // http のときは使えないので、下の方法にする
    }
  }
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
