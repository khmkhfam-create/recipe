// スマホの中の保存場所(IndexedDB)と やりとりする。
import type { Recipe } from './types';

const DB_NAME = 'ouchi-recipe-cho';
const DB_VERSION = 1;
const RECIPES = 'recipes';
const META = 'meta';

let opening: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(RECIPES)) db.createObjectStore(RECIPES, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        opening = null;
        reject(req.error ?? new Error('保存場所を開けませんでした。'));
      };
    });
  }
  return opening;
}

/** 1回の読み書き。終わるまで待つ */
async function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error ?? req.error);
    tx.onabort = () => reject(tx.error ?? new Error('保存できませんでした。'));
  });
}

export function getAllRecipes(): Promise<Recipe[]> {
  return run<Recipe[]>(RECIPES, 'readonly', (s) => s.getAll());
}

export function getRecipe(id: string): Promise<Recipe | undefined> {
  return run<Recipe | undefined>(RECIPES, 'readonly', (s) => s.get(id));
}

export async function putRecipe(r: Recipe): Promise<void> {
  await run(RECIPES, 'readwrite', (s) => s.put(r));
}

/** いくつかのレシピを まとめて保存する(バックアップの読みこみ)。とちゅうで失敗したら どれも保存しない */
export async function putRecipes(list: Recipe[]): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(RECIPES, 'readwrite');
    const store = tx.objectStore(RECIPES);
    for (const r of list) store.put(r);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('保存できませんでした。'));
  });
}

export async function deleteRecipe(id: string): Promise<void> {
  await run(RECIPES, 'readwrite', (s) => s.delete(id));
}

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const v = await run<unknown>(META, 'readonly', (s) => s.get(key));
  return v === undefined ? fallback : (v as T);
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await run(META, 'readwrite', (s) => s.put(value, key));
}

/** テスト用:開いている保存場所を閉じる */
export async function closeDbForTest(): Promise<void> {
  if (opening) (await opening).close();
  opening = null;
}
