import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  fetchSiteRecipe,
  fillFromSite,
  isFetcherUrl,
  newFetcherKey,
  notSiteReason,
  pingFetcher,
  SITES,
  siteErrorMessage,
  siteImageBlob,
  siteRecipeTexts,
  siteRecipeUrl,
  type SiteRecipe,
} from '../src/siteRecipe';

// 取りこみ係(Google Apps Script)の プログラムを、Google の 道具 なしで 動かす
type Gas = {
  SITES: { host: string; name: string; path: RegExp }[];
  checkUrl(u: string): string | null;
  resolveUrl(base: string, ref: string): string;
  findRecipe(html: string): Record<string, unknown> | null;
  sitePhoto(url: string, html: string): string;
  handle(req: object, props: { getProperty(k: string): string | null; setProperty(k: string, v: string): void }): Record<string, unknown>;
};
const gas = (() => {
  const ctx: Record<string, unknown> = {};
  runInNewContext(readFileSync('gas/torikomi.gs', 'utf8'), ctx);
  return ctx as unknown as Gas;
})();

const page = (...ld: unknown[]) =>
  `<html><head><title>x</title>${ld.map((x) => `<script type="application/ld+json">${typeof x === 'string' ? x : JSON.stringify(x)}</script>`).join('')}</head><body>本文</body></html>`;

describe('取りこみ係とアプリの サイトの 一覧', () => {
  it('同じ', () => {
    expect(gas.SITES.map((s) => [s.host, s.name, s.path.source])).toEqual(SITES.map((s) => [s.host, s.name, s.path.source]));
  });
});

describe('取りこみ係: リンクを たしかめる', () => {
  it('レシピの ページだけ 読む。? や # は とる', () => {
    expect(gas.checkUrl('https://www.kurashiru.com/recipes/104a2275-01f1-49ab-a775-0d911b850ac5?utm_source=x#top')).toBe(
      'https://www.kurashiru.com/recipes/104a2275-01f1-49ab-a775-0d911b850ac5',
    );
    expect(gas.checkUrl('https://park.ajinomoto.co.jp/recipe/card/705648/')).toBe('https://park.ajinomoto.co.jp/recipe/card/705648/');
    expect(gas.checkUrl('https://www.kyounoryouri.jp/recipe/605071_%E3%82%B5.html')).toBe('https://www.kyounoryouri.jp/recipe/605071_%E3%82%B5.html');
    expect(gas.checkUrl('https://cookpad.com/jp/recipes/23925852?ref=share')).toBe('https://cookpad.com/jp/recipes/23925852');
  });
  it('ほかの サイト、レシピ いがいの ページ、http、ほかの 書き方は ことわる', () => {
    for (const u of [
      'https://recipe.rakuten.co.jp/recipe/1234567890/',
      'https://www.kurashiru.com/',
      'https://www.kurashiru.com/recipes/104a2275-01f1-49ab-a775-0d911b850ac5/../../api/x',
      'http://www.lettuceclub.net/recipe/dish/37453/',
      'https://www.lettuceclub.net.example.com/recipe/dish/37453/',
      'https://user@www.lettuceclub.net/recipe/dish/37453/',
      'https://www.kikkoman.co.jp/gyoumuyou/recipe/1/',
      'https://cookpad.com/recipe/23925852',
      'https://cookpad.com/jp/recipes/23925852/reactions',
      'https://cookpad.com/us/recipes/1',
      'https://cookpad.com.example.com/jp/recipes/1',
      'javascript:alert(1)',
    ])
      expect(gas.checkUrl(u), u).toBeNull();
  });
  it('うつり先の アドレスを 組み立てる', () => {
    expect(gas.resolveUrl('https://a.jp/x/y/z.html', '/p/q')).toBe('https://a.jp/p/q');
    expect(gas.resolveUrl('https://a.jp/x/y/z.html', 'w.jpg')).toBe('https://a.jp/x/y/w.jpg');
    expect(gas.resolveUrl('https://a.jp/x', '//cdn.jp/i.png')).toBe('https://cdn.jp/i.png');
    expect(gas.resolveUrl('https://a.jp/x', 'https://b.jp/')).toBe('https://b.jp/');
  });
});

