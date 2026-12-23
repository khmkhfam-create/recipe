// 画像から読んだ文字を ととのえる しくみ のテスト(段階5)
// 行の文字と場所は、ためしで 実際に読んだ結果の 形を もとにしている(文は ためし用に作ったもの)
import { describe, expect, it } from 'vitest';
import {
  boxesToLines,
  defaultPlace,
  keepLine,
  linesToText,
  ocrPatch,
  ocrSplit,
  slicePlan,
  tidyOcrLine,
  type OcrBox,
  type OcrLine,
} from '../src/ocrText';

const L = (text: string, conf: number, x0: number, y0: number, x1: number, y1: number): OcrLine => ({ text, conf, x0, y0, x1, y1 });

// インスタ風のスクショ(はば 1082)
const insta: OcrLine[] = [
  L('oishii_gohan_kitchen DP', 49, 144, 48, 1049, 100),
  L('ンー 〇 ーー', 0, 36, 1040, 353, 1094),
  L('いい ね ! 1.234 件', 61, 36, 1140, 333, 1181),
  L('oishii_gohan_kitchen 【 鶏 むね 肉 の 甘辛 だ れ 】', 85, 33, 1208, 864, 1252),
  L('し っ と り や わら か で ご は ん が 進む !', 86, 41, 1264, 717, 1302),
  L('【 材 料 】2 人 分', 92, 58, 1378, 289, 1416),
  L('鶏 む ね 肉 1 枚 (300g)', 86, 33, 1436, 399, 1480),
  L('片栗粉 大 さじ 1', 91, 33, 1492, 296, 1528),
  L('し ょ う ゆ 大 さじ 2', 94, 41, 1550, 336, 1586),
  L('みり ん 大 さじ 2', 88, 34, 1608, 297, 1644),
  L('砂糖 小さ じ 2', 90, 33, 1665, 258, 1701),
  L('サラ ダ 油 大 さじ 1', 94, 34, 1721, 336, 1757),
  L('【 作 り 方 】', 90, 58, 1835, 203, 1873),
  L('① 鶏 むね 肉 を そぎ 切り に し て 、 片 栗 粉 を まぶす 。', 83, 33, 1893, 874, 1931),
  L('② フ ライ パン に 油 を 熱し て 、 両 面 を 焼く 。', 92, 33, 1948, 753, 1986),
  L('③ し ょ う ゆ 、 み りん 、 砂 糖 を 入れ て 、 か ら め た ら 完', 86, 33, 2006, 987, 2044),
  L('成 。', 90, 33, 2064, 90, 2100),
  L('# 鶏 むね 肉 # 急 約 レ シ ピ # お うち ご は ん', 84, 33, 2122, 704, 2158),
  L('コメ ント 56 件 を すべ て 見 る', 95, 37, 2190, 436, 2221),
];

// レシピサイト風(材料の分量が 右はしに そろっている)
const site: OcrLine[] = [
  L('ふわ と ろ 親 子 丼', 79, 39, 762, 439, 816),
  L('材料 (2 人 分 )', 93, 72, 989, 351, 1034),
  L('鶏 も も 肉 200g', 84, 44, 1070, 1039, 1110),
  L('玉ねぎ 1/2 個', 87, 44, 1190, 1037, 1230),
  L('卵 3 個', 70, 44, 1287, 1037, 1323),
  L('ご は ん どん ぶり 2 杯 分', 92, 49, 1385, 1038, 1421),
  L('@ だ し 汗 150ml', 78, 44, 1482, 1038, 1518),
  L('作り 方', 92, 73, 1625, 211, 1669),
  L('玉ねぎ は うす 切り 、 鶏 も も 肉 は ひと 口 大 に 切る 。', 93, 128, 1735, 982, 1771),
  L('鍋 に を 入れ て に た て 、 玉 ね ぎ と 鶏 肉 を 入れ て 5 分', 70, 127, 1840, 1026, 1876),
  L('に る 。', 93, 131, 1906, 219, 1938),
  L('と き 卵 を まわ し 入れ 、 ふ た を し て 30 秒 で 火 を 止', 89, 134, 2008, 1010, 2044),
  L('め る 。', 93, 131, 2074, 199, 2106),
];

