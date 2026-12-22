import type { Recipe } from './types';
import { normalize } from './text';

export interface IngredientGroup {
  group: string;
  items: string[];
}

/** はじめから用意しておく 材料のボタン */
export const DEFAULT_INGREDIENTS: IngredientGroup[] = [
  {
    group: '肉・魚',
    items: ['鶏もも肉', '鶏むね肉', 'ささみ', '豚こま肉', '豚バラ肉', 'ひき肉', '牛肉', 'ベーコン', 'ハム', 'ウインナー', '鮭', 'さば', 'えび', 'ツナ缶'],
  },
  {
    group: '野菜・きのこ',
    items: [
      '玉ねぎ', 'にんじん', 'じゃがいも', 'キャベツ', '白菜', '大根', '長ねぎ', 'もやし', 'ほうれん草', '小松菜',
      'ブロッコリー', 'トマト', 'きゅうり', 'なす', 'ピーマン', 'かぼちゃ', 'きのこ', 'にんにく', 'しょうが',
    ],
  },
  {
    group: 'その他',
    items: ['卵', '豆腐', '油揚げ', '納豆', 'チーズ', '牛乳', 'ごはん', 'パスタ', 'うどん', '小麦粉'],
  },
];

export const CUSTOM_GROUP = '自分で追加';

/** タグの例(まだ使ったタグが少ないときに出す) */
export const STARTER_TAGS = ['主菜', '副菜', '汁物', 'ごはん・麺', 'おやつ', '作りおき', 'お弁当', '時短'];

/** 画面に出す 材料ボタンのグループ(かくしたものは出さない。自分で追加したものは最後) */
export function buttonGroups(custom: string[], hidden: string[]): IngredientGroup[] {
  const hide = new Set(hidden.map(normalize));
  const groups = DEFAULT_INGREDIENTS.map((g) => ({ group: g.group, items: g.items.filter((i) => !hide.has(normalize(i))) }));
  if (custom.length) groups.push({ group: CUSTOM_GROUP, items: [...custom] });
  return groups.filter((g) => g.items.length > 0);
}

/** はじめから用意してある材料か */
export function isDefaultIngredient(name: string): boolean {
  const v = normalize(name);
  return DEFAULT_INGREDIENTS.some((g) => g.items.some((i) => normalize(i) === v));
}

/** レシピで使われているタグを、よく使う順に */
export function collectTags(recipes: Recipe[]): string[] {
  const count = new Map<string, number>();
  for (const r of recipes) for (const t of r.tags) count.set(t, (count.get(t) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ja')).map(([t]) => t);
}

/** タグのボタンに出すもの:使ったタグ + タグの例(同じものは1つ) */
export function tagChoices(recipes: Recipe[]): string[] {
  let list = collectTags(recipes);
  for (const t of STARTER_TAGS) list = addIfMissing(list, t);
  return list;
}

function addIfMissing(list: string[], item: string): string[] {
  const v = normalize(item);
  return list.some((x) => normalize(x) === v) ? list : [...list, item];
}
