// 文字を読む道具(PP-OCRv5)に わたす数と、もらった数の 計算。
// 画面やブラウザの道具は使わない(テストしやすいように、ocr.ts と 分けてある)。

/** 文字の場所をさがすとき、画像を どのくらいの はばにするか(小さくすると 速い) */
export function detScale(width: number): number {
  const target = Math.min(960, Math.max(480, width * 0.5));
  return target / width;
}

/** 32 の倍数に そろえる(道具が そういう大きさを ほしがるため) */
export const round32 = (n: number): number => Math.max(32, Math.round(n / 32) * 32);

const DET_MEAN = [0.485, 0.456, 0.406];
const DET_STD = [0.229, 0.224, 0.225];

/** 場所さがし 用:色の数を 道具の形(青・緑・赤の順に 3まい)にする */
export function toDetTensor(px: ArrayLike<number>, w: number, h: number): Float32Array {
  const n = w * h;
  const data = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    data[i] = (px[i * 4 + 2] / 255 - DET_MEAN[0]) / DET_STD[0];
    data[n + i] = (px[i * 4 + 1] / 255 - DET_MEAN[1]) / DET_STD[1];
    data[2 * n + i] = (px[i * 4] / 255 - DET_MEAN[2]) / DET_STD[2];
  }
  return data;
}

export interface DetBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  score: number;
  /** 広げる前の 高さ(文字の大きさの めやす) */
  th: number;
}

/**
 * 「ここに 文字がありそう」の地図(0〜1)から、文字の 四角を作る(DB という やり方)。
 * 0.3 より大きいところの かたまりごとに 四角にし、自信の低いもの(0.6 未満)は すてる。
 * 地図は 文字より少し細いので、四角を 少し外へ広げる。
 */
export function dbBoxes(prob: ArrayLike<number>, w: number, h: number): DetBox[] {
  const n = w * h;
  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  const out: DetBox[] = [];
  for (let s = 0; s < n; s++) {
    if (seen[s] || prob[s] <= 0.3) continue;
    let sp = 0;
    stack[sp++] = s;
    seen[s] = 1;
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    while (sp) {
      const p = stack[--sp];
      const x = p % w;
      const y = (p - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0 && !seen[p - 1] && prob[p - 1] > 0.3) (seen[p - 1] = 1), (stack[sp++] = p - 1);
      if (x < w - 1 && !seen[p + 1] && prob[p + 1] > 0.3) (seen[p + 1] = 1), (stack[sp++] = p + 1);
      if (y > 0 && !seen[p - w] && prob[p - w] > 0.3) (seen[p - w] = 1), (stack[sp++] = p - w);
      if (y < h - 1 && !seen[p + w] && prob[p + w] > 0.3) (seen[p + w] = 1), (stack[sp++] = p + w);
    }
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    if (Math.min(bw, bh) < 3) continue;
    let sum = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) sum += prob[y * w + x];
    const score = sum / (bw * bh);
    if (score < 0.6) continue;
    const d = (bw * bh * 1.5) / (2 * (bw + bh));
    if (Math.min(bw, bh) + 2 * d < 5) continue;
    out.push({ x0: Math.max(0, x0 - d), y0: Math.max(0, y0 - d), x1: Math.min(w, x1 + 1 + d), y1: Math.min(h, y1 + 1 + d), score, th: bh });
  }
  return out;
}

/** 文字を読むときの 画像の高さ */
export const REC_H = 48;

/** 四角を 読むときの形。たてに長い四角は 横にして読む */
export function recShape(bw: number, bh: number, minW = 160): { rotate: boolean; w: number; imgW: number } {
  const rotate = bh / bw >= 1.5;
  const ratio = rotate ? bh / bw : bw / bh;
  const w = Math.max(1, Math.ceil(REC_H * ratio));
  return { rotate, w, imgW: Math.max(minW, w) };
}

/** 読む 用:色の数を 道具の形にする(はば w より右は 0 のまま) */
export function toRecTensor(px: ArrayLike<number>, imgW: number, w: number): Float32Array {
  const n = imgW * REC_H;
  const data = new Float32Array(3 * n);
  const cols = Math.min(w, imgW);
  for (let y = 0; y < REC_H; y++)
    for (let x = 0; x < cols; x++) {
      const i = y * imgW + x;
      data[i] = px[i * 4 + 2] / 127.5 - 1;
      data[n + i] = px[i * 4 + 1] / 127.5 - 1;
      data[2 * n + i] = px[i * 4] / 127.5 - 1;
    }
  return data;
}

/**
 * 道具の答え(場所ごとの 文字の見こみ)を、文字にする(CTC)。
 * いちばん見こみの高い文字を ならべ、同じ文字の つづきと「なし」(0番)を のぞく。
 * chars は 0番が「なし」、1番から 文字の一覧、さいごが 空白。
 */
export function ctcDecode(p: ArrayLike<number>, T: number, C: number, chars: string[]): { text: string; conf: number } {
  let text = '';
  let sum = 0;
  let kept = 0;
  let prev = -1;
  for (let t = 0; t < T; t++) {
    let best = 0;
    let bp = -Infinity;
    const base = t * C;
    for (let k = 0; k < C; k++) {
      const v = p[base + k];
      if (v > bp) {
        bp = v;
        best = k;
      }
    }
    if (best !== 0 && best !== prev) {
      text += chars[best] ?? '';
      sum += bp;
      kept++;
    }
    prev = best;
  }
  return { text, conf: kept ? sum / kept : 0 };
}