describe('読む大きさと 切り方', () => {
  it('画面1枚分の画像は 切らない', () => {
    expect(slicePlan(1080, 2400)).toEqual({ pieces: [{ top: 0, height: 2400 }], overlap: 0 });
  });

  it('長い画像は 重ねながら 切る(さいごの切れはしも 重なりより大きい)', () => {
    const { pieces, overlap } = slicePlan(1080, 5324);
    expect(overlap).toBe(216);
    expect(pieces).toEqual([
      { top: 0, height: 2376 },
      { top: 2160, height: 2376 },
      { top: 4320, height: 1004 },
    ]);
    for (let h = 3000; h < 20000; h += 37) {
      const r = slicePlan(1080, h);
      const last = r.pieces[r.pieces.length - 1];
      expect(last.top + last.height).toBe(h);
      expect(last.height).toBeGreaterThan(r.overlap);
    }
  });

  it('重なったところの行は、ちょうど 1回だけ 使う(切れて読めた行は 使わない)', () => {
    const H = 9000;
    const { pieces, overlap } = slicePlan(1080, H);
    for (let c = 30; c < H - 30; c += 7) {
      let used = 0;
      pieces.forEach((p, i) => {
        // 行(高さ 60)が この切れはしに 少しでも入っていれば、切れた形で 読めたことにする
        const y0 = Math.max(c - 30, p.top) - p.top;
        const y1 = Math.min(c + 30, p.top + p.height) - p.top;
        if (y1 - y0 < 10) return;
        if (keepLine(L('x', 90, 0, y0, 100, y1), i, pieces.length, p, overlap)) used++;
      });
      expect(used, `行のまんなか ${c}`).toBe(1);
    }
  });
});

describe('1行を きれいにする', () => {
  it('日本語のまわりの すき間をとる', () => {
    expect(tidyOcrLine('鶏 む ね 肉 1 枚 (300g)')).toBe('鶏むね肉1枚(300g)');
    expect(tidyOcrLine('# 鶏 むね 肉 # 急 約')).toBe('#鶏むね肉#急約');
    expect(tidyOcrLine('Step 1 bake')).toBe('Step 1 bake');
    expect(tidyOcrLine('oishii_gohan_kitchen DP')).toBe('oishii_gohan_kitchen DP');
  });

  it('行の頭の「@」は「●」にする', () => {
    expect(tidyOcrLine('@ だ し 汗 150ml')).toBe('●だし汗150ml');
    expect(tidyOcrLine('$@ しょうゆ 大 さじ 2')).toBe('●しょうゆ大さじ2');
    expect(tidyOcrLine('@cooking_mama')).toBe('@cooking_mama');
  });

  it('全角の数字は ふつうの数字にする', () => {
    expect(tidyOcrLine('３.とき卵を ５分')).toBe('3.とき卵を5分');
  });

  it('行の頭の チェックのしるしは とる', () => {
    expect(tidyOcrLine('√鶏もも肉')).toBe('鶏もも肉');
    expect(tidyOcrLine('✓ 玉ねぎ')).toBe('玉ねぎ');
  });
});

