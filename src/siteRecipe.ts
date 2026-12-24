// レシピサイトから 材料と作り方を 取りこむ(段階4の のこり)。
// スマホから サイトの ページは 直接 読めないので、あなたの Google の中の「取りこみ係」(gas/torikomi.gs)に たのむ。
// 取りこむのは、利用規約で「自分で使うのは よい」と 読める サイトだけ(README に しらべた けっか)。

/** 取りこんでよい サイト(gas/torikomi.gs の SITES と 同じにする。テストで たしかめる) */
export const SITES: { host: string; name: string; path: RegExp }[] = [
  { host: 'www.kurashiru.com', name: 'クラシル', path: /^\/recipes\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/?$/ },
  { host: 'www.kyounoryouri.jp', name: 'みんなのきょうの料理', path: /^\/recipe\/\d+(_[^/]*)?\.html$/ },
  { host: 'www.lettuceclub.net', name: 'レタスクラブ', path: /^\/recipe\/dish\/\d+\/?$/ },
  { host: 'park.ajinomoto.co.jp', name: '味の素パーク', path: /^\/recipe\/card\/\d+\/?$/ },
  { host: 'www.kikkoman.co.jp', name: 'キッコーマン', path: /^\/homecook\/search\/recipe\/\d+\/?(index\.html)?$/ },
  { host: 'www.orangepage.net', name: 'オレンジページ', path: /^\/recipes\/(detail_)?\d+\/?$/ },
  { host: 'cookpad.com', name: 'クックパッド', path: /^\/jp\/recipes\/\d+\/?$/ },
];

/** 取りこまない サイトと、そのわけ(リンクを 入れたときに 教える) */
const NOT_SITES: { host: RegExp; name: string; why: string }[] = [
  { host: /(^|\.)recipe\.rakuten\.co\.jp$/, name: '楽天レシピ', why: 'サイトの きまりで、自分で 使うのも 取りこめません' },
  { host: /(^|\.)oceans-nadia\.com$/, name: 'Nadia', why: 'サイトの きまりで、自分で 使うのも 取りこめません' },
  { host: /(^|\.)sirogohan\.com$/, name: '白ごはん.com', why: 'サイトの きまりで、自分で 使うのも 取りこめません' },
  { host: /(^|\.)delishkitchen\.tv$/, name: 'デリッシュキッチン', why: 'サイトの きまりが どちらとも 読めるので、取りこまない ことにしました' },
  { host: /(^|\.)erecipe\.woman\.excite\.co\.jp$/, name: 'E・レシピ', why: 'サイトの きまりを たしかめられなかったので、取りこみません' },
];

/** www の ない リンクも 受けつける */
const NO_WWW = new Set(SITES.filter((s) => s.host.startsWith('www.')).map((s) => s.host.slice(4)));

/** 取りこめる レシピの ページなら、きれいにした リンクと サイトの 名前を 返す */
export function siteRecipeUrl(raw: string): { url: string; site: string } | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  let host = u.hostname.toLowerCase();
  if (NO_WWW.has(host)) host = 'www.' + host;
  const site = SITES.find((s) => s.host === host && s.path.test(u.pathname));
  return site ? { url: `https://${host}${u.pathname}`, site: site.name } : null;
}

/** 取りこまない サイトの リンクなら、その わけ */
export function notSiteReason(raw: string): string | null {
  let host: string;
  try {
    host = new URL(raw.trim()).hostname.toLowerCase();
  } catch {
    return null;
  }
  const n = NOT_SITES.find((s) => s.host.test(host));
  return n ? `${n.name}は、${n.why}。` : null;
}

// ---------- 取りこみ係 ----------

/** 取りこみ係の アドレスと、アプリの 合言葉 */
export interface Fetcher {
  url: string;
  key: string;
}

/** Apps Script の「ウェブアプリ」の アドレスか */
export function isFetcherUrl(url: string): boolean {
  return /^https:\/\/script\.google\.com\/(a\/[^/]+\/)?macros\/s\/[A-Za-z0-9_-]{20,}\/exec$/.test(url.trim());
}

/** 新しい 合言葉(43文字) */
export function newFetcherKey(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** 取りこみ係が 返す レシピ */
export interface SiteRecipe {
  name: string;
  /** 何人分(なければ 空) */
  yield: string;
  ingredients: string[];
  steps: string[];
  image?: { type: string; data: string };
}

export type SiteError = 'network' | 'access' | 'key' | 'site' | 'notfound' | 'norecipe' | 'fetch' | 'server' | 'old';

export type SiteResult = { ok: true; site: string; recipe: SiteRecipe } | { ok: false; error: SiteError; status?: number };

/** いまの アプリが わかる 取りこみ係の 版 */
const FETCHER_VERSION = 2;

async function callFetcher(f: Fetcher, body: object, fetchFn: typeof fetch): Promise<Record<string, unknown> | SiteError> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 40000);
  let res: Response;
  try {
    // text/plain で送ると、ブラウザの 下しらべ(preflight)が いらない
    res = await fetchFn(f.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...body, key: f.key }),
      signal: ctrl.signal,
      credentials: 'omit',
    });
  } catch {
    return 'network';
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) return res.status === 404 ? 'access' : 'server';
  try {
    const data: unknown = await res.json();
    return data && typeof data === 'object' ? (data as Record<string, unknown>) : 'server';
  } catch {
    // 「だれでも」に なっていないと、Google の ログインの ページが 返ってくる
    return 'access';
  }
}

const ERRORS: SiteError[] = ['key', 'site', 'notfound', 'norecipe', 'fetch', 'server'];
const asError = (d: Record<string, unknown>): SiteError => (ERRORS.includes(d.error as SiteError) ? (d.error as SiteError) : 'server');

