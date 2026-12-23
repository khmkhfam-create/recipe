// 画像の中の文字を読む(Tesseract.js)。スマホの中だけで動き、画像は 外に送らない。
// 読むための道具(約6MB)は、はじめて使うときに このアプリのサイトから受け取り、
// そのあとは スマホに保存しておく(sw.js)。電波がなくても 読める。
import { keepLine, linesToText, ocrScale, slicePlan, type OcrLine } from './ocrText';

/** 読むための道具の 置き場所(vite.config.ts で決める。版がかわると 場所もかわる) */
export const OCR_DIR: string = __OCR_DIR__;
/** 道具をしまう 保存場所の名前(sw.js と同じにする) */
export const OCR_CACHE = 'recipe-cho-' + OCR_DIR.replace(/\//g, '-');

export type OcrStatus = { kind: 'prepare'; first: boolean } | { kind: 'read'; index: number; total: number; ratio: number };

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
    return !!(await cache.match(base() + 'lang/jpn.traineddata.gz'));
  } catch {
    return false;
  }
}

function toPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png'));
}

/**
 * 画像の文字を読む。何枚でも(上から順に)。
 * 長い画像は、画面1枚分くらいずつに切って読む。
 */
export async function readTextFromImages(images: Blob[], onStatus: (s: OcrStatus) => void, signal?: AbortSignal): Promise<string> {
  const first = !(await ocrReady());
  if (first && !navigator.onLine) throw new OcrError('offline');
  if (signal?.aborted) throw new OcrError('cancel');
  onStatus({ kind: 'prepare', first });

  // 読む道具は 大きいので、使うときに はじめて読みこむ
  const { createWorker } = await import('tesseract.js');
  let at = { index: 0, total: images.length, piece: 0, pieces: 1 };
  const report = (ratio: number) =>
    onStatus({ kind: 'read', index: at.index, total: at.total, ratio: Math.min(1, (at.piece + ratio) / at.pieces) });

  let worker: Awaited<ReturnType<typeof createWorker>>;
  try {
    worker = await createWorker('jpn', 1, {
      workerPath: base() + 'worker.min.js',
      corePath: base() + 'core',
      langPath: base() + 'lang',
      gzip: true,
      cacheMethod: 'none',
      workerBlobURL: false,
      logger: (m) => {
        if (m.status === 'recognizing text') report(m.progress);
      },
    });
  } catch {
    throw new OcrError(navigator.onLine ? 'load' : 'offline');
  }

  // 「やめる」を押したら、読むのを止める
  let stop: () => void = () => {};
  const stopped = new Promise<never>((_, reject) => {
    stop = () => reject(new OcrError('cancel'));
  });
  stopped.catch(() => {});
  const onAbort = () => {
    stop();
    void worker.terminate().catch(() => {});
  };
  signal?.addEventListener('abort', onAbort);

  try {
    const texts: string[] = [];
    for (let i = 0; i < images.length; i++) {
      if (signal?.aborted) throw new OcrError('cancel');
      const bmp = await createImageBitmap(images[i]);
      try {
        const scale = ocrScale(bmp.width);
        const w = Math.round(bmp.width * scale);
        const h = Math.round(bmp.height * scale);
        const { pieces, overlap } = slicePlan(w, h);
        const lines: OcrLine[] = [];
        for (let p = 0; p < pieces.length; p++) {
          at = { index: i, total: images.length, piece: p, pieces: pieces.length };
          report(0);
          const piece = pieces[p];
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = piece.height;
          const ctx = canvas.getContext('2d')!;
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, w, piece.height);
          ctx.drawImage(bmp, 0, piece.top / scale, bmp.width, piece.height / scale, 0, 0, w, piece.height);
          const png = await toPng(canvas);
          const { data } = await Promise.race([worker.recognize(png, {}, { blocks: true, text: false }), stopped]);
          for (const block of data.blocks ?? []) {
            for (const para of block.paragraphs) {
              for (const l of para.lines) {
                const line: OcrLine = { text: l.text, conf: l.confidence, x0: l.bbox.x0, y0: l.bbox.y0, x1: l.bbox.x1, y1: l.bbox.y1 };
                if (keepLine(line, p, pieces.length, piece, overlap)) lines.push({ ...line, y0: line.y0 + piece.top, y1: line.y1 + piece.top });
              }
            }
          }
        }
        const text = linesToText(lines, w);
        if (text) texts.push(text);
      } finally {
        bmp.close();
      }
    }
    return texts.join('\n\n');
  } catch (e) {
    if (e instanceof OcrError) throw e;
    const code: OcrError['code'] = signal?.aborted ? 'cancel' : 'other';
    throw new OcrError(code, e instanceof Error ? e.message : String(e));
  } finally {
    signal?.removeEventListener('abort', onAbort);
    void worker.terminate().catch(() => {});
  }
}

/** こまったときの お知らせ(やさしい日本語) */
export function ocrErrorMessage(e: unknown): string {
  const code = e instanceof OcrError ? e.code : 'other';
  switch (code) {
    case 'offline':
      return 'はじめて文字を読むときは、インターネットが必要です（読むための道具 約6MB を受け取ります）。つながるところで、もう一度 ためしてください。';
    case 'load':
      return '読むための道具を 受け取れませんでした。インターネットに つながっているかを 確かめて、もう一度 ためしてください。';
    case 'cancel':
      return '読むのを やめました。';
    default:
      return '文字を読めませんでした。もう一度 ためしてください。';
  }
}
