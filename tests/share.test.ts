import { describe, expect, it } from 'vitest';
import { recordSize } from '../src/image';
import { findIngredients } from '../src/search';
import {
  appendText,
  cleanTitle,
  cleanUrl,
  cleanVideoTitle,
  guessField,
  readShareParams,
  sameRecipeUrl,
  sharedBody,
  splitRecipeText,
} from '../src/share';

describe('共有で受け取ったもの', () => {
  it('?title=&text=&url= を読む', () => {
    expect(readShareParams('?title=%E3%81%82&text=https%3A%2F%2Fyoutu.be%2Fabc&url=')).toEqual({ title: 'あ', text: 'https://youtu.be/abc', url: '' });
  });
  it('共有でないときは null', () => {
    expect(readShareParams('')).toBeNull();
    expect(readShareParams('?title=&text=&url=')).toBeNull();
  });
  it('文から URL と まわりのカギかっこを とる', () => {
    expect(sharedBody({ title: '', url: '', text: '"卵 2個\n砂糖 大さじ1"\nhttps://example.com/a#:~:text=%E5%8D%B5' })).toBe('卵 2個\n砂糖 大さじ1');
    expect(sharedBody({ title: '', url: '', text: 'https://youtu.be/dQw4w9WgXcQ?si=abc' })).toBe('');
    expect(sharedBody({ title: '', url: '', text: '「おいしかった」' })).toBe('おいしかった');
  });
  it('題名と同じ文だけなら、文は なし', () => {
    expect(sharedBody({ title: 'オムライス', url: '', text: 'オムライス https://example.com/' })).toBe('');
  });
});