describe('取りこみ係: ページの中の レシピの データ', () => {
  it('ほかの データに まざっていても 見つける。何人分・材料・作り方・写真', () => {
    const r = gas.findRecipe(
      page(
        { '@type': 'BreadcrumbList' },
        {
          '@context': 'https://schema.org',
          '@graph': [
            { '@type': 'WebPage' },
            {
              '@type': ['Recipe', 'Thing'],
              name: '鶏の照り焼き &amp; ごはん',
              recipeYield: ['2', '2人前'],
              recipeIngredient: ['・鶏もも肉 1枚', '<b>しょうゆ</b>…大さじ2', '  '],
              recipeInstructions: [
                { '@type': 'HowToStep', text: '（１）鶏肉を 切る。' },
                { '@type': 'HowToSection', name: 'たれ', itemListElement: [{ '@type': 'HowToStep', text: '2. しょうゆを まぜる。' }] },
              ],
              image: [{ '@type': 'ImageObject', url: '/img/a.jpg' }],
            },
          ],
        },
      ),
    );
    expect(r).toEqual({
      name: '鶏の照り焼き & ごはん',
      yield: '2人前',
      ingredients: ['鶏もも肉 1枚', 'しょうゆ 大さじ2'],
      steps: ['鶏肉を 切る。', '【たれ】', 'しょうゆを まぜる。'],
      imageUrl: '/img/a.jpg',
    });
  });
  it('作り方が 1つの文でも 行で分ける。何人分が 英語でも なおす', () => {
    const r = gas.findRecipe(page({ '@type': 'Recipe', name: '豚汁', recipeYield: '4(servings)', recipeInstructions: '切る。\n**1**を煮る。', image: 'https://x.jp/a.jpg' }));
    expect(r).toMatchObject({ yield: '4人分', steps: ['切る。', '1を煮る。'], imageUrl: 'https://x.jp/a.jpg' });
  });
  it('こわれた データは とばす。レシピが なければ null', () => {
    expect(gas.findRecipe(page('{こわれた', { '@type': 'Recipe', name: 'A', recipeIngredient: ['卵 1個'] }))).toMatchObject({ name: 'A' });
    expect(gas.findRecipe(page({ '@type': 'Article', name: 'B' }))).toBeNull();
    expect(gas.findRecipe('<p>なし</p>')).toBeNull();
  });
  it('クックパッドは、ページの 料理の 写真(480 の 大きさ)を つかう', () => {
    const cdn = 'https://img-global-jp.cpcdn.com/recipes/7096371b36ce0ae6';
    const html =
      '<a href="x"><img src="' + cdn + '/100x100cq50/avatar.jpg"></a>' +
      '<div id="recipe_image"><picture>' +
      '<source type="image/webp" srcset="' + cdn + '/480x680f0.5_0.44_1.0q50/%E8%82%89.webp 2x">' +
      '<source type="image/jpeg" srcset="' + cdn + '/240x340f0.5_0.44_1.0q50/%E8%82%89.jpg 1x, ' + cdn + '/480x680f0.5_0.44_1.0q50/%E8%82%89.jpg 2x">' +
      '<img src="' + cdn + '/600x852cq80/%E8%82%89.jpg"></picture></div>';
    expect(gas.sitePhoto('https://cookpad.com/jp/recipes/1', html)).toBe(cdn + '/480x680f0.5_0.44_1.0q50/%E8%82%89.jpg');
    expect(gas.sitePhoto('https://cookpad.com/jp/recipes/1', '<p>写真なし</p>')).toBe('');
    expect(gas.sitePhoto('https://www.orangepage.net/recipes/1', html)).toBe('');
  });
});

