// 登録・編集の画面
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { ConfirmDialog, useObjectUrl } from '../components';
import { IconClose, IconImage, IconPlay } from '../icons';
import { makePhotos, youTubePhotos } from '../image';
import { tagChoices } from '../ingredients';
import { IngredientPicker, TagPicker } from '../pickers';
import { back, go } from '../router';
import { useStore } from '../store';
import { extractUrl, isWebUrl, newId, normalize } from '../text';
import type { PhotoSet, Recipe } from '../types';
import { youTubeId } from '../youtube';

export function EditPage({ id }: { id?: string }) {
  const { recipes } = useStore();
  if (recipes === null) return <p className="loading">読みこみ中…</p>;
  const original = id ? recipes.find((r) => r.id === id) : undefined;
  if (id && !original) {
    return (
      <div className="page">
        <div className="empty">
          <h2>レシピが見つかりません</h2>
          <button type="button" className="btn btn-main btn-big" onClick={() => go('/', { replace: true })}>
            一覧へ
          </button>
        </div>
      </div>
    );
  }
  return <RecipeForm key={id ?? 'new'} original={original} />;
}

function Field({ label, required, hint, children }: { label: string; required?: boolean; hint?: string; children: ReactNode }) {
  return (
    <section className="field">
      <h2 className="field-label">
        {label}
        {required && <span className="required">必須</span>}
      </h2>
      {hint && <p className="field-hint">{hint}</p>}
      {children}
    </section>
  );
}

function firstPhoto(r?: Recipe): PhotoSet | null {
  if (!r?.photo) return null;
  return { photo: r.photo, thumb: r.thumb ?? r.photo, from: r.photoFrom ?? 'user', videoId: r.photoVideoId };
}

