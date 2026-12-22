import { describe, expect, it } from 'vitest';
import { findContentBox, photoSize, thumbSize } from '../src/image';
import { buttonGroups, collectTags, CUSTOM_GROUP, isDefaultIngredient, tagChoices } from '../src/ingredients';
import { parseHash } from '../src/router';
import { addUnique, extractUrl, isWebUrl, normalize, siteLabel } from '../src/text';
import type { Recipe } from '../src/types';
import { youTubeId } from '../src/youtube';

describe('YouTube の動画の番号', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://m.youtube.com/watch?v=dQw4w9WgXcQ&feature=share', 'dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ?si=abcdEFG', 'dQw4w9WgXcQ'],
    ['https://youtube.com/shorts/dQw4w9WgXcQ?si=xyz', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/live/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['  https://youtu.be/dQw4w9WgXcQ  ', 'dQw4w9WgXcQ'],
  ])('%s → %s', (url, id) => {
    expect(youTubeId(url)).toBe(id);
  });

  it.each(['https://www.instagram.com/p/abc/', 'https://www.youtube.com/@cookingchannel', 'https://youtu.be/short', 'れしぴ', ''])(
    'YouTube の動画ではない: %s',
    (url) => {
      expect(youTubeId(url)).toBeNull();
    },
  );
});

describe('文の中の URL', () => {
  it('文のうしろの URL を取り出す', () => {
    expect(extractUrl('これおいしそう！ https://youtu.be/dQw4w9WgXcQ?si=a1')).toBe('https://youtu.be/dQw4w9WgXcQ?si=a1');
  });
  it('URL のすぐあとの日本語や句読点は入れない', () => {
    expect(extractUrl('見て→https://example.com/recipe/1。すごい')).toBe('https://example.com/recipe/1');
    expect(extractUrl('(https://example.com/a).')).toBe('https://example.com/a');
  });
  it('URL がなければ null', () => {
    expect(extractUrl('肉じゃが')).toBeNull();
  });
  it('開いてよいのは http と https だけ', () => {
    expect(isWebUrl('https://example.com')).toBe(true);
    expect(isWebUrl('javascript:alert(1)')).toBe(false);
    expect(isWebUrl('example.com')).toBe(false);
  });
});

describe('サイトの名前', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'YouTube'],
    ['https://youtu.be/dQw4w9WgXcQ', 'YouTube'],
    ['https://www.instagram.com/reel/abc/', 'Instagram'],
    ['https://vt.tiktok.com/xyz/', 'TikTok'],
    ['https://x.com/someone/status/1', 'X'],
    ['https://cookpad.com/recipe/123', 'クックパッド'],
    ['https://www.kurashiru.com/recipes/abc', 'クラシル'],
    ['https://www.example.co.jp/r/1', 'example.co.jp'],
    ['ただの文字', ''],
  ])('%s → %s', (url, label) => {
    expect(siteLabel(url)).toBe(label);
  });
});

describe('文字のゆれ', () => {
  it('全角英数字や空白をそろえる', () => {
    expect(normalize('  ＢＬＴ　サンド ')).toBe('BLT サンド');
  });
  it('同じものは足さない', () => {
    expect(addUnique(['玉ねぎ'], ' 玉ねぎ ')).toEqual(['玉ねぎ']);
    expect(addUnique(['玉ねぎ'], 'れんこん')).toEqual(['玉ねぎ', 'れんこん']);
    expect(addUnique(['玉ねぎ'], '   ')).toEqual(['玉ねぎ']);
  });
});

describe('写真の大きさ', () => {
  it('大きい写真は 長い辺を 1280 にする', () => {
    expect(photoSize(4000, 3000)).toEqual({ w: 1280, h: 960 });
    expect(photoSize(1080, 2400)).toEqual({ w: 576, h: 1280 });
  });
  it('小さい写真は 大きくしない', () => {
    expect(photoSize(640, 480)).toEqual({ w: 640, h: 480 });
    expect(thumbSize(300, 200)).toEqual({ w: 300, h: 200 });
  });
  it('一覧の写真は 短い辺を 480 にする', () => {
    expect(thumbSize(4000, 3000)).toEqual({ w: 640, h: 480 });
    expect(thumbSize(1080, 2400)).toEqual({ w: 480, h: 1067 });
  });
});

/** テスト用の画像:まん中に明るい四角、まわりは黒(上下 top / 左右 side) */
function barImage(w: number, h: number, top: number, side: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inside = y >= top && y < h - top && x >= side && x < w - side;
      data[i] = data[i + 1] = data[i + 2] = inside ? 200 : 5;
      data[i + 3] = 255;
    }
  return data;
}

describe('YouTube の画像の 黒い帯', () => {
  it('上下の黒い帯を切る(16:9 の動画の 4:3 の画像)', () => {
    expect(findContentBox(barImage(480, 360, 45, 0), 480, 360)).toEqual({ x: 0, y: 45, w: 480, h: 270 });
  });
  it('左右の黒い帯も切る', () => {
    expect(findContentBox(barImage(480, 360, 0, 120), 480, 360)).toEqual({ x: 120, y: 0, w: 240, h: 360 });
  });
  it('帯がなければ そのまま', () => {
    expect(findContentBox(barImage(480, 270, 0, 0), 480, 270)).toEqual({ x: 0, y: 0, w: 480, h: 270 });
  });
  it('真っ黒な画像は そのまま', () => {
    expect(findContentBox(barImage(100, 100, 50, 50), 100, 100)).toEqual({ x: 0, y: 0, w: 100, h: 100 });
  });
});

function recipe(tags: string[]): Recipe {
  return { id: Math.random().toString(), name: 'x', url: '', ingredients: [], tags, memo: '', createdAt: 0, updatedAt: 0 };
}

describe('材料のボタン', () => {
  it('かくしたものは出さず、自分で追加したものを最後に出す', () => {
    const groups = buttonGroups(['れんこん'], ['玉ねぎ']);
    expect(groups.flatMap((g) => g.items)).not.toContain('玉ねぎ');
    expect(groups.at(-1)).toEqual({ group: CUSTOM_GROUP, items: ['れんこん'] });
  });
  it('はじめからある材料かどうか', () => {
    expect(isDefaultIngredient('玉ねぎ')).toBe(true);
    expect(isDefaultIngredient('れんこん')).toBe(false);
  });
});

describe('タグ', () => {
  it('よく使うタグから順に', () => {
    expect(collectTags([recipe(['時短']), recipe(['お弁当', '時短']), recipe(['お弁当', '時短'])])).toEqual(['時短', 'お弁当']);
  });
  it('使ったタグの うしろに タグの例(同じものは1つ)', () => {
    const list = tagChoices([recipe(['和食', '時短'])]);
    // 使った回数が同じタグどうしは、文字の順(入れた順ではない)
    expect([...list.slice(0, 2)].sort()).toEqual(['和食', '時短'].sort());
    expect(list.filter((t) => t === '時短')).toHaveLength(1);
    expect(list).toContain('主菜');
  });
});

describe('画面の切りかえ', () => {
  it.each([
    ['', { name: 'list' }],
    ['#/', { name: 'list' }],
    ['#/r/abc-1', { name: 'detail', id: 'abc-1' }],
    ['#/edit/abc-1', { name: 'edit', id: 'abc-1' }],
    ['#/new', { name: 'new' }],
    ['#/search', { name: 'search' }],
    ['#/settings', { name: 'settings' }],
    ['#/nanika', { name: 'list' }],
  ])('%s', (hash, route) => {
    expect(parseHash(hash)).toEqual(route);
  });
});