describe('行を つないで 文にする', () => {
  it('アイコンを すてて、すき間の広いところに 空の行を入れ、折り返しを もどす', () => {
    const text = linesToText(insta, 1082);
    expect(text).not.toContain('〇');
    expect(text).toContain('サラダ油大さじ1\n\n【作り方】');
    expect(text).toContain('進む!\n\n【材料】2人分');
    expect(text).toContain('③しょうゆ、みりん、砂糖を入れて、からめたら完成。');
    expect(text).toContain('片栗粉大さじ1\nしょうゆ大さじ2');
  });

  it('右はしに そろった 材料の行は つながない。作り方の 折り返しは つなぐ', () => {
    const text = linesToText(site, 1082);
    expect(text).toContain('鶏もも肉200g\n玉ねぎ1/2個\n卵3個\nごはんどんぶり2杯分\n●だし汗150ml');
    expect(text).toContain('鍋にを入れてにたて、玉ねぎと鶏肉を入れて5分にる。');
    expect(text).toContain('とき卵をまわし入れ、ふたをして30秒で火を止める。');
  });

  it('表の行(左右に はなれた すかすかの行)や、見出しには つながない', () => {
    const lines = [
      L('み り ん 大 計 過 2', 80, 44, 1653, 1038, 1690),
      L('作り 方', 92, 73, 1720, 211, 1760),
      L('の ご は ん', 80, 44, 1800, 1038, 1836),
      L('に の せ る 。', 90, 44, 1856, 300, 1892),
    ];
    expect(linesToText(lines, 1082).split('\n')).toEqual(['みりん大計過2', '作り方', 'のごはん', 'にのせる。']);
  });

  it('何もなければ 空', () => {
    expect(linesToText([], 1000)).toBe('');
    expect(linesToText([L('〇', 3, 0, 0, 10, 10)], 1000)).toBe('');
  });
});

describe('どの欄に入れるか', () => {
  it('インスタ風は 材料と作り方に分ける(名前や #ハッシュタグ、コメントは 入れない)', () => {
    const text = linesToText(insta, 1082);
    expect(defaultPlace(text)).toBe('split');
    const r = ocrSplit(text)!;
    expect(r.ingredientsText).toBe('材料2人分\n鶏むね肉1枚(300g)\n片栗粉大さじ1\nしょうゆ大さじ2\nみりん大さじ2\n砂糖小さじ2\nサラダ油大さじ1');
    expect(r.steps).toBe('①鶏むね肉をそぎ切りにして、片栗粉をまぶす。\n②フライパンに油を熱して、両面を焼く。\n③しょうゆ、みりん、砂糖を入れて、からめたら完成。');
  });

  it('レシピサイト風も 分けられる', () => {
    const r = ocrSplit(linesToText(site, 1082))!;
    expect(r.ingredientsText.split('\n')).toHaveLength(6);
    expect(r.steps.split('\n')).toHaveLength(3);
  });

  it('いまの文は 消さずに、うしろに書き足す', () => {
    const text = linesToText(insta, 1082);
    const r = ocrPatch(text, 'split', { ingredientsText: '', steps: 'まえの作り方', memo: '' });
    expect(r.where).toEqual(['材料', '作り方']);
    expect(r.patch.steps!.startsWith('まえの作り方\n\n①')).toBe(true);
    expect(r.patch.memo).toBeUndefined();
  });

  it('えらんだ欄に 全部入れる。分けられないのに「分ける」なら メモに入れる', () => {
    expect(ocrPatch('いいね！1,234件', 'memo', { ingredientsText: '', steps: '', memo: 'まえ' })).toEqual({
      patch: { memo: 'まえ\n\nいいね！1,234件' },
      where: ['メモ'],
    });
    expect(ocrPatch('ただの文', 'split', { ingredientsText: '', steps: '', memo: '' }).where).toEqual(['メモ']);
    expect(ocrPatch('   ', 'steps', { ingredientsText: '', steps: '', memo: '' })).toEqual({ patch: {}, where: [] });
  });
});

const B = (text: string, conf: number, x0: number, y0: number, x1: number, y1: number): OcrBox => ({ text, conf, x0, y0, x1, y1 });
const read = (boxes: OcrBox[], w: number, h: number) => linesToText(boxesToLines(boxes, w, h), w);