describe('取りこみ係: 合言葉', () => {
  const props = () => {
    const m = new Map<string, string>();
    return { getProperty: (k: string) => m.get(k) ?? null, setProperty: (k: string, v: string) => void m.set(k, v) };
  };
  it('はじめての 合言葉を おぼえて、ほかの 合言葉は ことわる', () => {
    const p = props();
    const a = 'a'.repeat(43);
    expect(gas.handle({ key: a, ping: true }, p)).toMatchObject({ ok: true, version: 2 });
    expect(gas.handle({ key: a, ping: true }, p)).toMatchObject({ ok: true });
    expect(gas.handle({ key: 'b'.repeat(43), ping: true }, p)).toEqual({ ok: false, error: 'key' });
    expect(gas.handle({ key: 'short', ping: true }, props())).toEqual({ ok: false, error: 'key' });
  });
  it('取りこめない リンクは、ページを 読まずに ことわる', () => {
    expect(gas.handle({ key: 'a'.repeat(43), url: 'https://recipe.rakuten.co.jp/recipe/1/' }, props())).toEqual({ ok: false, error: 'site' });
    expect(gas.handle({ key: 'a'.repeat(43), url: 'https://cookpad.com/jp/recipes/1/reactions' }, props())).toEqual({ ok: false, error: 'site' });
  });
  it('クックパッドの ページを 読んで、料理の 写真を つける(SNS 用の カードは つかわない)', () => {
    const asked: string[] = [];
    const res = (code: number, type: string, body: string) => ({
      getResponseCode: () => code,
      getHeaders: () => ({ 'Content-Type': type }),
      getContent: () => [...body].map((c) => c.charCodeAt(0)),
      getContentText: () => body,
    });
    const g = gas as unknown as Record<string, unknown>;
    g.UrlFetchApp = {
      fetch(u: string) {
        asked.push(u);
        if (u === 'https://cookpad.com/jp/recipes/23925852')
          return res(
            200,
            'text/html; charset=utf-8',
            page({ '@type': 'Recipe', name: '親子丼', recipeYield: '2人分', recipeIngredient: ['卵 3個'], recipeInstructions: [{ '@type': 'HowToStep', text: '煮る' }], image: 'https://og-image.cookpad.com/global/jp/recipe/23925852?t=1' }) +
              '<div id="recipe_image"><img src="https://img-global-jp.cpcdn.com/recipes/7884063/480x680cq50/a.jpg"></div>',
          );
        if (u === 'https://img-global-jp.cpcdn.com/recipes/7884063/480x680cq50/a.jpg') return res(200, 'image/jpeg', 'JPG');
        return res(404, 'text/plain', '');
      },
    };
    g.Utilities = { base64Encode: (b: number[]) => btoa(String.fromCharCode(...b)) };
    try {
      const out = gas.handle({ key: 'a'.repeat(43), url: 'https://cookpad.com/jp/recipes/23925852?ref=share' }, props());
      expect(out).toMatchObject({ ok: true, version: 2, site: 'クックパッド', recipe: { name: '親子丼', yield: '2人分', ingredients: ['卵 3個'], steps: ['煮る'], image: { type: 'image/jpeg', data: btoa('JPG') } } });
      expect(asked).toEqual(['https://cookpad.com/jp/recipes/23925852', 'https://img-global-jp.cpcdn.com/recipes/7884063/480x680cq50/a.jpg']);
    } finally {
      delete g.UrlFetchApp;
      delete g.Utilities;
    }
  });
});

