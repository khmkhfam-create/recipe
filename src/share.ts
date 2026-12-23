// ほかのアプリから「共有」で受け取ったものを、整理する しくみ
import { extractUrl } from './text';
import type { Recipe, TextField } from './types';
import { youTubeId } from './youtube';

/** 共有で受け取ったもの(Android では、URL が text に入ってくることが多い) */
export interface Shared {
  title: string;
  text: string;
  url: string;
  /** 画像(スクリーンショットなど) */
  images?: Blob[];
}

/** アドレスの ?title=…&text=…&url=… から、共有されたものを取り出す。なければ null */
export function readShareParams(search: string): Shared | null {
  const p = new URLSearchParams(search);
  const s: Shared = { title: p.get('title') ?? '', text: p.get('text') ?? '', url: p.get('url') ?? '' };
  return s.title.trim() || s.text.trim() || s.url.trim() ? s : null;
}

// ---------- アプリが開いたときに、共有されたものを 1回だけ受け取る ----------

let pending: Shared | null = null;
/** sw.js が しまっておいた 共有のものを 取り出しているところ */
let loading: Promise<void> | null = null;

/** sw.js が しまっておいた 共有のもの(画像も)を 取り出して、しまった場所は 空にする */
async function takeSharedFromCache(): Promise<Shared | null> {
  if (!('caches' in window) || !(await caches.has('recipe-cho-share'))) return null;
  const cache = await caches.open('recipe-cho-share');
  try {
    const metaRes = await cache.match('./shared/meta');
    if (!metaRes) return null;
    const meta = (await metaRes.json()) as { title?: string; text?: string; url?: string; count?: number };
    const images: Blob[] = [];
    for (let i = 0; i < (meta.count ?? 0); i++) {
      const r = await cache.match(`./shared/${i}`);
      if (r) images.push(await r.blob());
    }
    const s: Shared = { title: meta.title ?? '', text: meta.text ?? '', url: meta.url ?? '', images };
    return s.title.trim() || s.text.trim() || s.url.trim() || images.length ? s : null;
  } finally {
    for (const k of await cache.keys()) await cache.delete(k);
  }
}

/** アプリが開いたときに呼ぶ。共有で開いたなら、受け取って「共有の画面」にする */
export function captureShare(): void {
  if (new URLSearchParams(location.search).get('shared') === '1') {
    // 画像つきの共有は、sw.js が しまっておいたものを 取り出す
    loading = takeSharedFromCache()
      .then((s) => {
        pending = s;
      })
      .catch(() => {})
      .finally(() => {
        loading = null;
      });
  } else {
    const s = readShareParams(location.search);
    if (!s) return;
    pending = s;
  }
  // アドレスから ?… を消す(開き直したときに、もう一度 受け取らないように)
  history.replaceState({ depth: 0 }, '', location.pathname + '#/share');
}

export const getPendingShare = (): Shared | null => pending;
/** 共有のものを 取り出している途中なら、終わるまで待てる Promise */
export const sharePending = (): Promise<void> | null => loading;

/** テスト用 */
export function setPendingShare(s: Shared | null): void {
  pending = s;
}

// ---------- 登録の画面に、はじめから入れておくもの ----------

export interface NewDraft {
  name: string;
  /** name が 自動で入れたものか(自動のものなら、YouTube の題名で 入れかえてよい) */
  autoName: boolean;
  url: string;
  ingredientsText: string;
  steps: string;
  memo: string;
  /** 記録の画像にして、文字を読む 画像 */
  images?: Blob[];
}

let draft: NewDraft | null = null;
export const setNewDraft = (d: NewDraft | null): void => {
  draft = d;
};
export const peekNewDraft = (): NewDraft | null => draft;

// ---------- 編集の画面を開いたら すぐ 文字を読む ----------

