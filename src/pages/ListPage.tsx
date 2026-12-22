// 一覧の画面:写真の大きなカードを 2列にならべる
import { useEffect } from 'react';
import { RecipeImage } from '../components';
import { IconGear, IconPlay, IconPlus } from '../icons';
import { go } from '../router';
import { useStore } from '../store';
import { siteLabel } from '../text';
import type { Recipe } from '../types';

/** 一覧のどこまで下に動かしていたか(くわしい画面から もどったときに使う) */
let savedScroll = 0;

export function ListPage() {
  const { recipes } = useStore();
  const ready = recipes !== null;

  // もどってきたら、前に見ていた場所に もどす
  useEffect(() => {
    if (!ready) return;
    window.scrollTo(0, savedScroll);
    const onScroll = () => {
      savedScroll = window.scrollY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [ready]);

  return (
    <div className="page page-with-nav">
      <header className="top-bar">
        <div>
          <h1 className="app-title">おうちレシピ帖</h1>
          {recipes && recipes.length > 0 && <p className="app-sub">{recipes.length}品 のお気に入り</p>}
        </div>
        <button type="button" className="icon-btn" onClick={() => go('/settings')} aria-label="設定">
          <IconGear size={26} />
        </button>
      </header>

      {recipes === null ? (
        <p className="loading">読みこみ中…</p>
      ) : recipes.length === 0 ? (
        <div className="empty">
          <div className="empty-art" aria-hidden="true">
            <RecipeImage name="" className="empty-photo" />
          </div>
          <h2>まだレシピがありません</h2>
          <p>
            気になるレシピを見つけたら、
            <br />
            ここに集めていきましょう。
          </p>
          <button type="button" className="btn btn-main btn-big" onClick={() => go('/new')}>
            <IconPlus size={24} />
            最初のレシピを登録
          </button>
        </div>
      ) : (
        <ul className="grid">
          {recipes.map((r) => (
            <li key={r.id}>
              <RecipeCard recipe={r} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RecipeCard({ recipe }: { recipe: Recipe }) {
  const site = recipe.url ? siteLabel(recipe.url) : '';
  return (
    <button type="button" className="card" onClick={() => go(`/r/${encodeURIComponent(recipe.id)}`)}>
      <RecipeImage blob={recipe.thumb ?? recipe.photo} name={recipe.name} className="card-photo" />
      {site === 'YouTube' && (
        <span className="card-badge" aria-label="YouTube">
          <IconPlay size={18} />
        </span>
      )}
      <span className="card-body">
        <span className="card-name">{recipe.name}</span>
        {recipe.tags.length > 0 && <span className="card-tags">{recipe.tags.slice(0, 2).map((t) => `#${t}`).join(' ')}</span>}
      </span>
    </button>
  );
}
