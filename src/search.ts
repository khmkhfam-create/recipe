// さがす しくみ(画面のうしろで動く部分)
import { normalize } from './text';
import type { Recipe } from './types';

/**
 * くらべるための形にする。
 * 全角・半角をそろえ、カタカナをひらがなに、英字を小文字にして、空白をとる。
 * 例:「タマネギ」→「たまねぎ」、「ＢＬＴ サンド」→「bltさんど」
 */
export function kanaKey(s: string): string {
  return normalize(s)
    .toLowerCase()
    .replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60))
    .replace(/\s+/g, '');
}

/**
 * 書き方がちがうだけで、同じ材料として扱うもの。いちばん前が 材料ボタンの名前。
 * (ひらがな・カタカナのちがいは kanaKey でそろうので、ここには書かなくてよい)
 */
export const SAME_INGREDIENTS: string[][] = [
  ['玉ねぎ', 'たまねぎ', '玉葱'],
  ['にんじん', '人参'],
  ['じゃがいも', 'じゃが芋', '馬鈴薯'],
  ['卵', 'たまご', '玉子', '鶏卵'],
  ['大根', 'だいこん'],
  ['白菜', 'はくさい'],
  ['長ねぎ', 'ながねぎ', '長葱', '白ねぎ', 'ねぎ'],
  ['しょうが', '生姜'],
  ['にんにく', '大蒜'],
  ['ほうれん草', 'ほうれんそう'],
  ['小松菜', 'こまつな'],
  ['かぼちゃ', '南瓜'],
  ['なす', '茄子'],
  ['きゅうり', '胡瓜'],
  ['トマト', 'ミニトマト', 'プチトマト'],
  ['きのこ', 'しめじ', 'えのき', 'えのきだけ', 'まいたけ', '舞茸', 'エリンギ', 'しいたけ', '椎茸'],
  ['鶏もも肉', '鶏もも', 'とりもも肉', '鶏モモ肉'],
  ['鶏むね肉', '鶏むね', '鶏胸肉', 'とりむね肉'],
  ['ささみ', '鶏ささみ'],
  ['豚こま肉', '豚こま', '豚小間', '豚こま切れ肉', '豚こま切れ'],
  ['豚バラ肉', '豚バラ', '豚ばら肉', '豚バラ薄切り肉'],
  ['ひき肉', '挽き肉', '挽肉', '合いびき肉', '合挽き肉', '豚ひき肉', '鶏ひき肉', '牛ひき肉'],
  ['牛肉', '牛こま', '牛こま切れ肉', '牛薄切り肉'],
  ['ウインナー', 'ウィンナー', 'ソーセージ'],
  ['鮭', 'さけ', 'しゃけ', '生鮭', '塩鮭'],
  ['さば', '鯖'],
  ['えび', '海老', 'むきえび'],
  ['ツナ缶', 'ツナ', 'シーチキン'],
  ['豆腐', 'とうふ', '木綿豆腐', '絹豆腐', '絹ごし豆腐'],
  ['油揚げ', '油あげ', 'あぶらあげ'],
  ['チーズ', 'ピザ用チーズ', 'とろけるチーズ', 'スライスチーズ', '粉チーズ'],
  ['牛乳', 'ミルク'],
  ['ごはん', 'ご飯', '白ごはん'],
  ['パスタ', 'スパゲッティ', 'スパゲティ'],
  ['うどん', 'ゆでうどん', '冷凍うどん'],
  ['小麦粉', '薄力粉'],
];

const SAME = new Map<string, string>();
for (const group of SAME_INGREDIENTS) {
  const main = kanaKey(group[0]);
  for (const name of group) SAME.set(kanaKey(name), main);
}

/** 材料をくらべるための形(書き方がちがうだけのものは 同じ形になる) */
export function ingredientKey(name: string): string {
  const k = kanaKey(name);
  return SAME.get(k) ?? k;
}

/**
 * 料理名・タグでさがす。
 * query は空白で区切ると「どれも入っている」になる。tags は「どれも付いている」。
 * どちらも空なら、なにも返さない。
 */
