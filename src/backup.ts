// バックアップ:全部のレシピ(写真・画像も)を 1つのファイル(ZIP)に書き出す/読みこむ
// ZIP = いくつかのファイルを 1つにまとめる形。パソコンで開くと、中の写真も見られる。
import type { Recipe, RecordImage } from './types';

export const BACKUP_APP = 'ouchi-recipe-cho';
export const BACKUP_FORMAT = 1;

// ================= ZIP(圧縮しない、いちばん かんたんな形) =================

let crcTable: Uint32Array | null = null;

/** ファイルが こわれていないかを調べるための 番号(CRC32) */
export function crc32(bytes: Uint8Array, crc = 0): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = ~crc >>> 0;
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

export interface ZipEntry {
  name: string;
  data: Blob;
}

function dosTime(d: Date): { time: number; date: number } {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** ファイルを まとめて ZIP にする */
export async function makeZip(entries: ZipEntry[], now = new Date()): Promise<Blob> {
  const enc = new TextEncoder();
  const { time, date } = dosTime(now);
  const parts: BlobPart[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.name);
    // 番号を作るために 1つずつ読む(全部を いっぺんに読むと、スマホが重くなる)
    const crc = crc32(new Uint8Array(await e.data.arrayBuffer()));
    const size = e.data.size;

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // 読むのに必要な版
    local.setUint16(6, 0x0800, true); // 名前は UTF-8
    local.setUint16(8, 0, true); // 圧縮しない
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, size, true);
    local.setUint32(22, size, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    parts.push(local.buffer, name, e.data);

    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(10, 0, true);
    c.setUint16(12, time, true);
    c.setUint16(14, date, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, size, true);
    c.setUint32(24, size, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    const row = new Uint8Array(46 + name.length);
    row.set(new Uint8Array(c.buffer), 0);
    row.set(name, 46);
    central.push(row);
    offset += 30 + name.length + size;
  }
  const centralSize = central.reduce((n, r) => n + r.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

const NOT_OURS = 'このファイルは 読みこめませんでした。「おうちレシピ帖」で書き出したファイルを えらんでください。';

/** ZIP の中のファイルを 取り出す(このアプリで作った、圧縮しない ZIP だけ) */
export async function readZip(file: Blob): Promise<Map<string, Blob>> {
  const tailLen = Math.min(file.size, 22 + 0xffff);
  const tail = new DataView(await file.slice(file.size - tailLen).arrayBuffer());
  let endAt = -1;
  for (let i = tailLen - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === 0x06054b50) {
      endAt = i;
      break;
    }
  }
  if (endAt < 0) throw new Error(NOT_OURS);
  const count = tail.getUint16(endAt + 10, true);
  const cdSize = tail.getUint32(endAt + 12, true);
  const cdOffset = tail.getUint32(endAt + 16, true);
  if (cdOffset + cdSize > file.size) throw new Error(NOT_OURS);
  const cd = new DataView(await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const dec = new TextDecoder();
  const out = new Map<string, Blob>();
  let p = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > cd.byteLength || cd.getUint32(p, true) !== 0x02014b50) throw new Error(NOT_OURS);
    const method = cd.getUint16(p + 10, true);
    const size = cd.getUint32(p + 20, true);
    const nameLen = cd.getUint16(p + 28, true);
    const extraLen = cd.getUint16(p + 30, true);
    const commentLen = cd.getUint16(p + 32, true);
    const localAt = cd.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (method !== 0) throw new Error(NOT_OURS);
    const local = new DataView(await file.slice(localAt, localAt + 30).arrayBuffer());
    if (local.byteLength < 30 || local.getUint32(0, true) !== 0x04034b50) throw new Error(NOT_OURS);
    const start = localAt + 30 + local.getUint16(26, true) + local.getUint16(28, true);
    out.set(name, file.slice(start, start + size, typeOf(name)));
  }
  return out;
}

function typeOf(name: string): string {
  if (/\.jpe?g$/i.test(name)) return 'image/jpeg';
  if (/\.png$/i.test(name)) return 'image/png';
  if (/\.webp$/i.test(name)) return 'image/webp';
  if (/\.json$/i.test(name)) return 'application/json';
  return '';
}

function extOf(b: Blob): string {
  if (b.type === 'image/png') return 'png';
  if (b.type === 'image/webp') return 'webp';
  return 'jpg';
}

// ================= バックアップの中身 =================

export interface BackupMeta {
  customIngredients: string[];
  hiddenIngredients: string[];
}

export interface Backup {
  exportedAt: number;
  recipes: Recipe[];
  meta: BackupMeta;
}

/** バックアップのファイル(ZIP)を作る。中は recipes.json と images/ の写真 */
export async function makeBackup(recipes: Recipe[], meta: BackupMeta, now = Date.now()): Promise<Blob> {
  const files: ZipEntry[] = [];
  const put = (path: string, blob: Blob) => {
    files.push({ name: path, data: blob });
    return path;
  };
  const list = recipes.map((r, i) => {
    const n = String(i + 1).padStart(4, '0');
    return {
      id: r.id,
      name: r.name,
      url: r.url,
      ingredients: r.ingredients,
      ingredientsText: r.ingredientsText ?? '',
      steps: r.steps ?? '',
      tags: r.tags,
      memo: r.memo,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      photoFrom: r.photoFrom,
      photoVideoId: r.photoVideoId,
      photo: r.photo ? put(`images/${n}-photo.${extOf(r.photo)}`, r.photo) : undefined,
      thumb: r.thumb && r.thumb !== r.photo ? put(`images/${n}-thumb.${extOf(r.thumb)}`, r.thumb) : undefined,
      records: (r.records ?? []).map((x, j) => ({
        id: x.id,
        w: x.w,
        h: x.h,
        image: put(`images/${n}-record${j + 1}.${extOf(x.image)}`, x.image),
        thumb: put(`images/${n}-record${j + 1}-small.${extOf(x.thumb)}`, x.thumb),
      })),
    };
  });
  const json = JSON.stringify({ app: BACKUP_APP, format: BACKUP_FORMAT, exportedAt: now, meta, recipes: list }, null, 1);
  // recipes.json を いちばん前に置く
  return makeZip([{ name: 'recipes.json', data: new Blob([json], { type: 'application/json' }) }, ...files], new Date(now));
}

const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : []);