describe('URL をきれいにする', () => {
  it('追跡用の しるし と、選んだ文の場所(#:~:text=)をとる', () => {
    expect(cleanUrl('https://youtu.be/dQw4w9WgXcQ?si=abcdef')).toBe('https://youtu.be/dQw4w9WgXcQ');
    expect(cleanUrl('https://www.instagram.com/reel/xyz/?igsh=MTIz')).toBe('https://www.instagram.com/reel/xyz/');
    expect(cleanUrl('https://example.com/r?id=3&utm_source=line#:~:text=abc')).toBe('https://example.com/r?id=3');
    expect(cleanUrl('https://x.com/user/status/1?s=20')).toBe('https://x.com/user/status/1');
  });
  it('なにも とらないときは そのまま(日本語の URL も そのまま)', () => {
    expect(cleanUrl('https://ja.example.com/レシピ/オムライス')).toBe('https://ja.example.com/レシピ/オムライス');
    expect(cleanUrl('https://example.com/search?s=curry')).toBe('https://example.com/search?s=curry');
    expect(cleanUrl('メモ')).toBe('メモ');
  });
  it('同じページか', () => {
    expect(sameRecipeUrl('https://youtu.be/dQw4w9WgXcQ?si=a', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(true);
    expect(sameRecipeUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ', 'https://youtu.be/jNQXAC9IVRw')).toBe(false);
    expect(sameRecipeUrl('http://www.example.com/r/1/', 'https://example.com/r/1#:~:text=a')).toBe(true);
    expect(sameRecipeUrl('https://example.com/r/1', 'https://example.com/r/2')).toBe(false);
    expect(sameRecipeUrl('', 'https://example.com/')).toBe(false);
  });
});

describe('題名', () => {
  it('ページの題名から サイト名をとる', () => {
    expect(cleanTitle('ふわとろオムライス | クラシル')).toBe('ふわとろオムライス');
    expect(cleanTitle('ふわとろオムライス by はなこ 【クックパッド】 簡単おいしいみんなのレシピ')).toBe('ふわとろオムライス');
    expect(cleanTitle('【簡単】ふわとろオムライス')).toBe('【簡単】ふわとろオムライス');
    expect(cleanTitle('https://example.com/')).toBe('');
  });
  it('動画の題名から うしろの #ハッシュタグ をとる', () => {
    expect(cleanVideoTitle('5分でできる親子丼 #shorts #料理')).toBe('5分でできる親子丼');
    expect(cleanVideoTitle('#shorts')).toBe('#shorts');
  });
});

describe('文を入れる欄を ためしに決める', () => {
  it('分量の行が多ければ 材料', () => {
    expect(guessField('卵 3個\n玉ねぎ 1/2個\nケチャップ 大さじ3')).toBe('ingredientsText');
    expect(guessField('鶏もも肉 300g')).toBe('ingredientsText');
  });
  it('番号つきの行があれば 作り方', () => {
    expect(guessField('1. 玉ねぎを切る。\n2. 炒める。')).toBe('steps');
    expect(guessField('① 大さじ1の油を熱する')).toBe('steps');
    expect(guessField('3. ケチャップをかけて できあがり。')).toBe('steps');
  });
  it('見出しから決める', () => {
    expect(guessField('作り方\nフライパンを熱する')).toBe('steps');
    expect(guessField('【材料】\nごはん')).toBe('ingredientsText');
  });
  it('どちらでもなければ メモ', () => {
    expect(guessField('子どもが よろこんで食べました')).toBe('memo');
    expect(guessField('')).toBe('memo');
  });
});

describe('材料と作り方に 分ける', () => {
  it('両方の見出しがあれば 分ける', () => {
    const t = 'ふわとろオムライス\n材料（2人分）\n卵 3個\n玉ねぎ 1/2個\n\n作り方\n1. 玉ねぎを切る\n2. 卵を焼く';
    expect(splitRecipeText(t)).toEqual({
      ingredientsText: '材料（2人分）\n卵 3個\n玉ねぎ 1/2個',
      steps: '1. 玉ねぎを切る\n2. 卵を焼く',
      rest: 'ふわとろオムライス',
    });
  });
  it('数のない見出しは 入れない', () => {
    expect(splitRecipeText('【材料】\nごはん\n【作り方】\n1. 炊く')?.ingredientsText).toBe('ごはん');
  });
  it('片方しかなければ 分けない', () => {
    expect(splitRecipeText('材料\n卵 1個')).toBeNull();
    expect(splitRecipeText('1. 材料を切る\n2. 作り方どおりに焼く')).toBeNull();
  });
});

describe('書き足す', () => {
  it('1行あけて うしろに足す', () => {
    expect(appendText('卵 1個', '塩 少々')).toBe('卵 1個\n\n塩 少々');
    expect(appendText('', '塩 少々')).toBe('塩 少々');
    expect(appendText(undefined, '塩 少々')).toBe('塩 少々');
    expect(appendText('卵 1個\n', '  ')).toBe('卵 1個');
  });
});

describe('材料の欄から 材料ボタンのものを見つける', () => {
  const buttons = ['鶏もも肉', '玉ねぎ', '長ねぎ', '卵', 'トマト', 'きのこ', 'ごはん'];
  it('書き方がちがっても見つけ、出てきた順に返す', () => {
    expect(findIngredients('ごはん 茶碗2杯\nたまご 3個\nタマネギ 1/2個\n鶏モモ肉 100g', buttons)).toEqual(['ごはん', '卵', '玉ねぎ', '鶏もも肉']);
    expect(findIngredients('しめじ 1パック', buttons)).toEqual(['きのこ']);
  });
  it('「玉ねぎ」の中の「ねぎ」や、「青ねぎ」「トマトケチャップ」は まちがえない', () => {
    expect(findIngredients('玉ねぎ 1個\n青ねぎ 少々\nトマトケチャップ 大さじ3', buttons)).toEqual(['玉ねぎ']);
    expect(findIngredients('長ねぎ 1本', buttons)).toEqual(['長ねぎ']);
  });
  it('なにもなければ 空', () => {
    expect(findIngredients('', buttons)).toEqual([]);
  });
});

describe('記録の画像の大きさ', () => {
  it('スマホのスクリーンショットは そのまま', () => {
    expect(recordSize(1080, 2400)).toEqual({ w: 1080, h: 2400 });
  });
  it('カメラの大きな写真は、短い辺を 1280 に', () => {
    expect(recordSize(4000, 3000)).toEqual({ w: 1707, h: 1280 });
  });
  it('たてに とても長いものは、長い辺を 8000 までに', () => {
    expect(recordSize(1080, 16000)).toEqual({ w: 540, h: 8000 });
  });
});