export function searchByText(recipes: Recipe[], query: string, tags: string[]): Recipe[] {
  const terms = query.split(/\s+/).map(kanaKey).filter(Boolean);
  const tagKeys = tags.map(kanaKey).filter(Boolean);
  if (terms.length === 0 && tagKeys.length === 0) return [];
  return recipes.filter((r) => {
    const name = kanaKey(r.name);
    const rTags = r.tags.map(kanaKey);
    if (!tagKeys.every((t) => rTags.includes(t))) return false;
    return terms.every((term) => name.includes(term) || rTags.some((t) => t.includes(term)));
  });
}

export interface IngredientMatch {
  recipe: Recipe;
  /** 手元にある材料 */
  matched: string[];
  /** 足りない材料 */
  missing: string[];
}

/**
 * 手元の材料でさがす。1つでも合うレシピを、合う数が多い順に並べる。
 * 合う数が同じなら、足りない数が少ない順。それも同じなら 新しい順。
 */
export function searchByIngredients(recipes: Recipe[], have: string[]): IngredientMatch[] {
  const haveKeys = new Set(have.map(ingredientKey));
  if (haveKeys.size === 0) return [];
  const result: IngredientMatch[] = [];
  for (const recipe of recipes) {
    const matched: string[] = [];
    const missing: string[] = [];
    const seen = new Set<string>();
    for (const i of recipe.ingredients) {
      const k = ingredientKey(i);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      (haveKeys.has(k) ? matched : missing).push(i);
    }
    if (matched.length > 0) result.push({ recipe, matched, missing });
  }
  return result.sort(
    (a, b) =>
      b.matched.length - a.matched.length ||
      a.missing.length - b.missing.length ||
      b.recipe.createdAt - a.recipe.createdAt,
  );
}

/** レシピで使われている材料のうち、ボタンにないもの(さがす画面で 選べるようにする) */
export function extraIngredients(recipes: Recipe[], buttons: string[]): string[] {
  const known = new Set(buttons.map(ingredientKey));
  const extra: string[] = [];
  for (const r of recipes)
    for (const i of r.ingredients) {
      const k = ingredientKey(i);
      if (!known.has(k)) {
        known.add(k);
        extra.push(i);
      }
    }
  return extra;
}

/** 材料ではないのに、材料の名前が中に入っている言葉(「青ねぎ」の「ねぎ」など)。見つけても 材料にしない */
const NOT_BUTTON = ['青ねぎ', '小ねぎ', '万能ねぎ', 'わけぎ', 'トマトケチャップ'];

/**
 * 文(材料の欄など)の中から、材料ボタンにある材料を見つける。書き方のちがいも 同じとして見つける。
 * 長い名前から先に見つけるので、「玉ねぎ」の中の「ねぎ」を 長ねぎ とまちがえない。
 * 文に出てきた順に返す。
 */
export function findIngredients(text: string, buttons: string[]): string[] {
  let hay = kanaKey(text);
  if (!hay) return [];
  const byKey = new Map<string, string>();
  for (const b of buttons) if (!byKey.has(ingredientKey(b))) byKey.set(ingredientKey(b), b);
  const terms: { term: string; button: string | null }[] = [];
  for (const [key, button] of byKey) {
    terms.push({ term: kanaKey(button), button });
    const group = SAME_INGREDIENTS.find((g) => kanaKey(g[0]) === key);
    for (const name of group ?? []) terms.push({ term: kanaKey(name), button });
  }
  for (const w of NOT_BUTTON) terms.push({ term: kanaKey(w), button: null });
  terms.sort((a, b) => b.term.length - a.term.length);

  const found: { at: number; button: string }[] = [];
  for (const { term, button } of terms) {
    if (!term) continue;
    let at = hay.indexOf(term);
    if (at < 0) continue;
    if (button && !found.some((f) => f.button === button)) found.push({ at, button });
    // 見つけたところは かくして、短い名前で もう一度 見つけないようにする
    while (at >= 0) {
      hay = hay.slice(0, at) + '\u0000'.repeat(term.length) + hay.slice(at + term.length);
      at = hay.indexOf(term);
    }
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.button);
}
