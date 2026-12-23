// アプリ全体で使うデータ(レシピ、材料ボタンの設定、お知らせ)
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as db from './db';
import { youTubePhotos } from './image';
import { newFetcherKey, type Fetcher } from './siteRecipe';
import type { Recipe } from './types';
import { youTubeId } from './youtube';

interface Store {
  /** null = 読みこみ中 */
  recipes: Recipe[] | null;
  loadError: string | null;
  customIngredients: string[];
  hiddenIngredients: string[];
  /** YouTube の公式の窓口の 鍵(API キー)。なければ空。このスマホの中だけに保存する */
  youtubeKey: string;
  setYoutubeKey(key: string): Promise<void>;
  /** レシピサイトの「取りこみ係」(なければ null)。このスマホの中だけに保存する */
  siteFetcher: Fetcher | null;
  /** 取りこみ係の アドレスを 入れる(空なら はずす)。合言葉は はじめに 1回 作って、はずしても のこす */
  setSiteFetcherUrl(url: string): Promise<Fetcher | null>;
  saveRecipe(r: Recipe): Promise<void>;
  /** いくつかのレシピを まとめて保存する(バックアップの読みこみ) */
  saveRecipes(list: Recipe[]): Promise<void>;
  removeRecipe(id: string): Promise<void>;
  setCustomIngredients(list: string[]): Promise<void>;
  setHiddenIngredients(list: string[]): Promise<void>;
  toast: string | null;
  showToast(message: string): void;
}

const Ctx = createContext<Store | null>(null);

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('StoreProvider の中で使ってください');
  return s;
}

/** 新しい順(登録した日が新しいものが上) */
function sortRecipes(list: Recipe[]): Recipe[] {
  return [...list].sort((a, b) => b.createdAt - a.createdAt);
}

/** スマホの空きが少なくなっても、データを消されにくくするよう ブラウザに頼む */
async function askPersist(): Promise<void> {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    // 使えないブラウザでは なにもしない
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [recipes, setRecipes] = useState<Recipe[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [customIngredients, setCustom] = useState<string[]>([]);
  const [hiddenIngredients, setHidden] = useState<string[]>([]);
  const [youtubeKey, setKey] = useState('');
  const [fetcherUrl, setFetcherUrl] = useState('');
  const fetcherKey = useRef('');
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [list, custom, hidden, key, fUrl, fKey] = await Promise.all([
          db.getAllRecipes(),
          db.getMeta<string[]>('customIngredients', []),
          db.getMeta<string[]>('hiddenIngredients', []),
          db.getMeta<string>('youtubeApiKey', ''),
          db.getMeta<string>('siteFetcherUrl', ''),
          db.getMeta<string>('siteFetcherKey', ''),
        ]);
        if (!alive) return;
        setKey(key);
        fetcherKey.current = fKey;
        setFetcherUrl(fKey ? fUrl : '');
        setRecipes(sortRecipes(list));
        setCustom(custom);
        setHidden(hidden);
        void fillMissingVideoPhotos(list, (r) => alive && setRecipes((cur) => cur && sortRecipes(cur.map((x) => (x.id === r.id ? r : x)))));
      } catch (e) {
        if (alive) setLoadError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const saveRecipe = useCallback(async (r: Recipe) => {
    await db.putRecipe(r);
    setRecipes((cur) => sortRecipes([...(cur ?? []).filter((x) => x.id !== r.id), r]));
    void askPersist();
  }, []);

  const saveRecipes = useCallback(async (list: Recipe[]) => {
    if (list.length === 0) return;
    await db.putRecipes(list);
    const ids = new Set(list.map((r) => r.id));
    setRecipes((cur) => sortRecipes([...(cur ?? []).filter((x) => !ids.has(x.id)), ...list]));
    void askPersist();
  }, []);

  const removeRecipe = useCallback(async (id: string) => {
    await db.deleteRecipe(id);
    setRecipes((cur) => (cur ?? []).filter((x) => x.id !== id));
  }, []);

  const setCustomIngredients = useCallback(async (list: string[]) => {
    setCustom(list);
    await db.setMeta('customIngredients', list);
  }, []);

  const setHiddenIngredients = useCallback(async (list: string[]) => {
    setHidden(list);
    await db.setMeta('hiddenIngredients', list);
  }, []);

  const setYoutubeKey = useCallback(async (key: string) => {
    setKey(key);
    await db.setMeta('youtubeApiKey', key);
  }, []);

  const setSiteFetcherUrl = useCallback(async (url: string) => {
    const u = url.trim();
    if (u && !fetcherKey.current) {
      fetcherKey.current = newFetcherKey();
      await db.setMeta('siteFetcherKey', fetcherKey.current);
    }
    await db.setMeta('siteFetcherUrl', u);
    setFetcherUrl(u);
    return u ? { url: u, key: fetcherKey.current } : null;
  }, []);

  const siteFetcher = useMemo<Fetcher | null>(() => (fetcherUrl ? { url: fetcherUrl, key: fetcherKey.current } : null), [fetcherUrl]);

  const value = useMemo<Store>(
    () => ({
      recipes,
      loadError,
      customIngredients,
      hiddenIngredients,
      youtubeKey,
      setYoutubeKey,
      siteFetcher,
      setSiteFetcherUrl,
      saveRecipe,
      saveRecipes,
      removeRecipe,
      setCustomIngredients,
      setHiddenIngredients,
      toast,
      showToast,
    }),
    [recipes, loadError, customIngredients, hiddenIngredients, youtubeKey, setYoutubeKey, siteFetcher, setSiteFetcherUrl, saveRecipe, saveRecipes, removeRecipe, setCustomIngredients, setHiddenIngredients, toast, showToast],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/**
 * YouTube の URL があるのに写真がないレシピ(電波がないときに登録したもの など)に、
 * 電波があるときに サムネイルを入れておく。
 */
async function fillMissingVideoPhotos(list: Recipe[], onUpdate: (r: Recipe) => void): Promise<void> {
  if (!navigator.onLine) return;
  for (const r of list) {
    const id = youTubeId(r.url);
    if (!id || r.photo) continue;
    try {
      const p = await youTubePhotos(id);
      if (!p) continue;
      const latest = await db.getRecipe(r.id);
      if (!latest || latest.photo) continue; // そのあいだに 写真が入っていたら そのまま
      const updated: Recipe = { ...latest, photo: p.photo, thumb: p.thumb, photoFrom: 'youtube', photoVideoId: id };
      await db.putRecipe(updated);
      onUpdate(updated);
    } catch {
      // 取れなくても困らない。次に開いたときに また試す
    }
  }
}