describe('アプリ: リンク', () => {
  it('取りこめる レシピの ページを 見分けて、リンクを きれいにする', () => {
    expect(siteRecipeUrl('https://kurashiru.com/recipes/104a2275-01f1-49ab-a775-0d911b850ac5?x=1')).toEqual({
      url: 'https://www.kurashiru.com/recipes/104a2275-01f1-49ab-a775-0d911b850ac5',
      site: 'クラシル',
    });
    expect(siteRecipeUrl('https://www.kyounoryouri.jp/recipe/605071_サーモン.html')?.url).toBe(
      'https://www.kyounoryouri.jp/recipe/605071_%E3%82%B5%E3%83%BC%E3%83%A2%E3%83%B3.html',
    );
    expect(siteRecipeUrl('https://www.orangepage.net/recipes/307762')?.site).toBe('オレンジページ');
    expect(siteRecipeUrl('https://www.orangepage.net/recipes')).toBeNull();
    expect(siteRecipeUrl('https://cookpad.com/jp/recipes/23925852?ref=share')).toEqual({ url: 'https://cookpad.com/jp/recipes/23925852', site: 'クックパッド' });
    expect(siteRecipeUrl('https://cookpad.com/recipe/23925852')).toBeNull();
    expect(siteRecipeUrl('https://delishkitchen.tv/recipes/487319420549464487')).toBeNull();
    expect(siteRecipeUrl('ただの文')).toBeNull();
  });
  it('アプリの リンクは、取りこみ係も 読める', () => {
    for (const u of [
      'https://www.kurashiru.com/recipes/104a2275-01f1-49ab-a775-0d911b850ac5',
      'https://www.kyounoryouri.jp/recipe/605071_サーモン.html',
      'https://www.lettuceclub.net/recipe/dish/37453/',
      'https://park.ajinomoto.co.jp/recipe/card/705648/',
      'https://www.kikkoman.co.jp/homecook/search/recipe/00003515/',
      'https://www.orangepage.net/recipes/307762',
      'https://cookpad.com/jp/recipes/23925852',
    ]) {
      const s = siteRecipeUrl(u);
      expect(s && gas.checkUrl(s.url), u).toBe(s?.url);
    }
  });
  it('取りこまない サイトは わけを 教える', () => {
    expect(notSiteReason('https://recipe.rakuten.co.jp/recipe/1/')).toContain('楽天レシピ');
    expect(notSiteReason('https://cookpad.com/jp/recipes/1')).toBeNull();
    expect(notSiteReason('https://delishkitchen.tv/recipes/1')).toContain('デリッシュキッチン');
    expect(notSiteReason('https://www.kurashiru.com/recipes/1')).toBeNull();
    expect(notSiteReason('ただの文')).toBeNull();
  });
  it('取りこみ係の アドレスと 合言葉', () => {
    expect(isFetcherUrl('https://script.google.com/macros/s/AKfycbx1234567890abcdefghijklmnop/exec')).toBe(true);
    expect(isFetcherUrl(' https://script.google.com/macros/s/AKfycbx1234567890abcdefghijklmnop/exec ')).toBe(true);
    expect(isFetcherUrl('https://script.google.com/macros/s/AKfycbx1234567890abcdefghijklmnop/dev')).toBe(false);
    expect(isFetcherUrl('https://example.com/macros/s/AKfycbx1234567890abcdefghijklmnop/exec')).toBe(false);
    const k = newFetcherKey();
    expect(k).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newFetcherKey()).not.toBe(k);
  });
});

describe('アプリ: 取りこみ係に たのむ', () => {
  const f = { url: 'https://script.google.com/macros/s/AKfycbx1234567890abcdefghijklmnop/exec', key: 'k'.repeat(43) };
  const reply = (body: unknown, status = 200) =>
    (async (_u: unknown, init?: RequestInit) => {
      reply.last = init;
      return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
    }) as unknown as typeof fetch;
  reply.last = undefined as RequestInit | undefined;

  it('合言葉を つけて、下しらべの いらない 形で 送る', async () => {
    const r = await fetchSiteRecipe(
      f,
      'https://www.orangepage.net/recipes/1',
      reply({ ok: true, site: 'オレンジページ', recipe: { name: '蒸し煮', yield: '2人分', ingredients: ['豚肉 200g', 3], steps: ['焼く。'], image: { type: 'image/jpeg', data: 'AAAA' } } }),
    );
    expect(JSON.parse(String(reply.last?.body))).toEqual({ url: 'https://www.orangepage.net/recipes/1', key: f.key });
    expect((reply.last?.headers as Record<string, string>)['Content-Type']).toMatch(/^text\/plain/);
    expect(r).toEqual({
      ok: true,
      site: 'オレンジページ',
      recipe: { name: '蒸し煮', yield: '2人分', ingredients: ['豚肉 200g'], steps: ['焼く。'], image: { type: 'image/jpeg', data: 'AAAA' } },
    });
  });
  it('うまく いかなかったときの わけ', async () => {
    expect(await fetchSiteRecipe(f, 'x', reply({ ok: false, error: 'fetch', status: 403 }))).toEqual({ ok: false, error: 'fetch', status: 403 });
    expect(await fetchSiteRecipe(f, 'x', reply({ ok: false, error: 'へん' }))).toMatchObject({ ok: false, error: 'server' });
    expect(await fetchSiteRecipe(f, 'x', reply({ ok: false, error: 'site' }))).toMatchObject({ ok: false, error: 'site' });
    // アプリは 取りこめると 思っているのに 係が ことわる → 係が 古い(クックパッドを 足す前の 版1)
    expect(await fetchSiteRecipe(f, 'https://cookpad.com/jp/recipes/1', reply({ ok: false, error: 'site' }))).toEqual({ ok: false, error: 'old' });
    expect(await fetchSiteRecipe(f, 'x', reply('<html>ログイン</html>'))).toEqual({ ok: false, error: 'access' });
    expect(await fetchSiteRecipe(f, 'x', reply('', 404))).toEqual({ ok: false, error: 'access' });
    const broken = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    expect(await fetchSiteRecipe(f, 'x', broken)).toEqual({ ok: false, error: 'network' });
  });
  it('ためす。古い 取りこみ係は 教える', async () => {
    expect(await pingFetcher(f, reply({ ok: true, version: 2 }))).toEqual({ ok: true });
    expect(await pingFetcher(f, reply({ ok: true, version: 1 }))).toEqual({ ok: false, error: 'old' });
    expect(await pingFetcher(f, reply({ ok: true }))).toEqual({ ok: false, error: 'old' });
    expect(await pingFetcher(f, reply({ ok: false, error: 'key' }))).toEqual({ ok: false, error: 'key' });
  });
  it('クックパッドで データが ないときは、プレミアムの ことも 教える', () => {
    expect(siteErrorMessage('norecipe', undefined, 'クックパッド')).toContain('プレミアム');
    expect(siteErrorMessage('norecipe', undefined, 'クラシル')).not.toContain('プレミアム');
  });
});

