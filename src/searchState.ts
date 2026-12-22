// さがす画面の状態。くわしい画面に行って もどってきても、選んだものが残るようにする。
import { useCallback, useState } from 'react';

export interface SearchState {
  mode: 'text' | 'ingredients';
  query: string;
  tags: string[];
  /** 手元にある材料 */
  have: string[];
  /** 材料を選んでいるところか(false = けっかを見ているところ) */
  picking: boolean;
}

let state: SearchState = { mode: 'text', query: '', tags: [], have: [], picking: true };

/** さがす画面の どこまで下に動かしていたか(くわしい画面から もどったときに使う) */
let scroll = 0;
export const getSearchScroll = () => scroll;
export const saveSearchScroll = (y: number) => {
  scroll = y;
};

/** さがす画面の外から 状態を変える(くわしい画面で タグを押したとき など)。いちばん上から見せる */
export function setSearchState(patch: Partial<SearchState>): void {
  state = { ...state, ...patch };
  scroll = 0;
}

export function useSearchState(): [SearchState, (patch: Partial<SearchState>) => void] {
  const [s, set] = useState(state);
  const update = useCallback((patch: Partial<SearchState>) => {
    state = { ...state, ...patch };
    set(state);
  }, []);
  return [s, update];
}
