// 文字を読む道具(PP-OCRv5)に わたす数と もらった数の 計算のテスト(段階5)
import { describe, expect, it } from 'vitest';
import { ctcDecode, dbBoxes, detScale, recShape, round32, toRecTensor } from '../src/ocrNet';

describe('場所さがし', () => {
  it('画像の はばを 半分くらいにする(小さすぎず 大きすぎず)', () => {
    expect(detScale(1280)).toBe(0.5);
    expect(detScale(600)).toBe(0.8);
    expect(detScale(3000)).toBe(960 / 3000);
    expect(round32(640)).toBe(640);
    expect(round32(1386)).toBe(1376);
    expect(round32(5)).toBe(32);
  });

  it('「文字がありそう」の かたまりを 少し広げた四角にする。うすいもの・細すぎるものは すてる', () => {
    const w = 30;
    const h = 20;
    const prob = new Float32Array(w * h);
    const fill = (x0: number, y0: number, x1: number, y1: number, v: number) => {
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) prob[y * w + x] = v;
    };
    fill(2, 3, 7, 5, 0.9); // 文字
    fill(12, 3, 17, 5, 0.5); // うすい(自信が低い)
    fill(2, 12, 20, 13, 0.95); // 細い線
    const boxes = dbBoxes(prob, w, h);
    expect(boxes).toHaveLength(1);
    const b = boxes[0];
    // はば6・高さ3 → 6×3×1.5 ÷ (2×9) = 1.5 だけ 外へ広げる
    expect([b.x0, b.y0, b.x1, b.y1]).toEqual([0.5, 1.5, 9.5, 7.5]);
    expect(b.score).toBeCloseTo(0.9);
    expect(b.th).toBe(3);
  });
});

describe('文字を読む', () => {
  it('横長の四角は そのまま、たてに長い四角は 横にして読む', () => {
    expect(recShape(200, 40)).toEqual({ rotate: false, w: 240, imgW: 240 });
    expect(recShape(40, 20)).toEqual({ rotate: false, w: 96, imgW: 160 });
    expect(recShape(30, 60)).toEqual({ rotate: true, w: 96, imgW: 160 });
  });

  it('色は −1〜1 にし、右の あまりは 0 のまま', () => {
    const imgW = 4;
    const px = new Uint8ClampedArray(imgW * 48 * 4).fill(255);
    px[0] = px[1] = px[2] = 0; // 左上だけ 黒
    const t = toRecTensor(px, imgW, 2);
    const n = imgW * 48;
    expect(t[0]).toBe(-1);
    expect(t[1]).toBe(1);
    expect(t[2]).toBe(0);
    expect(t[n + 1]).toBe(1);
    expect(t[2 * n + 3]).toBe(0);
  });

  it('同じ文字の つづきと「なし」を のぞいて 文字にする', () => {
    const chars = ['', 'あ', 'い', ' '];
    const steps = [1, 1, 0, 1, 2];
    const C = chars.length;
    const p = new Float32Array(steps.length * C);
    steps.forEach((k, t) => {
      p[t * C + k] = 0.8;
    });
    p[4 * C + 2] = 0.6;
    const r = ctcDecode(p, steps.length, C, chars);
    expect(r.text).toBe('ああい');
    expect(r.conf).toBeCloseTo((0.8 + 0.8 + 0.6) / 3);
  });
});
