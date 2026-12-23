// 画像の中の文字を読む(PP-OCRv5 と onnxruntime-web)。スマホの中だけで動き、画像は 外に送らない。
// 読むための道具(約36MB)は、はじめて使うときに このアプリのサイトから受け取り、
// そのあとは スマホに保存しておく(sw.js)。電波がなくても 読める。
import type * as Ort from 'onnxruntime-web';
import { ctcDecode, dbBoxes, detScale, recShape, REC_H, round32, toDetTensor, toRecTensor, type DetBox } from './ocrNet';
import { boxesToLines, guessTitle, keepLine, linesToText, slicePlan, type OcrBox } from './ocrText';

/** 読むための道具の 置き場所(vite.config.ts で決める。版がかわると 場所もかわる) */
export const OCR_DIR: string = __OCR_DIR__;
/** 道具をしまう 保存場所の名前(sw.js と同じにする) */
export const OCR_CACHE = 'recipe-cho-' + OCR_DIR.replace(/\//g, '-');
/** はじめに受け取る 大きなファイルと その大きさ(vite.config.ts で決める) */
const OCR_FILES: { path: string; size: number }[] = __OCR_FILES__;
/** はじめに受け取る量(MB) */
export const OCR_MB = Math.round(OCR_FILES.reduce((a, f) => a + f.size, 0) / 1e6);

export type OcrStatus =
  | { kind: 'prepare'; first: boolean; ratio: number }
  | { kind: 'read'; index: number; total: number; ratio: number };

/** 読んだ結果。title は 料理名の候補(なければ 空) */
export interface OcrResult {
  text: string;
  title: string;
}

export class OcrError extends Error {
  constructor(
    public code: 'offline' | 'load' | 'cancel' | 'other',
    message: string = code,
  ) {
    super(message);
  }
}

const base = () => new URL(OCR_DIR + '/', document.baseURI).href;

/** 読むための道具が、もう スマホに保存してあるか */
export async function ocrReady(): Promise<boolean> {
  try {
    if (!('caches' in window) || !(await caches.has(OCR_CACHE))) return false;
    const cache = await caches.open(OCR_CACHE);
    return !!(await cache.match(base() + 'rec.onnx'));
  } catch {
    return false;
  }
}

/** ファイルを受け取る(受け取った量を 少しずつ知らせる) */
async function fetchBytes(url: string, onBytes: (n: number) => void, signal?: AbortSignal): Promise<Uint8Array> {
  const res = await fetch(url, { signal });
  if (!res.ok || !res.body) throw new Error(`${res.status} ${url}`);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    onBytes(value.length);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

interface Engine {
  ort: typeof Ort;
  det: Ort.InferenceSession;
  rec: Ort.InferenceSession;
  chars: string[];
}

/** 道具は 一度 用意したら、アプリを とじるまで 使いまわす */
let engine: Promise<Engine> | null = null;

async function loadEngine(onRatio: (r: number) => void, signal?: AbortSignal): Promise<Engine> {
  const total = OCR_FILES.reduce((a, f) => a + f.size, 0);
  let got = 0;
  const bytes: Record<string, Uint8Array> = {};
  for (const f of OCR_FILES) {
    bytes[f.path] = await fetchBytes(
      base() + f.path,
      (n) => {
        got += n;
        onRatio(Math.min(1, got / total));
      },
      signal,
    );
  }
  // 道具を動かす しくみ。アプリの ほかの部分とは べつに、道具の場所から 読みこむ
  const ort = (await import(/* @vite-ignore */ base() + 'ort.wasm.min.mjs')) as typeof Ort;
  ort.env.wasm.wasmPaths = base();
  ort.env.wasm.wasmBinary = bytes['ort-wasm-simd-threaded.wasm'];
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = 'error';
  const opt: Ort.InferenceSession.SessionOptions = { executionProviders: ['wasm'], graphOptimizationLevel: 'all', logSeverityLevel: 3 };
  const det = await ort.InferenceSession.create(bytes['det.onnx'], opt);
  const rec = await ort.InferenceSession.create(bytes['rec.onnx'], opt);
  const dict = JSON.parse(new TextDecoder().decode(bytes['dict.json'])) as string[];
  return { ort, det, rec, chars: ['', ...dict, ' '] };
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

/**
 * 画像の文字を読む。何枚でも(上から順に)。
 * 1. 文字が書いてある 場所を さがす(長い画像は 画面1枚分くらいずつに切って さがす)
 * 2. 場所ごとに 文字を読む
 * 3. 行に ならべて、文にする
 */
export async function readTextFromImages(
  images: Blob[],
  onStatus: (s: OcrStatus) => void,
  signal?: AbortSignal,
  /** 調べる用:見つけた 文字の四角を もらう(ためしの スクリプトで使う) */
  onBoxes?: (boxes: OcrBox[], width: number, height: number) => void,
): Promise<OcrResult> {
  const first = !(await ocrReady());
  if (first && !navigator.onLine) throw new OcrError('offline');
  const stopIfAsked = () => {
    if (signal?.aborted) throw new OcrError('cancel');
  };
  stopIfAsked();
  onStatus({ kind: 'prepare', first, ratio: 0 });

  let eng: Engine;
  try {
    engine ??= loadEngine((ratio) => onStatus({ kind: 'prepare', first, ratio }), signal);
    eng = await engine;
  } catch (e) {
    engine = null;
    if (signal?.aborted) throw new OcrError('cancel');
    throw new OcrError(navigator.onLine ? 'load' : 'offline', e instanceof Error ? e.message : String(e));
  }

  try {
    const texts: string[] = [];
    let title = '';
    for (let i = 0; i < images.length; i++) {
      stopIfAsked();
      const report = (ratio: number) => onStatus({ kind: 'read', index: i, total: images.length, ratio });
      report(0);
      const bmp = await createImageBitmap(images[i]);
      try {
        const W = bmp.width;
        const H = bmp.height;
        // 1. 文字の場所を さがす(小さくした画像で)
        const { pieces, overlap } = slicePlan(W, H);
        const sc = detScale(W);
        const found: DetBox[] = [];
        for (let p = 0; p < pieces.length; p++) {
          stopIfAsked();
          const piece = pieces[p];
          const dw = round32(W * sc);
          const dh = round32(piece.height * sc);
          const [, ctx] = canvas(dw, dh);
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, dw, dh);
          ctx.drawImage(bmp, 0, piece.top, W, piece.height, 0, 0, dw, dh);
          const input = new eng.ort.Tensor('float32', toDetTensor(ctx.getImageData(0, 0, dw, dh).data, dw, dh), [1, 3, dh, dw]);
          const out = await eng.det.run({ [eng.det.inputNames[0]]: input });
          const prob = out[eng.det.outputNames[0]].data as Float32Array;
          for (const b of dbBoxes(prob, dw, dh)) {
            const sy = piece.height / dh;
            const box = { x0: (b.x0 * W) / dw, x1: (b.x1 * W) / dw, y0: b.y0 * sy, y1: b.y1 * sy, score: b.score, th: b.th * sy };
            if (keepLine(box, p, pieces.length, piece, overlap)) found.push({ ...box, y0: box.y0 + piece.top, y1: box.y1 + piece.top });
          }
          report((0.15 * (p + 1)) / pieces.length);
        }

        // 2. 場所ごとに 文字を読む(もとの大きさの画像から 切りぬく)
        const boxes: OcrBox[] = [];
        const [c, ctx] = canvas(REC_H, REC_H);
        for (let k = 0; k < found.length; k++) {
          stopIfAsked();
          const b = found[k];
          const bw = b.x1 - b.x0;
          const bh = b.y1 - b.y0;
          const { rotate, w, imgW } = recShape(bw, bh);
          c.width = imgW;
          c.height = REC_H;
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, imgW, REC_H);
          if (rotate) {
            // たてに長い四角は、左へ 90度 まわして 読む
            ctx.save();
            ctx.translate(0, REC_H);
            ctx.rotate(-Math.PI / 2);
            ctx.drawImage(bmp, b.x0, b.y0, bw, bh, 0, 0, REC_H, w);
            ctx.restore();
          } else {
            ctx.drawImage(bmp, b.x0, b.y0, bw, bh, 0, 0, w, REC_H);
          }
          const input = new eng.ort.Tensor('float32', toRecTensor(ctx.getImageData(0, 0, imgW, REC_H).data, imgW, w), [1, 3, REC_H, imgW]);
          const out = await eng.rec.run({ [eng.rec.inputNames[0]]: input });
          const o = out[eng.rec.outputNames[0]];
          const [, T, C] = o.dims;
          const r = ctcDecode(o.data as Float32Array, T, C, eng.chars);
          if (r.text.trim()) boxes.push({ text: r.text, conf: r.conf * 100, x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, th: b.th });
          report(0.15 + (0.85 * (k + 1)) / found.length);
        }

        // 3. 行に ならべて 文にする
        onBoxes?.(boxes, W, H);
        const lines = boxesToLines(boxes, W, H);
        title ||= guessTitle(lines, W, H);
        const text = linesToText(lines, W);
        if (text) texts.push(text);
      } finally {
        bmp.close();
      }
    }
    return { text: texts.join('\n\n'), title };
  } catch (e) {
    if (e instanceof OcrError) throw e;
    const code: OcrError['code'] = signal?.aborted ? 'cancel' : 'other';
    throw new OcrError(code, e instanceof Error ? e.message : String(e));
  }
}

/** こまったときの お知らせ(やさしい日本語) */
export function ocrErrorMessage(e: unknown): string {
  const code = e instanceof OcrError ? e.code : 'other';
  switch (code) {
    case 'offline':
      return `はじめて文字を読むときは、インターネットが必要です（読むための道具 約${OCR_MB}MB を受け取ります）。Wi-Fi などに つながるところで、もう一度 ためしてください。`;
    case 'load':
      return '読むための道具を 受け取れませんでした。インターネットに つながっているかを 確かめて、もう一度 ためしてください。';
    case 'cancel':
      return '読むのを やめました。';
    default:
      return '文字を読めませんでした。もう一度 ためしてください。';
  }
}
