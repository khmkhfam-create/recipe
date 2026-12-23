// くわしい画面:大きな写真、レシピを見るボタン、材料、作り方、記録の画像、タグ、メモ
import { useEffect, useRef, useState } from 'react';
import { ConfirmDialog, RecipeImage, RecordThumb, useBackToClose, useObjectUrl } from '../components';
import { IconBack, IconClose, IconEdit, IconExternal, IconPlay, IconScanText, IconTrash } from '../icons';
import { back, go } from '../router';
import { setSearchState } from '../searchState';
import { useStore } from '../store';
import { buttonGroups } from '../ingredients';
import { fillFromDescription, setOcrRequest } from '../share';
import { loadSiteFill, pickMainIngredients, siteFillNote } from '../siteFill';
import { siteRecipeUrl } from '../siteRecipe';
import { formatDate, isWebUrl, siteLabel } from '../text';
import type { RecordImage } from '../types';
import { youTubeId } from '../youtube';
import { errorMessage, fetchVideoInfo } from '../youtubeApi';

export function DetailPage({ id }: { id: string }) {
  const { recipes, removeRecipe, saveRecipe, showToast, youtubeKey, siteFetcher, customIngredients, hiddenIngredients } = useStore();
  /** 動画の説明を 読みこみ中か、読んだ結果のお知らせ */
  const [video, setVideo] = useState<{ busy: boolean; note: string | null; done?: boolean }>({ busy: false, note: null });
  /** レシピサイトから 読みこみ中か、読んだ結果のお知らせ */
  const [siteFill, setSiteFill] = useState<{ busy: boolean; note: string | null; done?: boolean }>({ busy: false, note: null });
  const [asking, setAsking] = useState(false);
  const [zoom, setZoom] = useState(false);
  /** 大きく見ている 記録の画像の番号(null = 見ていない) */
  const [recordAt, setRecordAt] = useState<number | null>(null);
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

  const videoId = youTubeId(recipe.url);
  const canFillFromVideo = !!videoId && youtubeKey !== '' && !recipe.ingredientsText && !recipe.steps;
  const siteLink = videoId ? null : siteRecipeUrl(recipe.url);
  const canFillFromSite = !!siteLink && !!siteFetcher && !recipe.ingredientsText && !recipe.steps;
  // 記録の画像があって、材料も作り方も まだないときは、画像の文字を読めるようにする
  const records = recipe.records ?? [];
  const canReadRecords = records.length > 0 && !recipe.ingredientsText && !recipe.steps;
  const readRecords = () => {
    setOcrRequest({ recipeId: recipe.id, recordIds: records.map((r) => r.id) });
    go(`/edit/${encodeURIComponent(recipe.id)}`);
  };

  /** 動画の説明から、材料と作り方を入れて 保存する */
  const fillFromVideo = async () => {
    if (!videoId || video.busy) return;
    setVideo({ busy: true, note: null });
    const res = await fetchVideoInfo(videoId, youtubeKey);
    if (!res.ok) {
      setVideo({ busy: false, note: errorMessage(res.error) });
      return;
    }
    const r = fillFromDescription(res.info.description, recipe);
    if (r.kind === 'none') {
      setVideo({ busy: false, note: r.note, done: true });
      return;
    }
    try {
      await saveRecipe({ ...recipe, ...r.patch, updatedAt: Date.now() });
      setVideo({ busy: false, note: r.kind === 'memo' ? r.note : null, done: true });
      if (r.kind === 'filled') showToast(r.note.replace(/。ちがうところは.*$/, ''));
    } catch {
      setVideo({ busy: false, note: '保存できませんでした。もう一度ためしてください。' });
    }
  };

  /** レシピサイトから、材料と作り方(と、写真が なければ 写真)を入れて 保存する */
  const fillFromSite = async () => {
    if (!siteLink || !siteFetcher || siteFill.busy) return;
    setSiteFill({ busy: true, note: null });
    const res = await loadSiteFill(siteFetcher, siteLink.url, siteLink.site, recipe, !recipe.photo);
    if (!res.ok) {
      setSiteFill({ busy: false, note: res.message });
      return;
    }
    const { patch, photo, textNote } = res.fill;
    const parts = [[patch.ingredientsText !== undefined && '材料', patch.steps !== undefined && '作り方'].filter(Boolean).join('と')].filter(Boolean);
    if (photo) parts.push('写真');
    if (!parts.length) {
      setSiteFill({ busy: false, note: textNote, done: true });
      return;
    }
    const buttons = buttonGroups(customIngredients, hiddenIngredients).flatMap((g) => g.items);
    const picked = pickMainIngredients(recipe.ingredients, patch.ingredientsText, buttons);
    try {
      await saveRecipe({
        ...recipe,
        ...patch,
        ...(picked ? { ingredients: picked } : {}),
        ...(photo ? { photo: photo.photo, thumb: photo.thumb, photoFrom: 'site' as const, photoVideoId: undefined } : {}),
        updatedAt: Date.now(),
      });
      setSiteFill({ busy: false, note: null, done: true });
      showToast(siteFillNote(siteLink.site, parts).replace(/。ちがうところは.*$/, ''));
    } catch {
      setSiteFill({ busy: false, note: '保存できませんでした。もう一度ためしてください。' });
    }
  };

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

        {(canFillFromVideo || video.note) && (
          <div className="video-fill">
            {canFillFromVideo && !video.done && (
              <button type="button" className="btn btn-sub btn-big btn-full" onClick={() => void fillFromVideo()} disabled={video.busy}>
                {video.busy ? '動画の説明を 読みこみ中…' : '動画の説明から 材料と作り方を入れる'}
              </button>
            )}
            {video.note && <p className="field-hint">{video.note}</p>}
          </div>
        )}

        {(canFillFromSite || siteFill.note) && (
          <div className="video-fill">
            {canFillFromSite && !siteFill.done && (
              <button type="button" className="btn btn-sub btn-big btn-full site-fill" onClick={() => void fillFromSite()} disabled={siteFill.busy}>
                {siteFill.busy ? `${siteLink?.site}の ページを 読みこみ中…` : `${siteLink?.site}から 材料と作り方を入れる`}
              </button>
            )}
            {siteFill.note && <p className="field-hint">{siteFill.note}</p>}
          </div>
        )}

        {canReadRecords && (
          <div className="video-fill">
            <button type="button" className="btn btn-sub btn-big btn-full" onClick={readRecords}>
              <IconScanText size={22} />
              記録の画像から 文字を読む
            </button>
          </div>
        )}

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

        {recipe.ingredientsText && (
          <section className="detail-section">
            <h2>材料</h2>
            <p className="memo">{recipe.ingredientsText}</p>
          </section>
        )}

        {recipe.steps && (
          <section className="detail-section">
            <h2>作り方</h2>
            <p className="memo">{recipe.steps}</p>
          </section>
        )}

        {recipe.records && recipe.records.length > 0 && (
          <section className="detail-section">
            <h2>記録の画像</h2>
            <ul className="record-grid">
              {recipe.records.map((r, i) => (
                <li key={r.id} className="record-item">
                  <button type="button" className="record-open" onClick={() => setRecordAt(i)} aria-label={`${i + 1}枚目の画像を 大きく見る`}>
                    <RecordThumb record={r} />
                  </button>
                  <span className="record-no">{i + 1}</span>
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
      {recordAt !== null && recipe.records && recipe.records.length > 0 && (
        <RecordViewer records={recipe.records} start={recordAt} onClose={() => setRecordAt(null)} />
      )}
    </div>
  );
}

/** 写真を画面いっぱいに見る */
function PhotoViewer({ blob, onClose }: { blob: Blob; onClose: () => void }) {
  const url = useObjectUrl(blob);
  useBackToClose(onClose);
  return (
    <div className="viewer" onClick={onClose} role="dialog" aria-modal="true" aria-label="写真">
      {url && <img src={url} alt="" />}
      <button type="button" className="round-btn viewer-close" onClick={onClose} aria-label="とじる">
        <IconClose size={26} />
      </button>
    </div>
  );
}

/** 記録の画像を 読む画面。全部の画像を たてに並べて、押した画像から見せる。「大きく」で 2倍にできる */
function RecordViewer({ records, start, onClose }: { records: RecordImage[]; start: number; onClose: () => void }) {
  const [big, setBig] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  useBackToClose(onClose);
  useEffect(() => {
    const el = boxRef.current?.querySelectorAll('.reader-page')[start];
    el?.scrollIntoView({ block: 'start' });
  }, [start]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="reader" role="dialog" aria-modal="true" aria-label="記録の画像">
      <div className={`reader-scroll${big ? ' reader-big' : ''}`} ref={boxRef}>
        {records.map((r, i) => (
          <ReaderPage key={r.id} record={r} no={i + 1} total={records.length} />
        ))}
      </div>
      <div className="reader-bar">
        <button type="button" className="btn reader-btn" onClick={() => setBig(!big)}>
          {big ? 'もとの大きさ' : '大きくする'}
        </button>
        <button type="button" className="round-btn" onClick={onClose} aria-label="とじる">
          <IconClose size={26} />
        </button>
      </div>
    </div>
  );
}

function ReaderPage({ record, no, total }: { record: RecordImage; no: number; total: number }) {
  const url = useObjectUrl(record.image);
  return (
    <figure className="reader-page">
      {total > 1 && (
        <figcaption>
          {no} / {total}
        </figcaption>
      )}
      <div className="reader-img" style={record.w && record.h ? { aspectRatio: `${record.w} / ${record.h}` } : undefined}>
        {url && <img src={url} alt={`${no}枚目の画像`} />}
      </div>
    </figure>
  );
}
