import { newId } from './text';
import type { PhotoSet, RecordImage } from './types';
import { fetchThumbnail } from './youtube';

/** 大きい写真の、長い辺の最大(px) */
export const PHOTO_LONG = 1280;
/** 一覧の写真の、短い辺の最大(px)。2列で並べても ぼやけない大きさ */
export const THUMB_SHORT = 480;

/** 記録用の画像の、短い辺の最大(px)。スマホのスクリーンショット(横 1080)は そのままの大きさ */
export const RECORD_SHORT = 1280;
/** 記録用の画像の、長い辺の最大(px)。たてに長い スクリーンショットも 読めるように 大きめ */
export const RECORD_LONG = 8000;
/** 記録用の画像の、画素の数の最大(1600万)。スマホが 重くならないように */
export const RECORD_AREA = 16_000_000;
/** 記録用の画像を ならべるときの 小さい画像の、短い辺(px) */
export const RECORD_THUMB_SHORT = 360;

type Size = { w: number; h: number };

/** 記録用の画像の大きさ:文字が読めるように、横はなるべく そのまま(大きくはしない) */
export function recordSize(w: number, h: number): Size {
  const s = Math.min(1, RECORD_SHORT / Math.min(w, h), RECORD_LONG / Math.max(w, h), Math.sqrt(RECORD_AREA / (w * h)));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

/** 記録用の 小さい画像の大きさ */
export function recordThumbSize(w: number, h: number): Size {
  const s = Math.min(1, RECORD_THUMB_SHORT / Math.min(w, h), 1600 / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

/** 大きい写真の大きさ:長い辺を PHOTO_LONG 以下にする(大きくはしない) */
export function photoSize(w: number, h: number): Size {
  const s = Math.min(1, PHOTO_LONG / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

/** 一覧の写真の大きさ:短い辺を THUMB_SHORT 以下にする(長い辺も PHOTO_LONG まで) */
export function thumbSize(w: number, h: number): Size {
  const s = Math.min(1, THUMB_SHORT / Math.min(w, h), PHOTO_LONG / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

export type Box = { x: number; y: number; w: number; h: number };

/**
 * 画像のまわりの 黒い帯(YouTube のサムネイルに入るもの)を見つけて、中身の場所を返す。
 * data は 画像の色(RGBA が 4つずつ並んだもの)。
 */
export function findContentBox(data: Uint8ClampedArray, w: number, h: number): Box {
  const dark = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    return Math.max(data[i], data[i + 1], data[i + 2]) < 28;
  };
  const rowDark = (y: number) => {
    for (let x = 0; x < w; x += 2) if (!dark(x, y)) return false;
    return true;
  };
  const colDark = (x: number, y0: number, y1: number) => {
    for (let y = y0; y < y1; y += 2) if (!dark(x, y)) return false;
    return true;
  };
  let top = 0;
  while (top < h && rowDark(top)) top++;
  let bottom = h;
  while (bottom > top && rowDark(bottom - 1)) bottom--;
  let left = 0;
  while (left < w && colDark(left, top, bottom)) left++;
  let right = w;
  while (right > left && colDark(right - 1, top, bottom)) right--;

  // 少しだけの帯は そのまま。ほとんど真っ黒な画像も そのまま
  const minY = h * 0.04;
  const minX = w * 0.04;
  if (top < minY) top = 0;
  if (h - bottom < minY) bottom = h;
  if (left < minX) left = 0;
  if (w - right < minX) right = w;
  if (bottom - top < h * 0.3 || right - left < w * 0.3) return { x: 0, y: 0, w, h };
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** 画像ファイルを読みこむ(写真の向きも正しくする) */
async function decode(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('この写真は読みこめませんでした。スクリーンショットにしてから選んでみてください。');
  }
}

function drawToBlob(img: ImageBitmap, box: Box, size: Size, quality: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = size.w;
  canvas.height = size.h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff'; // すき通った画像(PNG)の うしろを白にする
  ctx.fillRect(0, 0, size.w, size.h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, box.x, box.y, box.w, box.h, 0, 0, size.w, size.h);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('写真を保存できませんでした。'))), 'image/jpeg', quality),
  );
}

/** 画像から、大きい写真と 一覧用の小さい写真を作る */
export async function makePhotos(blob: Blob, trimBars = false): Promise<{ photo: Blob; thumb: Blob }> {
  const img = await decode(blob);
  try {
    let box: Box = { x: 0, y: 0, w: img.width, h: img.height };
    if (trimBars) {
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0);
      box = findContentBox(ctx.getImageData(0, 0, img.width, img.height).data, img.width, img.height);
    }
    const photo = await drawToBlob(img, box, photoSize(box.w, box.h), 0.82);
    const thumb = await drawToBlob(img, box, thumbSize(box.w, box.h), 0.8);
    return { photo, thumb };
  } finally {
    img.close();
  }
}

/** YouTube の動画のサムネイルを取ってきて、写真にする。取れなければ null */
export async function youTubePhotos(videoId: string): Promise<PhotoSet | null> {
  const got = await fetchThumbnail(videoId);
  if (!got) return null;
  const { photo, thumb } = await makePhotos(got.blob, got.mayHaveBars);
  return { photo, thumb, from: 'youtube', videoId };
}

/** 記録用の画像を作る(文字が読める大きさで残す) */
export async function makeRecordImage(blob: Blob): Promise<RecordImage> {
  const img = await decode(blob);
  try {
    const box: Box = { x: 0, y: 0, w: img.width, h: img.height };
    const size = recordSize(img.width, img.height);
    const image = await drawToBlob(img, box, size, 0.85);
    const thumb = await drawToBlob(img, box, recordThumbSize(img.width, img.height), 0.78);
    return { id: newId(), image, thumb, w: size.w, h: size.h };
  } finally {
    img.close();
  }
}
