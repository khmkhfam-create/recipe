// YouTube の 動画の説明から、材料と作り方を見つける しくみ と、公式の窓口との やりとり の テスト。
// 説明の文は、よくある書き方をまねて 作ったもの(実際の動画の文ではない)。
import { describe, expect, it } from 'vitest';
import { descriptionForMemo, fillFromDescription, recipeFromDescription } from '../src/share';
import { errorMessage, fetchVideoInfo, isLikelyApiKey, maskKey, readError } from '../src/youtubeApi';

describe('動画の説明から 材料と作り方を見つける', () => {
  it('「材料」「作り方」の見出しがある', () => {
    const d = [
      '今日は 豚の生姜焼きを作りました！',
      '',
      '【材料】（2人分）',
      '豚ロース 200g',
      '玉ねぎ 1/2個',
      '＜タレ＞',
      'しょうゆ 大さじ2',
      'みりん 大さじ2',
      '',
      '【作り方】',
      '① 玉ねぎを うす切りにする。',
      '② 豚肉を焼き、タレをからめる。',
      '',
      '▼チャンネル登録はこちら',
      'https://example.com/channel',
      '#料理 #簡単',
    ].join('\n');
    expect(recipeFromDescription(d)).toEqual({
      ingredientsText: '材料（2人分）\n豚ロース 200g\n玉ねぎ 1/2個\n＜タレ＞\nしょうゆ 大さじ2\nみりん 大さじ2',
      steps: '① 玉ねぎを うす切りにする。\n② 豚肉を焼き、タレをからめる。',
    });
  });

  it('見出しがなく、「...」で分量を書いている(目次や お知らせ もある)', () => {
    const d = [
      '00:00 はじまり',
      '01:30 材料',
      '03:10 揚げる',
      '',
      'お店のグッズ',
      'https://example.com/shop',
      'クーポンコード：abc',
      '',
      '★今回のレシピ↓',
      'ーーーーーーーー',
      '鶏もも肉...1枚（300g）',
      '塩...小さじ1/2',
      'こしょう...少々',
      '片栗粉...大さじ3',
      '揚げ油...適量',
      '',
      'から揚げ',
      '',
      '鶏肉を ひと口大に切り、塩とこしょうを もみこむ。',
      '',
      '片栗粉をまぶして、170度の油で 4分揚げる',
      'いったん取り出して休ませ、高温で もう一度揚げて完成',
      'ーーーーーーーー',
      '◆アプリ',
      'https://example.com/app',
    ].join('\n');
    expect(recipeFromDescription(d)).toEqual({
      ingredientsText: '鶏もも肉...1枚（300g）\n塩...小さじ1/2\nこしょう...少々\n片栗粉...大さじ3\n揚げ油...適量',
      steps: '鶏肉を ひと口大に切り、塩とこしょうを もみこむ。\n\n片栗粉をまぶして、170度の油で 4分揚げる\nいったん取り出して休ませ、高温で もう一度揚げて完成',
    });
  });

  it('「材料：」「作り方：」と、・のついた材料', () => {
    const d = '材料：\n・卵 2個\n・砂糖 大さじ1\n・牛乳 100ml\n\n作り方：\n1. 卵と砂糖を まぜる。\n2. 牛乳を入れて 焼く。\n\n#おやつ #簡単';
    expect(recipeFromDescription(d)).toEqual({
      ingredientsText: '・卵 2個\n・砂糖 大さじ1\n・牛乳 100ml',
      steps: '1. 卵と砂糖を まぜる。\n2. 牛乳を入れて 焼く。',
    });
  });

  it('作り方だけ書いてある', () => {
    expect(recipeFromDescription('作り方\n1. キャベツを切る\n2. 塩でもむ')).toEqual({ ingredientsText: '', steps: '1. キャベツを切る\n2. 塩でもむ' });
  });

  it('材料だけ書いてある', () => {
    expect(recipeFromDescription('【材料】\nごはん 300g\n卵 2個\n\nチャンネル登録お願いします！')).toEqual({ ingredientsText: 'ごはん 300g\n卵 2個', steps: '' });
  });

  it('レシピが書いていなければ null', () => {
    expect(recipeFromDescription('今日は カレーを作りました！\nみんなも作ってみてね\nhttps://example.com')).toBeNull();
    expect(recipeFromDescription('')).toBeNull();
    expect(recipeFromDescription('00:00 オープニング\n02:02 材料紹介\n04:14 調理開始')).toBeNull();
  });

  it('メモに入れるときは、リンクと #ハッシュタグの行をとる', () => {
    expect(descriptionForMemo('おいしい！\nhttps://example.com\n\n\n\nまた作る\n#料理 #簡単')).toBe('おいしい！\n\nまた作る');
  });
});