describe('見つけた文字の四角を 行にする', () => {
  it('材料の表は 名前と分量を 1行に。近い行は まぜない。時刻・数・ボタン・アイコンは すてる', () => {
    const text = read(
      [
        B('13:29', 95, 90, 50, 200, 110),
        B('52', 80, 1030, 55, 1090, 105),
        B('クリスマスレシピ', 97, 190, 195, 580, 255),
        B('3/15', 99, 1035, 375, 1120, 420),
        B('ローストチキン', 98, 500, 470, 1110, 540),
        B('材料【2人分】', 95, 450, 785, 760, 840),
        // 「★」が べつの四角で、名前と 少し重なっている(本物の スクショで あったこと)
        B('★', 100, 240, 1048, 312, 1092),
        B('しょうゆ', 90, 284, 1045, 460, 1095),
        B('：大さじ1と1/2', 88, 605, 1045, 930, 1095),
        B('★', 100, 241, 1106, 301, 1150),
        B('酒', 92, 290, 1103, 330, 1153),
        B('：大さじ1', 81, 605, 1103, 800, 1153),
        B('337', 99, 1068, 1390, 1130, 1430),
        B('C', 34, 1165, 2064, 1200, 2100),
        B('cook_mama', 98, 180, 1975, 560, 2030),
        B('フォロー', 99, 690, 1990, 860, 2050),
        B('コメントする…', 97, 120, 2420, 420, 2475),
      ],
      1280,
      2772,
    );
    expect(text).toContain('材料【2人分】');
    expect(text).toContain('★しょうゆ 大さじ1と1/2\n★酒 大さじ1');
    expect(text).toContain('cook_mama');
    for (const junk of ['13:29', '3/15', '337', 'フォロー', 'コメント', 'C\n']) expect(text).not.toContain(junk);
  });

  it('左右2列の 作り方は、左の列 → 右の列。丸の中の番号は 手順の頭に つける', () => {
    const text = read(
      [
        B('ボウルに卵を割り入れて、', 95, 125, 695, 565, 740),
        B('フライパンに油を熱して、', 95, 725, 695, 1130, 740),
        B('3', 99, 40, 742, 80, 792),
        B('砂糖と塩を加えてよく混ぜ', 95, 125, 745, 565, 790),
        B('4', 99, 640, 742, 680, 792),
        B('卵液を流し入れて大きく', 95, 725, 745, 1130, 790),
        B('合わせる。', 95, 125, 795, 300, 840),
        B('混ぜながら焼く。', 95, 725, 795, 1000, 840),
        B('焼き時間はお好みで調整してね', 96, 680, 1270, 1140, 1320),
      ],
      1280,
      2772,
    );
    expect(text.split('\n')).toEqual([
      '3. ボウルに卵を割り入れて、砂糖と塩を加えてよく混ぜ合わせる。',
      '4. フライパンに油を熱して、卵液を流し入れて大きく混ぜながら焼く。',
      '',
      '焼き時間はお好みで調整してね',
    ]);
  });

  it('番号が 1行目の横にあるときも 頭につけ、折り返しは つなぐ', () => {
    const text = read(
      [
        B('2', 95, 40, 1840, 70, 1885),
        B('鍋にだし汁を入れて火にかけ、玉ねぎを入れて5分', 93, 127, 1840, 1026, 1876),
        B('にる。', 93, 131, 1906, 219, 1938),
        B('3', 95, 40, 2000, 70, 2045),
        B('とき卵をまわし入れ、ふたをして30秒で火を止', 93, 134, 2008, 1010, 2044),
        B('める。', 93, 131, 2074, 199, 2106),
      ],
      1082,
      2400,
    );
    // 手順のあいだが 広いので 空の行が入る(それは かまわない)
    expect(text.split('\n').filter(Boolean)).toEqual(['2. 鍋にだし汁を入れて火にかけ、玉ねぎを入れて5分にる。', '3. とき卵をまわし入れ、ふたをして30秒で火を止める。']);
  });

  it('名前の長い 材料の表は、2列と まちがえない', () => {
    const text = read(
      [
        B('鶏ガラスープの素（顆粒）', 90, 100, 100, 520, 145),
        B('小さじ1と1/2', 90, 800, 100, 1180, 145),
        B('しょうがのすりおろし', 90, 100, 155, 520, 200),
        B('大さじ1/2', 90, 800, 155, 1180, 200),
      ],
      1280,
      1000,
    );
    expect(text).toBe('鶏ガラスープの素（顆粒） 小さじ1と1/2\nしょうがのすりおろし 大さじ1/2');
  });

  it('何もなければ 空', () => {
    expect(boxesToLines([], 1000, 2000)).toEqual([]);
    expect(read([B('C', 20, 0, 0, 10, 10)], 1000, 2000)).toBe('');
  });
});
