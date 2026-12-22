// くわしい画面:大きな写真、レシピを見るボタン、材料、タグ、メモ
import { useState } from 'react';
import { ConfirmDialog, RecipeImage, useObjectUrl } from '../components';
import { IconBack, IconClose, IconEdit, IconExternal, IconPlay, IconTrash } from '../icons';
import { back, go } from '../router';
import { setSearchState } from '../searchState';
import { useStore } from '../store';
import { formatDate, isWebUrl, siteLabel } from '../text';

export function DetailPage({ id }: { id: string }) {
  const { recipes, removeRecipe, showToast } = useStore();
  const [asking, setAsking] = useState(false);
  const [zoom, setZoom] = useState(false);
  const recipe = recipes?.find((r) => r.id === id);

  if (recipes === null) return <p className="loading">読みこみ中…</p>;
  if (!recipe) {
    return (
      <div className="page">
        <div className="empty">
          <h2>レシピが見つかりません</h2>
          <p>消されたのかもしれません。</p>
          <button type="button" className="btn btn-main btn-big" onClick={() => go('/', { replace: true })}>
            一覧へ
          </button>
        </div>
      </div>
    );
  }

  const site = recipe.url ? siteLabel(recipe.url) : '';
  const canOpen = isWebUrl(recipe.url);

  const remove = async () => {
    setAsking(false);
    try {
      await removeRecipe(recipe.id);
      showToast('削除しました');
      go('/', { replace: true });
    } catch {
      showToast('削除できませんでした。もう一度ためしてください');
    }
  };

  return (
    <div className="page page-with-bar">
      <div className="hero">
        <button
          type="button"
          className="hero-photo-btn"
          onClick={() => recipe.photo && setZoom(true)}
          aria-label={recipe.photo ? '写真を大きく見る' : undefined}
          disabled={!recipe.photo}
        >
          <RecipeImage blob={recipe.photo} name={recipe.name} className="hero-photo" />
        </button>
        <button type="button" className="round-btn hero-back" onClick={() => back('/')} aria-label="もどる">
          <IconBack size={26} />
        </button>
      </div>

      <article className="detail">
        <h1 className="detail-name">{recipe.name}</h1>

        {recipe.url &&
          (canOpen ? (
            <a className="btn btn-main btn-big open-link" href={recipe.url} target="_blank" rel="noopener noreferrer">
              {site === 'YouTube' ? <IconPlay size={24} /> : <IconExternal size={22} />}
              レシピを見る
              <span className="open-site">{site}</span>
            </a>
          ) : (
            <p className="detail-url">{recipe.url}</p>
          ))}

        {recipe.ingredients.length > 0 && (
          <section className="detail-section">
            <h2>主な材料</h2>
            <ul className="tag-list">
              {recipe.ingredients.map((i) => (
                <li key={i} className="pill pill-green">
                  {i}
                </li>
              ))}
            </ul>
          </section>
        )}

        {recipe.tags.length > 0 && (
          <section className="detail-section">
            <h2>タグ</h2>
            <ul className="tag-list">
              {recipe.tags.map((t) => (
                <li key={t}>
                  <button
                    type="button"
                    className="pill pill-btn"
                    onClick={() => {
                      // 同じタグのレシピを さがす画面で見せる
                      setSearchState({ mode: 'text', query: '', tags: [t] });
                      go('/search');
                    }}
                    aria-label={`#${t} のレシピをさがす`}
                  >
                    #{t}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {recipe.memo && (
          <section className="detail-section">
            <h2>メモ</h2>
            <p className="memo">{recipe.memo}</p>
          </section>
        )}

        <p className="detail-date">
          登録 {formatDate(recipe.createdAt)}
          {recipe.updatedAt !== recipe.createdAt && ` ・ 更新 ${formatDate(recipe.updatedAt)}`}
        </p>

        <button type="button" className="btn btn-text-danger" onClick={() => setAsking(true)}>
          <IconTrash size={20} />
          このレシピを削除
        </button>
      </article>

      <div className="action-bar">
        <button type="button" className="btn btn-ghost" onClick={() => back('/')}>
          <IconBack size={22} />
          もどる
        </button>
        <button type="button" className="btn btn-main" onClick={() => go(`/edit/${encodeURIComponent(recipe.id)}`)}>
          <IconEdit size={22} />
          編集する
        </button>
      </div>

      {asking && (
        <ConfirmDialog
          title="このレシピを削除しますか？"
          message={
            <>
              「{recipe.name}」を削除します。
              <br />
              削除すると、元にもどせません。
            </>
          }
          okLabel="削除する"
          danger
          onOk={remove}
          onCancel={() => setAsking(false)}
        />
      )}

      {zoom && recipe.photo && <PhotoViewer blob={recipe.photo} onClose={() => setZoom(false)} />}
    </div>
  );
}

/** 写真を画面いっぱいに見る */
function PhotoViewer({ blob, onClose }: { blob: Blob; onClose: () => void }) {
  const url = useObjectUrl(blob);
  return (
    <div className="viewer" onClick={onClose} role="dialog" aria-modal="true" aria-label="写真">
      {url && <img src={url} alt="" />}
      <button type="button" className="round-btn viewer-close" onClick={onClose} aria-label="とじる">
        <IconClose size={26} />
      </button>
    </div>
  );
}
