// 画面の切りかえ。URL の # のうしろで、どの画面かを決める。
// 例: #/ = 一覧、#/r/番号 = くわしい画面、#/new = 登録、#/edit/番号 = 編集、#/share = 共有で受け取った
import { useEffect, useState } from 'react';

export type Route =
  | { name: 'list' }
  | { name: 'detail'; id: string }
  | { name: 'new' }
  | { name: 'edit'; id: string }
  | { name: 'search' }
  | { name: 'settings' }
  | { name: 'share' };

export function parseHash(hash: string): Route {
  const path = hash.replace(/^#/, '') || '/';
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  switch (parts[0]) {
    case 'r':
      return parts[1] ? { name: 'detail', id: parts[1] } : { name: 'list' };
    case 'edit':
      return parts[1] ? { name: 'edit', id: parts[1] } : { name: 'list' };
    case 'new':
      return { name: 'new' };
    case 'search':
      return { name: 'search' };
    case 'settings':
      return { name: 'settings' };
    case 'share':
      return { name: 'share' };
    default:
      return { name: 'list' };
  }
}

const EVENT = 'app-route';

/** アプリの中で 何回 前に進んだか(もどるボタンで使う) */
function depth(): number {
  const d = (history.state as { depth?: number } | null)?.depth;
  return typeof d === 'number' ? d : 0;
}

/** 画面を切りかえる。replace = 今の画面と入れかえる(もどるで 今の画面に来ない) */
export function go(path: string, opts: { replace?: boolean } = {}): void {
  const url = location.pathname + location.search + '#' + path;
  if (opts.replace) history.replaceState({ depth: depth() }, '', url);
  else history.pushState({ depth: depth() + 1 }, '', url);
  window.dispatchEvent(new Event(EVENT));
}

/** もどる。アプリの中で進んできたなら1つ前へ、そうでなければ fallback へ */
export function back(fallback = '/'): void {
  if (depth() > 0) history.back();
  else go(fallback, { replace: true });
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const update = () => setRoute(parseHash(location.hash));
    window.addEventListener('popstate', update);
    window.addEventListener('hashchange', update);
    window.addEventListener(EVENT, update);
    return () => {
      window.removeEventListener('popstate', update);
      window.removeEventListener('hashchange', update);
      window.removeEventListener(EVENT, update);
    };
  }, []);
  return route;
}