/** 取りこみ係に つながるか ためす(はじめての ときは、この 合言葉を 係が おぼえる) */
export async function pingFetcher(f: Fetcher, fetchFn: typeof fetch = fetch): Promise<{ ok: true } | { ok: false; error: SiteError }> {
  const d = await callFetcher(f, { ping: true }, fetchFn);
  if (typeof d === 'string') return { ok: false, error: d };
  if (d.ok !== true) return { ok: false, error: asError(d) };
  if (typeof d.version !== 'number' || d.version < FETCHER_VERSION) return { ok: false, error: 'old' };
  return { ok: true };
}

const strs = (x: unknown, max: number): string[] =>
  Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string' && s.trim() !== '').map((s) => s.trim().slice(0, 1000)).slice(0, max) : [];

/** レシピの ページを 1まい 読んでもらう */
export async function fetchSiteRecipe(f: Fetcher, pageUrl: string, fetchFn: typeof fetch = fetch): Promise<SiteResult> {
  const d = await callFetcher(f, { url: pageUrl }, fetchFn);
  if (typeof d === 'string') return { ok: false, error: d };
  if (d.ok !== true) {
    const error = asError(d);
    // アプリは 取りこめる サイトだと 思っているのに 係が ことわるのは、係が 古いから(あとから 足した サイト)
    if (error === 'site' && siteRecipeUrl(pageUrl)) return { ok: false, error: 'old' };
    return { ok: false, error, status: typeof d.status === 'number' ? d.status : undefined };
  }
  const r = (d.recipe ?? {}) as Record<string, unknown>;
  const img = r.image as Record<string, unknown> | undefined;
  const recipe: SiteRecipe = {
    name: typeof r.name === 'string' ? r.name.trim().slice(0, 100) : '',
    yield: typeof r.yield === 'string' ? r.yield.trim().slice(0, 30) : '',
    ingredients: strs(r.ingredients, 100),
    steps: strs(r.steps, 60),
  };
  if (img && typeof img.type === 'string' && /^image\/(jpeg|png|webp|gif)$/.test(img.type) && typeof img.data === 'string') {
    recipe.image = { type: img.type, data: img.data };
  }
  return { ok: true, site: typeof d.site === 'string' ? d.site : '', recipe };
}

export function siteErrorMessage(e: SiteError, status?: number, site?: string): string {
  switch (e) {
    case 'network':
      return '取りこみ係に つながりませんでした。電波の あるところで、もう一度 ためしてください。';
    case 'access':
      return '取りこみ係に 入れませんでした。デプロイの「アクセスできるユーザー」が「全員」に なっているか、アドレスが 合っているか たしかめてください。';
    case 'key':
      return '取りこみ係が、ほかの 合言葉を おぼえています。Apps Script で「forgetKey」を 1回 動かしてから、もう一度 つないでください。';
    case 'site':
      return 'このリンクは、取りこめる サイトの レシピの ページでは ありません。';
    case 'notfound':
      return 'レシピの ページが 見つかりませんでした。リンクが 古いのかもしれません。';
    case 'norecipe':
      return site === 'クックパッド'
        ? 'ページの中に、レシピの データが 見つかりませんでした。クックパッドの プレミアム（有料）の レシピは、取りこめません。'
        : 'ページの中に、レシピの データが 見つかりませんでした。';
    case 'fetch':
      return `サイトが ページを 見せてくれませんでした${status ? `（${status}）` : ''}。時間を おいて ためすか、手で 入れてください。`;
    case 'old':
      return '取りこみ係が 古いようです。README の「プログラムを 新しくするとき」の とおりに、プログラムを 貼りかえて デプロイしなおしてください。';
    default:
      return '取りこみ係で うまく いきませんでした。時間を おいて、もう一度 ためしてください。';
  }
}

// ---------- 取りこんだ レシピを、欄に入れる形に する ----------

/** 材料と作り方の 文 */
export function siteRecipeTexts(r: SiteRecipe): { ingredientsText: string; steps: string } {
  const ingredientsText = r.ingredients.length ? [...(r.yield ? [`材料（${r.yield}）`] : []), ...r.ingredients].join('\n') : '';
  let n = 0;
  const steps = r.steps.map((s) => (/^【.*】$/.test(s) ? s : `${++n}. ${s}`)).join('\n');
  return { ingredientsText, steps };
}

/** 取りこんだ レシピを、空の欄にだけ 入れる */
export function fillFromSite(
  r: SiteRecipe,
  site: string,
  current: { ingredientsText?: string; steps?: string },
): { patch: { ingredientsText?: string; steps?: string }; filled: boolean; note: string } {
  const t = siteRecipeTexts(r);
  const patch: { ingredientsText?: string; steps?: string } = {};
  if (t.ingredientsText && !(current.ingredientsText ?? '').trim()) patch.ingredientsText = t.ingredientsText;
  if (t.steps && !(current.steps ?? '').trim()) patch.steps = t.steps;
  const what = [patch.ingredientsText && '材料', patch.steps && '作り方'].filter(Boolean).join('と');
  const from = site ? `${site}から` : 'サイトから';
  if (what) return { patch, filled: true, note: `${from}、${what}を入れました。ちがうところは 直してください。` };
  if (!t.ingredientsText && !t.steps) return { patch, filled: false, note: `${from} 材料と作り方を 取りだせませんでした。` };
  return { patch, filled: false, note: '材料と作り方は、もう入っています。' };
}

/** 取りこんだ 写真を Blob に する */
export function siteImageBlob(img: { type: string; data: string }): Blob {
  const bin = atob(img.data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: img.type });
}
