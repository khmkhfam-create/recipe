import { describe, expect, it } from 'vitest';
import { extraIngredients, ingredientKey, kanaKey, searchByIngredients, searchByText } from '../src/search';
import type { Recipe } from '../src/types';

let n = 0;
function recipe(name: string, ingredients: string[] = [], tags: string[] = [], createdAt = ++n): Recipe {
  return { id: `r${createdAt}`, name, url: '', ingredients, tags, memo: '', createdAt, updatedAt: createdAt };
}

describe('くらべるための形', () => {
  it('カタカナはひらがなに、全角は半角に、英字は小文字に', () => {
    expect(kanaKey('タマネギ')).toBe('たまねぎ');
    expect(kanaKey('ＢＬＴ サンド')).toBe('bltさんど');
    expect(kanaKey('ヴィシソワーズ')).toBe('ゔぃしそわーず');
  });
  it('書き方がちがうだけの材料は同じ', () => {
    expect(ingredientKey('玉ねぎ')).toBe(ingredientKey('タマネギ'));
    expect(ingredientKey('玉ねぎ')).toBe(ingredientKey('玉葱'));
    expect(ingredientKey('卵')).toBe(ingredientKey('たまご'));
    expect(ingredientKey('にんじん')).toBe(ingredientKey('ニンジン'));
    expect(ingredientKey('にんじん')).toBe(ingredientKey('人参'));
    expect(ingredientKey('きのこ')).toBe(ingredientKey('しめじ'));
  });
  it('ちがう材料はちがう', () => {
    expect(ingredientKey('鶏もも肉')).not.toBe(ingredientKey('鶏むね肉'));
    expect(ingredientKey('長ねぎ')).not.toBe(ingredientKey('青ねぎ'));
  });
});

describe('料理名・タグでさがす', () => {
  const list = [
    recipe('ふわとろオムライス', [], ['主菜']),
    recipe('かぼちゃの煮物', [], ['副菜', '作りおき']),
    recipe('豚バラ大根', [], ['主菜', '作りおき']),
    recipe('チキンカレー', [], ['主菜', 'お弁当']),
  ];
  const names = (rs: Recipe[]) => rs.map((r) => r.name);

  it('ひらがなで入れても カタカナの料理名が見つかる', () => {
    expect(names(searchByText(list, 'おむらいす', []))).toEqual(['ふわとろオムライス']);
    expect(names(searchByText(list, 'カボチャ', []))).toEqual(['かぼちゃの煮物']);
  });
  it('タグの文字でも見つかる', () => {
    expect(names(searchByText(list, '作りおき', []))).toEqual(['かぼちゃの煮物', '豚バラ大根']);
    expect(names(searchByText(list, 'りおき', []))).toEqual(['かぼちゃの煮物', '豚バラ大根']);
  });
  it('漢字の読み(ひらがな)では見つからない(辞書を入れていないため)', () => {
    expect(searchByText(list, 'つくりおき', [])).toEqual([]);
  });
  it('空白で区切ると「どれも入っている」', () => {
    expect(names(searchByText(list, '主菜 作りおき', []))).toEqual(['豚バラ大根']);
  });
  it('タグのボタンで しぼる(どれも付いているもの)', () => {
    expect(names(searchByText(list, '', ['主菜']))).toEqual(['ふわとろオムライス', '豚バラ大根', 'チキンカレー']);
    expect(names(searchByText(list, '', ['主菜', 'お弁当']))).toEqual(['チキンカレー']);
    expect(names(searchByText(list, 'カレー', ['作りおき']))).toEqual([]);
  });
  it('なにも入れていなければ 出さない', () => {
    expect(searchByText(list, '  ', [])).toEqual([]);
  });
});

describe('手元の材料でさがす', () => {
  const omu = recipe('オムライス', ['卵', '玉ねぎ', '鶏もも肉', 'ごはん'], [], 1);
  const teri = recipe('照り焼き', ['鶏むね肉', '玉ねぎ', 'れんこん'], [], 2);
  const tamago = recipe('卵焼き', ['たまご'], [], 3);
  const salad = recipe('サラダ', ['トマト', 'きゅうり'], [], 4);
  const none = recipe('材料なし', [], [], 5);
  const all = [omu, teri, tamago, salad, none];

  it('合う数が多い順。足りない材料も出す', () => {
    const r = searchByIngredients(all, ['卵', '玉ねぎ', '鶏もも肉']);
    expect(r.map((x) => x.recipe.name)).toEqual(['オムライス', '卵焼き', '照り焼き']);
    expect(r[0].matched).toEqual(['卵', '玉ねぎ', '鶏もも肉']);
    expect(r[0].missing).toEqual(['ごはん']);
    expect(r[1].missing).toEqual([]); // 卵焼きは 全部そろっている
    expect(r[2].missing).toEqual(['鶏むね肉', 'れんこん']);
  });
  it('合う数が同じなら、足りない数が少ないほうが先', () => {
    const r = searchByIngredients(all, ['玉ねぎ']);
    expect(r.map((x) => x.recipe.name)).toEqual(['照り焼き', 'オムライス']);
  });
  it('書き方がちがっても 合う(たまご = 卵、タマネギ = 玉ねぎ)', () => {
    const r = searchByIngredients(all, ['タマネギ', '卵']);
    expect(r.find((x) => x.recipe.name === '卵焼き')?.matched).toEqual(['たまご']);
    expect(r.find((x) => x.recipe.name === 'オムライス')?.matched).toEqual(['卵', '玉ねぎ']);
  });
  it('1つも合わないレシピと、材料を登録していないレシピは出さない', () => {
    const r = searchByIngredients(all, ['卵']);
    expect(r.map((x) => x.recipe.name)).not.toContain('サラダ');
    expect(r.map((x) => x.recipe.name)).not.toContain('材料なし');
  });
  it('材料を選んでいなければ 出さない', () => {
    expect(searchByIngredients(all, [])).toEqual([]);
  });
});

describe('ボタンにない材料', () => {
  it('レシピで使っていて、ボタンにない材料を集める(同じものは1つ)', () => {
    const list = [recipe('a', ['れんこん', '玉ねぎ']), recipe('b', ['レンコン', 'ごぼう']), recipe('c', ['たまご'])];
    expect(extraIngredients(list, ['玉ねぎ', '卵'])).toEqual(['れんこん', 'ごぼう']);
  });
});
