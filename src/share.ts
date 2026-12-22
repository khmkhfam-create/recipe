// ほかのアプリから「共有」で受け取ったものを、整理する しくみ
import { extractUrl } from './text';
import type { Recipe, TextField } from './types';
import { youTubeId } from './youtube';

/** 共有で受け取ったもの(Android では、URL が text に入ってくることが多い) */
export interface Shared {
  title: string;
  text: string;
  url: string;
}

/** アドレスの ?title=…&text=…&url=… から、共有されたものを取り出す。なければ null */
export function readShareParams(search: string): Shared | null {
  const p = new URLSearchParams(search);
  const s: Shared = { title: p.get('title') ?? '', text: p.get('text') ?? '', url: p.get('url') ?? '' };
  return s.title.trim() || s.text.trim() || s.url.trim() ? s : null;
}

// ---------- アプリが開いたときに、共有されたものを 1回だけ受け取る ----------

let pending: Shared | null = null;

/** アプリが開いたときに呼ぶ。共有で開いたなら、受け取って「共有の画面」にする */
export function captureShare(): void {
  const s = readShareParams(location.search);
  if (!s) return;
  pending = s;
  // アドレスから ?… を消す(開き直したときに、もう一度 受け取らないように)
  history.replaceState({ depth: 0 }, '', location.pathname + '#/share');
}

export const getPendingShare = (): Shared | null => pending;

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
}

let draft: NewDraft | null = null;
export const setNewDraft = (d: NewDraft | null): void => {
  draft = d;
};
export const peekNewDraft = (): NewDraft | null => draft;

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
const ING_HEAD = /^\s*[【\[■●◆◇〈<＜（(]?\s*(材料|ざいりょう)\s*($|[】\]〉>＞）)（(:：\s0-9０-９])/;
const STEP_HEAD = /^\s*[【\[■●◆◇〈<＜（(]?\s*(作り方|つくり方|作りかた|手順)\s*($|[】\]〉>＞）)（(:：\s])/;

function lines(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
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
  const head = /[0-9０-９]/.test(ls[ing]) ? ls[ing].trim().replace(/^[【\[■●◆◇〈<＜]\s*|\s*[】\]〉>＞]$/g, '') + '\n' : '';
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