describe('アプリ: 欄に入れる', () => {
  const r: SiteRecipe = { name: '豚汁', yield: '4人分', ingredients: ['豚肉 80g', '大根 5cm'], steps: ['切る。', '【しあげ】', '煮る。'] };
  it('材料には 何人分を、作り方には 番号を つける(見出しには つけない)', () => {
    expect(siteRecipeTexts(r)).toEqual({ ingredientsText: '材料（4人分）\n豚肉 80g\n大根 5cm', steps: '1. 切る。\n【しあげ】\n2. 煮る。' });
    expect(siteRecipeTexts({ ...r, yield: '', steps: [] })).toEqual({ ingredientsText: '豚肉 80g\n大根 5cm', steps: '' });
  });
  it('空の欄にだけ 入れる', () => {
    expect(fillFromSite(r, '味の素パーク', {})).toMatchObject({ filled: true, note: expect.stringContaining('味の素パークから、材料と作り方を') });
    const half = fillFromSite(r, '味の素パーク', { ingredientsText: '自分で 書いた' });
    expect(half.patch).toEqual({ steps: '1. 切る。\n【しあげ】\n2. 煮る。' });
    expect(fillFromSite(r, 'x', { ingredientsText: 'a', steps: 'b' })).toMatchObject({ filled: false, patch: {} });
    expect(fillFromSite({ ...r, ingredients: [], steps: [] }, 'x', {})).toMatchObject({ filled: false, note: expect.stringContaining('取りだせません') });
  });
  it('写真を もどす', async () => {
    const b = siteImageBlob({ type: 'image/png', data: btoa('\x89PNG') });
    expect(b.type).toBe('image/png');
    expect(new Uint8Array(await b.arrayBuffer())).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
  });
});

describe('アプリ: 主な材料を えらぶ', async () => {
  const { pickMainIngredients, siteFillNote } = await import('../src/siteFill');
  it('主な材料が まだ ないときだけ、材料の文から 見つけたものを えらぶ', () => {
    const buttons = ['鶏むね肉', '玉ねぎ', '卵', 'にんじん'];
    expect(pickMainIngredients([], '鶏むね肉 150g\n玉ねぎ 1/4個\n溶き卵 1個分', buttons)).toEqual(['鶏むね肉', '玉ねぎ', '卵']);
    expect(pickMainIngredients(['にんじん'], '鶏むね肉 150g', buttons)).toBeNull();
    expect(pickMainIngredients([], 'しょうゆ 大さじ1', buttons)).toBeNull();
    expect(pickMainIngredients([], undefined, buttons)).toBeNull();
  });
  it('お知らせ', () => {
    expect(siteFillNote('クラシル', ['料理名', '材料と作り方', '写真'])).toBe('クラシルから、料理名・材料と作り方・写真を入れました。ちがうところは 直してください。');
  });
});