/** どのレシピの、どの記録の画像を読むか */
export interface OcrRequest {
  recipeId: string;
  recordIds: string[];
  /** 記録の画像にする前の もとの画像(あれば こちらを読む。recordIds と同じ順) */
  originals?: Blob[];
}
let ocrRequest: OcrRequest | null = null;
export const setOcrRequest = (r: OcrRequest | null): void => {
  ocrRequest = r;
};
export const peekOcrRequest = (): OcrRequest | null => ocrRequest;

// ---------- URL ----------

/** あとで消してよい、追跡用の しるし(?si=… など) */
const TRACKING = /^(utm_[a-z]+|si|igsh|igshid|fbclid|gclid|feature|is_from_webapp|sender_device|_r|_t|ref_src|ref_url|s)$/i;

/**
 * URL を きれいにする。
 * ・「#:~:text=…」(Chrome で選んだ文の場所)をとる
 * ・追跡用のしるし(?si=… ?utm_source=… など)をとる
 */
export function cleanUrl(raw: string): string {
  const s = raw.trim();
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return s;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return s;
  let changed = false;
  const i = u.hash.indexOf(':~:');
  if (i >= 0) {
    u.hash = u.hash.slice(0, i).replace(/#$/, '');
    changed = true;
  }
  for (const key of [...u.searchParams.keys()]) {
    // 「s」は X(Twitter)の追跡用。ほかのサイトでは 大事なこともあるので、X のときだけとる
    if (key === 's' && !/(^|\.)(x|twitter)\.com$/.test(u.hostname)) continue;
    if (TRACKING.test(key)) {
      u.searchParams.delete(key);
      changed = true;
    }
  }
  // なにも とらなかったときは、入れたままの形で返す(日本語の入った URL が %E3… にならないように)
  return changed ? u.toString() : s;
}

/** 同じページを指す URL か(http/https、www、最後の / 、追跡用のしるし のちがいは 気にしない) */
export function sameRecipeUrl(a: string, b: string): boolean {
  if (!a.trim() || !b.trim()) return false;
  const ya = youTubeId(a);
  const yb = youTubeId(b);
  if (ya || yb) return ya === yb;
  const key = (x: string) => {
    try {
      const u = new URL(cleanUrl(x));
      u.hash = '';
      return (u.hostname.replace(/^(www|m)\./, '') + u.pathname.replace(/\/+$/, '') + u.search).toLowerCase();
    } catch {
      return x.trim().toLowerCase();
    }
  };
  return key(a) === key(b);
}

/** 同じ URL のレシピを さがす */
export function findByUrl(recipes: Recipe[], url: string): Recipe[] {
  return url ? recipes.filter((r) => sameRecipeUrl(r.url, url)) : [];
}

// ---------- 題名・文 ----------

/** ページの題名を、料理名に使いやすくする(「… | クックパッド」のような サイト名をとる) */
export function cleanTitle(title: string): string {
  let t = title.replace(/\s+/g, ' ').trim();
  if (!t || extractUrl(t) === t) return '';
  // 「… | サイト名」「… 【クックパッド】…」「… by 作った人」の うしろをとる
  const cut = t.split(/\s[|｜]\s|｜|\s+【|\s+by\s/)[0].trim();
  if (cut) t = cut;
  return t;
}

/** 動画の題名を、料理名に使いやすくする(うしろの #ハッシュタグ をとる) */
export function cleanVideoTitle(title: string): string {
  const t = title.replace(/(\s*[#＃][^\s#＃]+)+\s*$/u, '').replace(/\s+/g, ' ').trim();
  return t || title.trim();
}

/** 共有された文から、URL と、まわりのカギかっこ を取りのぞく */
export function sharedBody(s: Shared): string {
  let t = s.text;
  for (let u = extractUrl(t); u; u = extractUrl(t)) t = t.replace(u, '');
  t = t.replace(/\r\n?/g, '\n').trim();
  const pairs: [string, string][] = [
    ['"', '"'],
    ['“', '”'],
    ['「', '」'],
  ];
  for (const [open, close] of pairs) {
    if (t.length > 2 && t.startsWith(open) && t.endsWith(close)) {
      t = t.slice(open.length, -close.length).trim();
      break;
    }
  }
  // 題名と同じ文だけなら、文は なしにする
  if (t && t === s.title.trim()) return '';
  return t;
}

const QTY =
  /([0-9０-９]|[一二三四五六七八九十半])\s*(g|ｇ|グラム|kg|ml|ｍｌ|cc|ｃｃ|個|本|枚|片|かけ|切れ|切|袋|パック|缶|合|カップ|束|株|玉|尾|房|丁|杯|人分)|大さじ|小さじ|大匙|小匙|少々|適量|適宜|ひとつまみ|お好みで|少量/i;
const STEP = /^\s*([0-9０-９]+\s*[.．、)）:：]|[①-⑳❶-❿➀-➉]|(step|ステップ|手順)\s*[0-9０-９])/i;
const ING_HEAD = /^\s*[【\[■●◆◇〈<＜（(★☆▼▽◎○・]?\s*(材料|ざいりょう)\s*($|[】\]〉>＞）)（(:：\s0-9０-９])/;
const STEP_HEAD = /^\s*[【\[■●◆◇〈<＜（(★☆▼▽◎○・]?\s*(作り方|つくり方|作りかた|手順)\s*($|[】\]〉>＞）)（(:：\s])/;

function lines(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

/** 見出しの かざりの記号をとる(「【材料】（2人分）」→「材料（2人分）」) */
function headText(line: string): string {
  return line.replace(/[【】\[\]〈〉<>＜＞■●◆◇★☆▼▽◎○]/g, '').trim();
}

/** 見出しの行か(「材料（2人分）」「【作り方】」など、短い行だけ) */
function isHead(line: string, re: RegExp): boolean {
  return line.length <= 20 && re.test(line);
}

/**
 * 文が どの欄に合いそうかを ためしに決める(あとで かえられる)。
 * 番号つきの行が多ければ 作り方、分量(大さじ・g など)の行が多ければ 材料、どちらでもなければ メモ。
 */
export function guessField(text: string): TextField {
  const ls = lines(text);
  if (ls.length === 0) return 'memo';
  if (isHead(ls[0], STEP_HEAD)) return 'steps';
  if (isHead(ls[0], ING_HEAD)) return 'ingredientsText';
  const step = ls.filter((l) => STEP.test(l)).length;
  const qty = ls.filter((l) => !STEP.test(l) && QTY.test(l) && l.length <= 40).length;
  const sentence = ls.filter((l) => !STEP.test(l) && /[。.]$/.test(l) && l.length > 12).length;
  if (step >= 2 || (step >= 1 && ls.length === 1)) return 'steps';
  if (qty >= 2 && qty >= ls.length / 2) return 'ingredientsText';
  if (ls.length === 1 && qty === 1) return 'ingredientsText';
  if (sentence >= 2 && sentence >= ls.length / 2) return 'steps';
  return 'memo';
}

/**
 * 「材料」と「作り方」の 見出しが両方ある文を、2つに分ける。分けられなければ null。
 * 見出しより前の文は rest に入れる。
 */
export function splitRecipeText(text: string): { ingredientsText: string; steps: string; rest: string } | null {
  const ls = text.replace(/\r\n?/g, '\n').split('\n');
  const ing = ls.findIndex((l) => isHead(l.trim(), ING_HEAD));
  const stp = ls.findIndex((l, i) => i > ing && isHead(l.trim(), STEP_HEAD));
  if (ing < 0 || stp < 0) return null;
  const block = (from: number, to: number) => ls.slice(from, to).join('\n').trim();
  // 「材料（2人分）」のように 数が入った見出しは、材料のほうに残す
  const head = /[0-9０-９]/.test(ls[ing]) ? headText(ls[ing]) + '\n' : '';
  const ingredientsText = (head + block(ing + 1, stp)).trim();
  const steps = block(stp + 1, ls.length);
  if (!ingredientsText || !steps) return null;
  return { ingredientsText, steps, rest: block(0, ing) };
}

/** 前の文のうしろに、1行あけて 書き足す */
export function appendText(current: string | undefined, add: string): string {
  const a = add.trim();
  const c = (current ?? '').trimEnd();
  if (!a) return c;
  return c ? `${c}\n\n${a}` : a;
}

export const FIELD_LABEL: Record<TextField, string> = {
  ingredientsText: '材料',
  steps: '作り方',
  memo: 'メモ',
};

// ---------- YouTube の 動画の説明から、材料と作り方を見つける ----------

/** レシピではない行(リンク、#ハッシュタグ、「02:02 材料紹介」のような 目次) */
const NOISE = /https?:\/\/|^[#＃]\S|^\d{1,2}:\d{2}(:\d{2})?(\s|$)/;
/** 区切りの線(ーーーー、====、────── など) */
const SEPARATOR = /^[-ー−‐―─━=＝_~〜＊*･・.。]{4,}$/;
/** 作り方の うしろに よく続く、レシピではない話 */
const AFTER_STEPS = /チャンネル登録|高評価|グッズ|ショップ|ストア|アプリ|お問い合わせ|お仕事|SNS|Instagram|インスタ|Twitter|ツイッター|TikTok|BGM|使用音源|撮影機材|メンバーシップ|クーポン|PR|提供/i;

/** 材料の行らしいか(「卵 2個」「塩...小さじ1」「しょうゆ：大さじ2」など) */
function isIngredientLine(l: string): boolean {
  if (!l || l.length > 45 || NOISE.test(l) || /。$/.test(l)) return false;
  if (STEP.test(l)) return false;
  return QTY.test(l) || /^[・\-*]?\s*[^\s、。]{1,20}(\.{2,}|…+|‥+|・{3,}|：|:|\s{2,}|　+)\S/.test(l);
}

/** 材料の中の 小さな見出しか(「【A】」「＜タレ＞」「■ソース」など) */
function isSubHead(l: string): boolean {
  return l.length <= 15 && /^[【\[＜<（(〈《■●◆◇☆★▼▽]/.test(l) && !NOISE.test(l);
}

/** 作り方の文らしいか */
function isStepLine(l: string): boolean {
  return STEP.test(l) || /[、。]/.test(l) || /(る|す|く|む|ぐ|つ|う|ぬ|ぶ|て|完成|できあがり|出来上がり)$/.test(l);
}

function tidy(ls: string[]): string {
  return ls
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * 動画の説明から、材料と作り方を見つける。見つからなければ null。
 * ・「材料」「作り方」の見出しがあれば、それを使う
 * ・見出しがなくても、分量の行が 3行以上つづくところを 材料、そのあとの文を 作り方にする
 * ・リンクや #ハッシュタグ、区切りの線、「チャンネル登録」などの話が来たら、そこで終わりにする
 */
export function recipeFromDescription(desc: string): { ingredientsText: string; steps: string } | null {
  const ls = desc.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim());
  const ingHead = ls.findIndex((l) => isHead(l, ING_HEAD));

  // 材料のところ [start, end)
  let start = -1;
  let end = -1;
  let headLine = '';
  if (ingHead >= 0) {
    start = ingHead + 1;
    if (/[0-9０-９]/.test(ls[ingHead])) headLine = headText(ls[ingHead]);
  } else {
    // 見出しがないときは、材料の行が いちばん長く つづくところを さがす
    let best = { s: -1, e: -1, n: 0 };
    for (let i = 0; i < ls.length; i++) {
      if (!isIngredientLine(ls[i])) continue;
      let j = i;
      let n = 0;
      while (j < ls.length) {
        if (isIngredientLine(ls[j])) n++;
        else if (!(isSubHead(ls[j]) || ls[j] === '') || !isIngredientLine(ls[j + 1] ?? '')) break;
        j++;
      }
      if (n > best.n) best = { s: i, e: j, n };
      i = j;
    }
    if (best.n >= 3) {
      start = best.s;
      end = best.e;
      // すぐ上の 小さな見出し(「【A】」など)も入れる
      if (start > 0 && isSubHead(ls[start - 1]) && !isHead(ls[start - 1], STEP_HEAD)) start--;
    }
  }

  const stepHead = ls.findIndex((l, i) => i >= Math.max(start, 0) && isHead(l, STEP_HEAD));
  if (start >= 0 && end < 0) {
    // 見出しのあと:作り方の見出し、または 材料らしくない行が来るまで
    end = start;
    while (end < ls.length && end !== stepHead) {
      const l = ls[end];
      if (SEPARATOR.test(l) || NOISE.test(l)) break;
      if (l && !isIngredientLine(l) && !isSubHead(l) && stepHead < 0) break;
      end++;
    }
  }
  let ingredientsText = start >= 0 ? tidy((headLine ? [headLine] : []).concat(ls.slice(start, end))) : '';

  // 作り方のところ
  let from = stepHead >= 0 ? stepHead + 1 : end;
  if (from < 0) {
    // 材料が見つからないときは、番号つきの行が 2行以上あれば、そこからを 作り方にする
    const first = ls.findIndex((l) => STEP.test(l));
    if (first < 0 || ls.filter((l) => STEP.test(l)).length < 2) return null;
    from = first;
    ingredientsText = '';
  }
  const steps: string[] = [];
  let blanks = 0;
  for (let i = from; i < ls.length; i++) {
    const l = ls[i];
    if (SEPARATOR.test(l) || NOISE.test(l) || AFTER_STEPS.test(l)) break;
    if (!l) {
      if (++blanks >= 2 && steps.length) break;
      if (steps.length) steps.push('');
      continue;
    }
    blanks = 0;
    // 作り方の前の 短い題名(「バズタッキーフライドチキン」など)は とばす
    if (steps.length === 0 && stepHead < 0 && !isStepLine(l)) continue;
    steps.push(l);
  }
  const stepsText = steps.some((l) => isStepLine(l)) ? tidy(steps) : '';
  if (!ingredientsText && !stepsText) return null;
  return { ingredientsText, steps: stepsText };
}

/** レシピが見つからなかったときに メモに入れる、動画の説明(リンクや #ハッシュタグの行は とる) */
export function descriptionForMemo(desc: string): string {
  const ls = desc
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => !/https?:\/\//.test(l) && !/^([#＃]\S+\s*)+$/.test(l));
  return tidy(ls).slice(0, 3000);
}

/**
 * 動画の説明を、レシピの欄に入れる形にする。いま入っている文は 消さない(空の欄にだけ入れる)。
 * kind: filled = 材料か作り方を入れた / memo = レシピが見つからず、説明をメモに入れた / none = 入れるものがなかった
 */
export function fillFromDescription(
  description: string,
  current: { ingredientsText?: string; steps?: string; memo?: string },
): { patch: { ingredientsText?: string; steps?: string; memo?: string }; kind: 'filled' | 'memo' | 'none'; note: string } {
  const r = recipeFromDescription(description);
  if (r) {
    const patch: { ingredientsText?: string; steps?: string } = {};
    if (r.ingredientsText && !(current.ingredientsText ?? '').trim()) patch.ingredientsText = r.ingredientsText;
    if (r.steps && !(current.steps ?? '').trim()) patch.steps = r.steps;
    const what = [patch.ingredientsText && '材料', patch.steps && '作り方'].filter(Boolean).join('と');
    if (what) return { patch, kind: 'filled', note: `動画の説明から、${what}を入れました。ちがうところは 直してください。` };
    return { patch: {}, kind: 'none', note: '材料と作り方は、もう入っています。' };
  }
  const text = descriptionForMemo(description);
  const memo = current.memo ?? '';
  if (text && !memo.includes(text.slice(0, 40))) {
    return { patch: { memo: appendText(memo, text) }, kind: 'memo', note: 'レシピの場所が 見つからなかったので、動画の説明を メモに入れました。' };
  }
  return { patch: {}, kind: 'none', note: '動画の説明に、レシピは 見つかりませんでした。' };
}