describe('動画の説明を 欄に入れる', () => {
  const desc = '【材料】\n卵 2個\nごはん 300g\n【作り方】\n1. 卵を焼く。\n2. ごはんにのせる。';
  it('空の欄にだけ入れる', () => {
    expect(fillFromDescription(desc, {})).toMatchObject({ kind: 'filled', patch: { ingredientsText: '卵 2個\nごはん 300g', steps: '1. 卵を焼く。\n2. ごはんにのせる。' } });
    const r = fillFromDescription(desc, { ingredientsText: '自分で書いた材料' });
    expect(r.patch).toEqual({ steps: '1. 卵を焼く。\n2. ごはんにのせる。' });
    expect(r.note).toContain('作り方を入れました');
    expect(fillFromDescription(desc, { ingredientsText: 'a', steps: 'b' }).kind).toBe('none');
  });
  it('レシピが見つからなければ、説明をメモに入れる(2回は入れない)', () => {
    const d = 'きょうは カレーを作りました！\nhttps://example.com';
    const r = fillFromDescription(d, { memo: '辛口で' });
    expect(r).toMatchObject({ kind: 'memo', patch: { memo: '辛口で\n\nきょうは カレーを作りました！' } });
    expect(fillFromDescription(d, { memo: r.patch.memo }).kind).toBe('none');
    expect(fillFromDescription('', {}).kind).toBe('none');
  });
});

describe('YouTube の公式の窓口', () => {
  const key = 'AIza' + 'x'.repeat(35);
  it('鍵の形', () => {
    expect(isLikelyApiKey(key)).toBe(true);
    expect(isLikelyApiKey(`  ${key}\n`)).toBe(true);
    expect(isLikelyApiKey('AIza123')).toBe(false);
    expect(isLikelyApiKey('こんにちは')).toBe(false);
    expect(maskKey(key)).toBe('AIza…xxxx');
  });

  const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  it('題名と説明を もらえる', async () => {
    let asked = '';
    const f = (async (u: string) => {
      asked = u;
      return new Response(JSON.stringify({ items: [{ snippet: { title: '親子丼', description: '材料…' } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await fetchVideoInfo('abcdefghijk', key, f)).toEqual({ ok: true, info: { title: '親子丼', description: '材料…' } });
    expect(asked).toContain('id=abcdefghijk');
    expect(asked).toContain('part=snippet');
  });

  it('動画がなければ not-found', async () => {
    expect(await fetchVideoInfo('abcdefghijk', key, reply(200, { items: [] }))).toEqual({ ok: false, error: 'not-found' });
  });

  it('電波がないときなど(つながらない)', async () => {
    const f = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    const r = await fetchVideoInfo('abcdefghijk', key, f);
    expect(r.ok).toBe(false);
  });

  it('うまくいかなかった わけを 読みとる', () => {
    expect(readError(400, { error: { message: 'API key not valid. Please pass a valid API key.', errors: [{ reason: 'badRequest' }], details: [{ reason: 'API_KEY_INVALID' }] } })).toBe('bad-key');
    expect(readError(403, { error: { message: 'The request cannot be completed because you have exceeded your quota.', errors: [{ reason: 'quotaExceeded' }] } })).toBe('quota');
    expect(readError(403, { error: { message: 'Requests from referer https://example.com/ are blocked.', details: [{ reason: 'API_KEY_HTTP_REFERRER_BLOCKED' }] } })).toBe('referrer');
    expect(readError(403, { error: { message: 'YouTube Data API v3 has not been used in project 1 before or it is disabled.', errors: [{ reason: 'accessNotConfigured' }] } })).toBe('not-enabled');
    expect(readError(500, null)).toBe('other');
    expect(errorMessage('quota')).toContain('あした');
  });
});
