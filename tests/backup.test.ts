import { describe, expect, it } from 'vitest';
import { backupFileName, crc32, makeBackup, makeZip, mergeList, planImport, readBackup, readZip } from '../src/backup';
import type { Recipe } from '../src/types';

const bytes = (...n: number[]) => new Blob([new Uint8Array(n)], { type: 'image/jpeg' });
const text = async (b?: Blob) => (b ? new Uint8Array(await b.arrayBuffer()).join(',') : null);

function recipe(id: string, updatedAt: number, extra: Partial<Recipe> = {}): Recipe {
  return { id, name: `料理${id}`, url: '', ingredients: [], tags: [], memo: '', createdAt: 1, updatedAt, ...extra };
}

describe('ZIP', () => {
  it('CRC32 が正しい', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
  it('作った ZIP から、同じファイルを取り出せる', async () => {
    const zip = await makeZip([
      { name: 'a.txt', data: new Blob(['こんにちは']) },
      { name: 'images/b.jpg', data: bytes(1, 2, 3, 255) },
    ]);
    const files = await readZip(zip);
    expect([...files.keys()]).toEqual(['a.txt', 'images/b.jpg']);
    expect(await files.get('a.txt')!.text()).toBe('こんにちは');
    expect(await text(files.get('images/b.jpg'))).toBe('1,2,3,255');
    expect(files.get('images/b.jpg')!.type).toBe('image/jpeg');
  });
  it('ZIP でないファイルは、わかりやすい文で ことわる', async () => {
    await expect(readZip(new Blob(['ただの文']))).rejects.toThrow('おうちレシピ帖');
  });
});

describe('バックアップ', () => {
  const full: Recipe = {
    id: 'r1',
    name: 'オムライス',
    url: 'https://example.com/omu',
    photo: bytes(10, 11),
    thumb: bytes(12),
    photoFrom: 'user',
    ingredients: ['卵', '玉ねぎ'],
    ingredientsText: '卵 3個',
    steps: '1. 焼く',
    records: [{ id: 'x1', image: bytes(20, 21, 22), thumb: bytes(23), w: 1080, h: 2400 }],
    tags: ['主菜'],
    memo: 'メモ',
    createdAt: 100,
    updatedAt: 200,
  };
  const old: Recipe = recipe('r2', 50); // 写真なし・段階3より前の形

  it('書き出して 読みこむと、写真も 画像も もとどおり', async () => {
    const meta = { customIngredients: ['れんこん'], hiddenIngredients: ['ハム'] };
    const file = await makeBackup([full, old], meta, 1234);
    const back = await readBackup(file);
    expect(back.exportedAt).toBe(1234);
    expect(back.meta).toEqual(meta);
    expect(back.recipes).toHaveLength(2);
    const r = back.recipes[0];
    expect({ ...r, photo: undefined, thumb: undefined, records: undefined }).toEqual({ ...full, photo: undefined, thumb: undefined, records: undefined, photoVideoId: undefined });
    expect(await text(r.photo)).toBe('10,11');
    expect(await text(r.thumb)).toBe('12');
    expect(r.records).toHaveLength(1);
    expect(r.records![0]).toMatchObject({ id: 'x1', w: 1080, h: 2400 });
    expect(await text(r.records![0].image)).toBe('20,21,22');
    expect(await text(r.records![0].thumb)).toBe('23');
    const o = back.recipes[1];
    expect(o.photo).toBeUndefined();
    expect(o).toMatchObject({ id: 'r2', name: '料理r2', ingredientsText: '', steps: '', records: [] });
  });

  it('ちがうアプリの ZIP は ことわる', async () => {
    const zip = await makeZip([{ name: 'recipes.json', data: new Blob([JSON.stringify({ app: 'other', recipes: [] })]) }]);
    await expect(readBackup(zip)).rejects.toThrow('おうちレシピ帖');
  });

  it('こわれたレシピ(名前がない など)は とばす', async () => {
    const json = { app: 'ouchi-recipe-cho', format: 1, recipes: [{ id: 'a', name: '' }, { id: 'b', name: 'カレー', tags: ['主菜', 3] }, null] };
    const zip = await makeZip([{ name: 'recipes.json', data: new Blob([JSON.stringify(json)]) }]);
    const back = await readBackup(zip);
    expect(back.recipes.map((r) => r.name)).toEqual(['カレー']);
    expect(back.recipes[0].tags).toEqual(['主菜']);
  });
});

describe('読みこむときの 合わせ方', () => {
  it('ないものは追加、新しいものは入れかえ、古いものは そのまま', () => {
    const current = [recipe('a', 10), recipe('b', 10)];
    const incoming = [recipe('a', 5), recipe('b', 20), recipe('c', 1)];
    const plan = planImport(current, incoming);
    expect(plan.put.map((r) => r.id)).toEqual(['b', 'c']);
    expect(plan).toMatchObject({ added: 1, updated: 1, same: 1 });
  });
  it('材料ボタンは どちらにもあるものを残す', () => {
    expect(mergeList(['れんこん'], ['ごぼう', 'れんこん'])).toEqual(['れんこん', 'ごぼう']);
  });
  it('ファイルの名前', () => {
    expect(backupFileName(new Date(2026, 11, 2))).toBe('おうちレシピ帖_バックアップ_2026-12-02.zip');
  });
});
