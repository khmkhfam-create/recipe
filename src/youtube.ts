/**
 * YouTube の URL から、動画の番号(11文字)を取り出す。
 * ふつうの動画・ショート・youtu.be・ライブ・埋め込み に対応。YouTube でなければ null。
 */
export function youTubeId(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let id: string | null = null;
  if (host === 'youtu.be') {
    id = u.pathname.split('/')[1] ?? null;
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else id = u.pathname.match(/^\/(?:shorts|live|embed|v)\/([^/]+)/)?.[1] ?? null;
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

/**
 * サムネイル画像の場所。大きいものから順に。
 * maxresdefault / hq720 は 横長(16:9)で 上下の黒い帯がないが、ない動画もある。
 * sddefault / hqdefault は どの動画にもあるが、上下に黒い帯が入ることがある。
 */
export function thumbnailCandidates(id: string): { url: string; mayHaveBars: boolean }[] {
  return [
    { url: `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`, mayHaveBars: false },
    { url: `https://i.ytimg.com/vi/${id}/hq720.jpg`, mayHaveBars: false },
    { url: `https://i.ytimg.com/vi/${id}/sddefault.jpg`, mayHaveBars: true },
    { url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, mayHaveBars: true },
  ];
}

/** サムネイル画像を取ってくる。取れなければ null(電波がないときなど) */
export async function fetchThumbnail(id: string): Promise<{ blob: Blob; mayHaveBars: boolean } | null> {
  for (const c of thumbnailCandidates(id)) {
    try {
      const res = await fetch(c.url, { mode: 'cors' });
      if (res.ok) return { blob: await res.blob(), mayHaveBars: c.mayHaveBars };
    } catch {
      // 電波がない など。次を試しても同じなので やめる
      return null;
    }
  }
  return null;
}

/**
 * 動画の題名を、YouTube の公式の窓口(oEmbed)から もらう。もらえなければ null。
 * 送るのは 動画の URL だけ。キーや ログインは いらない。
 */
export async function fetchVideoTitle(id: string): Promise<string | null> {
  try {
    const watch = `https://www.youtube.com/watch?v=${id}`;
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`, { mode: 'cors' });
    if (!res.ok) return null;
    const data: unknown = await res.json();
    const title = (data as { title?: unknown })?.title;
    return typeof title === 'string' && title.trim() ? title.trim() : null;
  } catch {
    return null;
  }
}