/** バックアップのファイルを読む。おかしなファイルなら、わかりやすい文の Error を投げる */
export async function readBackup(file: Blob): Promise<Backup> {
  const files = await readZip(file);
  const jsonFile = files.get('recipes.json');
  if (!jsonFile) throw new Error(NOT_OURS);
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(await jsonFile.text());
  } catch {
    throw new Error(NOT_OURS);
  }
  if (data?.app !== BACKUP_APP || !Array.isArray(data.recipes)) throw new Error(NOT_OURS);
  if (num(data.format, 0) > BACKUP_FORMAT) throw new Error('このファイルは、新しい版のアプリで書き出されています。アプリを開き直して 新しくしてから、もう一度ためしてください。');

  const img = (v: unknown): Blob | undefined => (typeof v === 'string' ? files.get(v) : undefined);
  const now = Date.now();
  const recipes: Recipe[] = [];
  for (const raw of data.recipes as Record<string, unknown>[]) {
    if (!raw || typeof raw !== 'object') continue;
    const id = str(raw.id).trim();
    const name = str(raw.name).trim();
    if (!id || !name) continue;
    const photo = img(raw.photo);
    const records: RecordImage[] = [];
    if (Array.isArray(raw.records)) {
      for (const x of raw.records as Record<string, unknown>[]) {
        const image = img(x?.image);
        if (!image) continue;
        records.push({ id: str(x.id) || `${id}-${records.length + 1}`, image, thumb: img(x.thumb) ?? image, w: num(x.w, 0), h: num(x.h, 0) });
      }
    }
    const from = raw.photoFrom === 'youtube' || raw.photoFrom === 'user' || raw.photoFrom === 'site' ? raw.photoFrom : undefined;
    const createdAt = num(raw.createdAt, now);
    recipes.push({
      id,
      name,
      url: str(raw.url),
      photo,
      thumb: photo ? (img(raw.thumb) ?? photo) : undefined,
      photoFrom: photo ? (from ?? 'user') : undefined,
      photoVideoId: photo && typeof raw.photoVideoId === 'string' ? raw.photoVideoId : undefined,
      ingredients: strs(raw.ingredients),
      ingredientsText: str(raw.ingredientsText),
      steps: str(raw.steps),
      records,
      tags: strs(raw.tags),
      memo: str(raw.memo),
      createdAt,
      updatedAt: num(raw.updatedAt, createdAt),
    });
  }
  const meta = (data.meta ?? {}) as Record<string, unknown>;
  return {
    exportedAt: num(data.exportedAt, 0),
    recipes,
    meta: { customIngredients: strs(meta.customIngredients), hiddenIngredients: strs(meta.hiddenIngredients) },
  };
}

/**
 * 読みこむレシピと、いまのレシピを合わせる。
 * ・このスマホにないレシピ → 追加
 * ・同じレシピがある → 新しく直したほう(updatedAt が大きいほう)を残す
 * ・いまのレシピは 消さない
 */
export function planImport(current: Recipe[], incoming: Recipe[]): { put: Recipe[]; added: number; updated: number; same: number } {
  const have = new Map(current.map((r) => [r.id, r]));
  const put: Recipe[] = [];
  let added = 0;
  let updated = 0;
  let same = 0;
  for (const r of incoming) {
    const cur = have.get(r.id);
    if (!cur) {
      added++;
      put.push(r);
    } else if (r.updatedAt > cur.updatedAt) {
      updated++;
      put.push(r);
    } else same++;
  }
  return { put, added, updated, same };
}

/** 材料ボタンの設定を合わせる(どちらかにあれば残す) */
export function mergeList(a: string[], b: string[]): string[] {
  const out = [...a];
  for (const x of b) if (!out.includes(x)) out.push(x);
  return out;
}

/** 書き出すファイルの名前(例:おうちレシピ帖_バックアップ_2026-12-22.zip) */
export function backupFileName(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `おうちレシピ帖_バックアップ_${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.zip`;
}
