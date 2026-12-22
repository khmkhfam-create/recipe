import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { closeDbForTest, deleteRecipe, getAllRecipes, getMeta, getRecipe, putRecipe, putRecipes, setMeta } from '../src/db';
import type { Recipe } from '../src/types';

const sample: Recipe = {
  id: 'r1',
  name: '肉じゃが',
  url: 'https://example.com/nikujaga',
  ingredients: ['牛肉', 'じゃがいも', '玉ねぎ'],
  tags: ['主菜'],
  memo: 'あまめ',
  createdAt: 1,
  updatedAt: 1,
};

beforeEach(async () => {
  await closeDbForTest();
  globalThis.indexedDB = new IDBFactory(); // 毎回 空の保存場所から
});

describe('保存場所', () => {
  it('はじめは空', async () => {
    expect(await getAllRecipes()).toEqual([]);
  });

  it('保存して、読み出せる', async () => {
    await putRecipe(sample);
    expect(await getRecipe('r1')).toEqual(sample);
    expect(await getAllRecipes()).toHaveLength(1);
  });

  it('同じ番号で保存すると 上書きになる(編集)', async () => {
    await putRecipe(sample);
    await putRecipe({ ...sample, name: '肉じゃが(2回目)', updatedAt: 2 });
    const all = await getAllRecipes();
    expect(all).toHaveLength(1);
    expect(all[0].name).toBe('肉じゃが(2回目)');
  });

  it('削除できる', async () => {
    await putRecipe(sample);
    await putRecipe({ ...sample, id: 'r2' });
    await deleteRecipe('r1');
    expect((await getAllRecipes()).map((r) => r.id)).toEqual(['r2']);
    expect(await getRecipe('r1')).toBeUndefined();
  });

  it('設定(自分で追加した材料など)を保存できる', async () => {
    expect(await getMeta('customIngredients', [])).toEqual([]);
    await setMeta('customIngredients', ['れんこん']);
    expect(await getMeta('customIngredients', [])).toEqual(['れんこん']);
  });

  it('まとめて保存できる(バックアップの読みこみ)', async () => {
    await putRecipe(sample);
    await putRecipes([{ ...sample, name: '肉じゃが(新)', updatedAt: 2 }, { ...sample, id: 'r2', name: 'カレー' }]);
    const all = await getAllRecipes();
    expect(all.map((r) => r.name).sort()).toEqual(['カレー', '肉じゃが(新)']);
  });
});