function RecipeForm({ original }: { original?: Recipe }) {
  const { recipes, saveRecipe, showToast } = useStore();
  const [name, setName] = useState(original?.name ?? '');
  const [url, setUrl] = useState(original?.url ?? '');
  const [photo, setPhoto] = useState<PhotoSet | null>(() => firstPhoto(original));
  const [ingredients, setIngredients] = useState<string[]>(original?.ingredients ?? []);
  const [tags, setTags] = useState<string[]>(original?.tags ?? []);
  const [memo, setMemo] = useState(original?.memo ?? '');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [videoState, setVideoState] = useState<'loading' | 'failed' | null>(null);
  const [nameError, setNameError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [askLeave, setAskLeave] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  // 文の中に URL がまざっていても、URL だけを使う
  const cleanUrl = extractUrl(url) ?? url.trim();
  const videoId = youTubeId(cleanUrl);
  const choices = useMemo(() => {
    let list = tagChoices(recipes ?? []);
    for (const t of tags) if (!list.includes(t)) list = [...list, t];
    return list;
  }, [recipes, tags]);

  // YouTube の URL で、自分の写真がないときは、動画のサムネイルを取ってくる
  const photoFrom = photo?.from;
  const photoVideo = photo?.videoId;
  useEffect(() => {
    if (photoFrom === 'user') {
      setVideoState(null);
      return;
    }
    if (!videoId) {
      if (photoFrom === 'youtube') setPhoto(null);
      setVideoState(null);
      return;
    }
    if (photoFrom === 'youtube' && photoVideo === videoId) return;
    let alive = true;
    setVideoState('loading');
    const timer = window.setTimeout(async () => {
      try {
        const p = await youTubePhotos(videoId);
        if (!alive) return;
        if (p) {
          setPhoto(p);
          setVideoState(null);
        } else setVideoState('failed');
      } catch {
        if (alive) setVideoState('failed');
      }
    }, 400);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [videoId, photoFrom, photoVideo]);

  const dirty =
    name !== (original?.name ?? '') ||
    url !== (original?.url ?? '') ||
    memo !== (original?.memo ?? '') ||
    ingredients.join('\n') !== (original?.ingredients ?? []).join('\n') ||
    tags.join('\n') !== (original?.tags ?? []).join('\n') ||
    (photo?.photo ?? null) !== (original?.photo ?? null);

  const leave = () => back(original ? `/r/${encodeURIComponent(original.id)}` : '/');
  const cancel = () => (dirty ? setAskLeave(true) : leave());

  const onPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // 同じ写真を もう一度選んでも 動くように
    if (!file) return;
    setPhotoError(null);
    setPhotoBusy(true);
    try {
      const p = await makePhotos(file);
      setPhoto({ ...p, from: 'user' });
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : '写真を読みこめませんでした。');
    } finally {
      setPhotoBusy(false);
    }
  };

  const save = async () => {
    const n = normalize(name);
    if (!n) {
      setNameError(true);
      nameRef.current?.focus();
      nameRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    if (photoBusy || saving) return;
    setSaving(true);
    const now = Date.now();
    const r: Recipe = {
      id: original?.id ?? newId(),
      name: n,
      url: cleanUrl,
      photo: photo?.photo,
      thumb: photo?.thumb,
      photoFrom: photo?.from,
      photoVideoId: photo?.videoId,
      ingredients,
      tags,
      memo: memo.trim(),
      createdAt: original?.createdAt ?? now,
      updatedAt: now,
    };
    try {
      await saveRecipe(r);
      showToast(original ? '保存しました' : '登録しました');
      if (original) back(`/r/${encodeURIComponent(r.id)}`);
      else go(`/r/${encodeURIComponent(r.id)}`, { replace: true });
    } catch {
      setSaving(false);
      showToast('保存できませんでした。もう一度ためしてください');
    }
  };

  return (
    <div className="page page-with-bar">
      <header className="top-bar top-bar-sub">
        <button type="button" className="icon-btn" onClick={cancel} aria-label="やめる">
          <IconClose size={26} />
        </button>
        <h1 className="page-title">{original ? 'レシピを編集' : 'レシピを登録'}</h1>
      </header>

      <div className="form">
        <Field label="料理名" required>
          <input
            ref={nameRef}
            type="text"
            className={`input input-big${nameError ? ' input-error' : ''}`}
            value={name}
            placeholder="例：鶏むね肉のやわらか照り焼き"
            onChange={(e) => {
              setName(e.target.value);
              if (nameError && normalize(e.target.value)) setNameError(false);
            }}
            enterKeyHint="next"
            autoComplete="off"
          />
          {nameError && <p className="field-error">料理名を入れてください</p>}
        </Field>

        <Field label="URL" hint="Webページ・SNS・動画の アドレス">
          <input
            type="url"
            inputMode="url"
            className="input"
            value={url}
            placeholder="https://"
            onChange={(e) => setUrl(e.target.value)}
            onBlur={() => cleanUrl !== url && setUrl(cleanUrl)}
            autoComplete="off"
          />
          {url.trim() !== '' && !isWebUrl(cleanUrl) && <p className="field-hint">「https://」で始まる形で入れると、あとで開けます。</p>}
        </Field>

        <Field label="写真">
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPick} />
          <PhotoBox
            photo={photo}
            busy={photoBusy}
            videoState={videoState}
            onPick={() => fileRef.current?.click()}
            onRemove={() => setPhoto(null)}
          />
          {photoError && <p className="field-error">{photoError}</p>}
        </Field>

        <Field label="主な材料" hint="タップで選びます。もう一度タップすると はずれます">
          <IngredientPicker selected={ingredients} onChange={setIngredients} />
        </Field>

        <Field label="タグ">
          <TagPicker selected={tags} choices={choices} onChange={setTags} />
        </Field>

        <Field label="メモ">
          <textarea
            className="input textarea"
            value={memo}
            rows={4}
            placeholder="例：しょうゆは少なめでOK。子どもに好評"
            onChange={(e) => setMemo(e.target.value)}
          />
        </Field>
      </div>

      <div className="action-bar">
        <button type="button" className="btn btn-ghost" onClick={cancel}>
          やめる
        </button>
        <button type="button" className="btn btn-main" onClick={save} disabled={photoBusy || saving}>
          {saving ? '保存中…' : '保存する'}
        </button>
      </div>

      {askLeave && (
        <ConfirmDialog
          title="入力をやめますか？"
          message="入力した内容は 保存されません。"
          okLabel="やめる"
          cancelLabel="入力を続ける"
          danger
          onOk={() => {
            setAskLeave(false);
            leave();
          }}
          onCancel={() => setAskLeave(false)}
        />
      )}
    </div>
  );
}

function PhotoBox({
  photo,
  busy,
  videoState,
  onPick,
  onRemove,
}: {
  photo: PhotoSet | null;
  busy: boolean;
  videoState: 'loading' | 'failed' | null;
  onPick: () => void;
  onRemove: () => void;
}) {
  const url = useObjectUrl(photo?.photo);
  if (busy) return <div className="photo-pick photo-pick-busy">写真を小さくしています…</div>;
  if (!photo) {
    return (
      <>
        <button type="button" className="photo-pick" onClick={onPick}>
          <IconImage size={40} />
          <span className="photo-pick-main">写真を選ぶ</span>
          <span className="photo-pick-sub">スマホの写真・スクリーンショットから</span>
        </button>
        {videoState === 'loading' && <p className="field-hint">YouTube の画像を読みこみ中…</p>}
        {videoState === 'failed' && (
          <p className="field-hint">YouTube の画像を取れませんでした。電波のあるところで アプリを開くと、自動で入ります。</p>
        )}
      </>
    );
  }
  return (
    <div className="photo-preview">
      <div className="photo-preview-img">
        {url && <img src={url} alt="" />}
        {photo.from === 'youtube' && (
          <span className="photo-from">
            <IconPlay size={18} />
            YouTube の画像
          </span>
        )}
      </div>
      <div className="photo-actions">
        <button type="button" className="btn btn-sub" onClick={onPick}>
          <IconImage size={20} />
          {photo.from === 'youtube' ? '自分の写真にかえる' : '写真をかえる'}
        </button>
        {photo.from === 'user' && (
          <button type="button" className="btn btn-ghost" onClick={onRemove}>
            はずす
          </button>
        )}
      </div>
    </div>
  );
}
