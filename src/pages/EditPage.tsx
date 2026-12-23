// 登録・編集の画面
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { Chip, ConfirmDialog, RecordThumb, useObjectUrl } from '../components';
import { IconClose, IconImage, IconPlay, IconScanText } from '../icons';
import { makePhotos, makeRecordImage, youTubePhotos } from '../image';
import { buttonGroups, tagChoices } from '../ingredients';
import { IngredientPicker, TagPicker } from '../pickers';
import { back, go } from '../router';
import { findIngredients, ingredientKey } from '../search';
import { OcrPanel } from '../OcrPanel';
import { cleanUrl, cleanVideoTitle, fillFromDescription, peekNewDraft, peekOcrRequest, setNewDraft, setOcrRequest } from '../share';
import { loadSiteFill, pickMainIngredients, siteFillNote } from '../siteFill';
import { notSiteReason, siteRecipeUrl } from '../siteRecipe';
import { useStore } from '../store';
import { addUnique, extractUrl, isWebUrl, newId, normalize } from '../text';
import type { PhotoSet, Recipe, RecordImage } from '../types';
import { fetchVideoTitle, youTubeId } from '../youtube';
import { errorMessage, fetchVideoInfo } from '../youtubeApi';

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
  const { recipes, saveRecipe, showToast, customIngredients, hiddenIngredients, youtubeKey, siteFetcher } = useStore();
  // 共有から来たときに 入れておくもの(新しく登録するときだけ)
  const [draft] = useState(() => (original ? null : peekNewDraft()));
  useEffect(() => setNewDraft(null), []);
  // くわしい画面や 共有から「文字を読む」と言われて来たとき(編集のときだけ)
  const [ocrRequest] = useState(() => {
    const r = peekOcrRequest();
    return original && r?.recipeId === original.id ? r : null;
  });
  useEffect(() => setOcrRequest(null), []);
  const [name, setName] = useState(original?.name ?? draft?.name ?? '');
  const [url, setUrl] = useState(original?.url ?? draft?.url ?? '');
  const [photo, setPhoto] = useState<PhotoSet | null>(() => firstPhoto(original));
  const [ingredients, setIngredients] = useState<string[]>(original?.ingredients ?? []);
  const [ingredientsText, setIngredientsText] = useState(original?.ingredientsText ?? draft?.ingredientsText ?? '');
  const [steps, setSteps] = useState(original?.steps ?? draft?.steps ?? '');
  const [records, setRecords] = useState<RecordImage[]>(original?.records ?? []);
  const [tags, setTags] = useState<string[]>(original?.tags ?? []);
  const [memo, setMemo] = useState(original?.memo ?? draft?.memo ?? '');
  const [recordBusy, setRecordBusy] = useState<string | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);
  const recordRef = useRef<HTMLInputElement>(null);
  /** 記録の画像にする前の もとの画像(この画面で 足したものだけ)。文字は こちらのほうが よく読める */
  const originals = useRef(new Map<string, Blob>());
  /** 文字を読む画像(もとの画像が なければ 記録の画像) */
  const imagesToRead = (list: RecordImage[]) => list.map((r) => originals.current.get(r.id) ?? r.image);
  /** 文字を読んでいる 画像(読んでいないときは null) */
  const [ocrImages, setOcrImages] = useState<Blob[] | null>(() => {
    if (!ocrRequest) return null;
    const list = (original?.records ?? []).filter((r) => ocrRequest.recordIds.includes(r.id));
    return list.map((r) => ocrRequest.originals?.[ocrRequest.recordIds.indexOf(r.id)] ?? r.image);
  });
  /** 読んだ文字を入れた あとの お知らせ */
  const [ocrNote, setOcrNote] = useState<string | null>(null);
  /** 自動で入れた料理名(YouTube の題名 など)。この名前のままなら、また自動で入れかえてよい */
  const autoName = useRef<string | null>(draft?.autoName && draft.name ? draft.name : null);
  /** 料理名を 自動で入れたところ(YouTube の題名 / レシピサイト) */
  const [titleFrom, setTitleFrom] = useState<'youtube' | 'site' | null>(null);
  const latestName = useRef(name);
  latestName.current = name;
  const latestPhoto = useRef(photo);
  latestPhoto.current = photo;
  const latestIngredients = useRef(ingredients);
  latestIngredients.current = ingredients;
  const latestText = useRef({ ingredientsText, steps, memo });
  latestText.current = { ingredientsText, steps, memo };
  /** 動画の説明を 読みこんでいるところ */
  const [videoBusy, setVideoBusy] = useState(false);
  /** 動画の説明を読んだ 結果のお知らせ */
  const [videoNote, setVideoNote] = useState<{ kind: 'filled' | 'memo' | 'none' | 'error'; text: string } | null>(null);
  /** レシピサイトから 読みこんでいるところ / 読んだ結果のお知らせ */
  const [siteBusy, setSiteBusy] = useState(false);
  const [siteNote, setSiteNote] = useState<{ kind: 'filled' | 'none' | 'error'; text: string } | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [videoState, setVideoState] = useState<'loading' | 'failed' | null>(null);
  const [nameError, setNameError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [askLeave, setAskLeave] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  // 文の中に URL がまざっていても、URL だけを使う(追跡用の しるし も とる)
  const urlValue = cleanUrl(extractUrl(url) ?? url.trim());
  const videoId = youTubeId(urlValue);
  // 取りこめる レシピサイトの ページか / 取りこまない サイトなら その わけ
  const site = videoId ? null : siteRecipeUrl(urlValue);
  const siteUrl = site?.url;
  const siteName = site?.site ?? '';
  const notSite = videoId || site ? null : notSiteReason(urlValue);
  const choices = useMemo(() => {
    let list = tagChoices(recipes ?? []);
    for (const t of tags) if (!list.includes(t)) list = [...list, t];
    return list;
  }, [recipes, tags]);

  // YouTube の URL で、自分の写真がないときは、動画のサムネイルを取ってくる
  const photoFrom = photo?.from;
  const photoVideo = photo?.videoId;
  useEffect(() => {
    if (photoFrom === 'user' || photoFrom === 'site') {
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

  /** 自動で 材料の文を 入れたとき、主な材料が まだ なければ、見つけたものを えらぶ */
  const autoPick = (text: string | undefined) => {
    const picked = pickMainIngredients(latestIngredients.current, text, buttons);
    if (picked) setIngredients(picked);
  };

  /** 動画の説明を、空の欄に入れる */
  const applyVideoText = (description: string) => {
    const r = fillFromDescription(description, latestText.current);
    autoPick(r.patch.ingredientsText);
    if (r.patch.ingredientsText !== undefined) setIngredientsText(r.patch.ingredientsText);
    if (r.patch.steps !== undefined) setSteps(r.patch.steps);
    if (r.patch.memo !== undefined) setMemo(r.patch.memo);
    setVideoNote({ kind: r.kind, text: r.note });
  };

  /** 「動画の説明から 材料と作り方を入れる」のボタン */
  const fetchVideoText = async () => {
    if (!videoId || !youtubeKey || videoBusy) return;
    setVideoBusy(true);
    setVideoNote(null);
    const res = await fetchVideoInfo(videoId, youtubeKey);
    setVideoBusy(false);
    if (res.ok) applyVideoText(res.info.description);
    else setVideoNote({ kind: 'error', text: errorMessage(res.error) });
  };

  // 新しく登録するとき、YouTube の URL なら、動画の題名を 料理名に入れる(自分で入れた名前は かえない)。
  // 鍵が入っていれば、動画の説明から 材料と作り方も入れる(空の欄にだけ)
  useEffect(() => {
    setVideoNote(null);
    if (original || !videoId) return;
    const canReplace = (n: string) => !n.trim() || n === autoName.current;
    const wantName = canReplace(latestName.current);
    const wantText = youtubeKey !== '' && !latestText.current.ingredientsText.trim() && !latestText.current.steps.trim();
    if (!wantName && !wantText) return;
    let alive = true;
    const timer = window.setTimeout(async () => {
      let t: string | null = null;
      if (youtubeKey) {
        setVideoBusy(true);
        const res = await fetchVideoInfo(videoId, youtubeKey);
        if (!alive) return;
        setVideoBusy(false);
        if (res.ok) {
          t = res.info.title || null;
          if (wantText) applyVideoText(res.info.description);
        } else {
          setVideoNote({ kind: 'error', text: errorMessage(res.error) });
          t = await fetchVideoTitle(videoId); // 題名だけは、鍵のいらない窓口から もらう
        }
      } else t = await fetchVideoTitle(videoId);
      if (!alive || !t || !canReplace(latestName.current)) return;
      const title = cleanVideoTitle(t);
      autoName.current = title;
      setName(title);
      setNameError(false);
      setTitleFrom('youtube');
    }, 400);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      setVideoBusy(false);
    };
    // applyVideoText は 毎回新しく作られるが、中で使うものは latestText なので 入れなくてよい
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId, original, youtubeKey]);

  /**
   * レシピサイトの ページを 取りこみ係に 読んでもらい、空の欄にだけ 入れる。
   * wantName = 料理名も 入れてよいか(自分で入れた名前は かえない)
   */
  const fillFromSitePage = async (wantName: boolean, isAlive: () => boolean = () => true) => {
    if (!siteUrl || !siteFetcher) return;
    setSiteBusy(true);
    setSiteNote(null);
    const res = await loadSiteFill(siteFetcher, siteUrl, siteName, latestText.current, !latestPhoto.current);
    if (!isAlive()) return;
    setSiteBusy(false);
    if (!res.ok) {
      setSiteNote({ kind: 'error', text: res.message });
      return;
    }
    const { fill } = res;
    const parts: string[] = [];
    const canReplace = (n: string) => !n.trim() || n === autoName.current;
    if (wantName && fill.name && canReplace(latestName.current)) {
      autoName.current = fill.name;
      setName(fill.name);
      setNameError(false);
      setTitleFrom('site');
      parts.push('料理名');
    }
    const p = fill.patch;
    autoPick(p.ingredientsText);
    if (p.ingredientsText !== undefined) setIngredientsText(p.ingredientsText);
    if (p.steps !== undefined) setSteps(p.steps);
    const what = [p.ingredientsText !== undefined && '材料', p.steps !== undefined && '作り方'].filter(Boolean).join('と');
    if (what) parts.push(what);
    if (fill.photo && !latestPhoto.current) {
      setPhoto(fill.photo);
      parts.push('写真');
    }
    setSiteNote(parts.length ? { kind: 'filled', text: siteFillNote(siteName, parts) } : { kind: 'none', text: fill.textNote });
  };

  // 新しく登録するとき、取りこめる レシピサイトの リンクなら、料理名・材料・作り方・写真を 自動で入れる(空の欄にだけ)
  useEffect(() => {
    setSiteNote(null);
    if (original || !siteUrl || !siteFetcher) return;
    const wantName = !latestName.current.trim() || latestName.current === autoName.current;
    const wantText = !latestText.current.ingredientsText.trim() && !latestText.current.steps.trim();
    if (!wantName && !wantText && latestPhoto.current) return;
    let alive = true;
    const timer = window.setTimeout(() => void fillFromSitePage(wantName, () => alive), 400);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      setSiteBusy(false);
    };
    // fillFromSitePage は 毎回新しく作られるが、中で使うものは latest… なので 入れなくてよい
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteUrl, original, siteFetcher]);

  // 「材料」の欄から、材料ボタンにあるものを見つける(まだ選んでいないものだけ)
  const buttons = useMemo(() => buttonGroups(customIngredients, hiddenIngredients).flatMap((g) => g.items), [customIngredients, hiddenIngredients]);
  const suggestions = useMemo(() => {
    const have = new Set(ingredients.map(ingredientKey));
    return findIngredients(ingredientsText, buttons).filter((b) => !have.has(ingredientKey(b)));
  }, [ingredientsText, buttons, ingredients]);

  const dirty =
    name !== (original?.name ?? '') ||
    url !== (original?.url ?? '') ||
    memo !== (original?.memo ?? '') ||
    ingredientsText !== (original?.ingredientsText ?? '') ||
    steps !== (original?.steps ?? '') ||
    records.map((r) => r.id).join('\n') !== (original?.records ?? []).map((r) => r.id).join('\n') ||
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

  // 共有で受け取った画像は、記録の画像にしてから すぐ 文字を読む
  const draftImagesStarted = useRef(false);
  useEffect(() => {
    const images = draft?.images;
    if (!images?.length || draftImagesStarted.current) return;
    draftImagesStarted.current = true;
    void (async () => {
      const added: RecordImage[] = [];
      let failed = 0;
      for (let i = 0; i < images.length; i++) {
        setRecordBusy(images.length > 1 ? `画像を準備しています…（${i + 1}/${images.length}）` : '画像を準備しています…');
        try {
          const r = await makeRecordImage(images[i]);
          originals.current.set(r.id, images[i]);
          added.push(r);
        } catch {
          failed++;
        }
      }
      setRecords((cur) => [...cur, ...added]);
      setRecordBusy(null);
      if (failed) setRecordError(`${failed}枚の画像を 読みこめませんでした。`);
      if (added.length) setOcrImages(imagesToRead(added));
    })();
  }, [draft]);

  const onPickRecords = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    if (files.length === 0) return;
    setRecordError(null);
    let failed = 0;
    for (let i = 0; i < files.length; i++) {
      setRecordBusy(files.length > 1 ? `画像を準備しています…（${i + 1}/${files.length}）` : '画像を準備しています…');
      try {
        const r = await makeRecordImage(files[i]);
        originals.current.set(r.id, files[i]);
        setRecords((cur) => [...cur, r]);
      } catch {
        failed++;
      }
    }
    setRecordBusy(null);
    if (failed) setRecordError(`${failed}枚の画像を 読みこめませんでした。スクリーンショットにしてから えらんでみてください。`);
  };

  const save = async () => {
    const n = normalize(name);
    if (!n) {
      setNameError(true);
      nameRef.current?.focus();
      nameRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    if (photoBusy || recordBusy || saving) return;
    setSaving(true);
    const now = Date.now();
    const r: Recipe = {
      id: original?.id ?? newId(),
      name: n,
      url: urlValue,
      photo: photo?.photo,
      thumb: photo?.thumb,
      photoFrom: photo?.from,
      photoVideoId: photo?.videoId,
      ingredients,
      ingredientsText: ingredientsText.trim(),
      steps: steps.trim(),
      records,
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
          {titleFrom && name === autoName.current && (
            <p className="field-hint">{titleFrom === 'youtube' ? 'YouTube の動画の題名' : 'サイトの 料理名'}を入れました。かえてもOKです。</p>
          )}
        </Field>

        <Field label="URL" hint="Webページ・SNS・動画の アドレス">
          <input
            type="url"
            inputMode="url"
            className="input"
            value={url}
            placeholder="https://"
            onChange={(e) => setUrl(e.target.value)}
            onBlur={() => urlValue !== url && setUrl(urlValue)}
            autoComplete="off"
          />
          {url.trim() !== '' && !isWebUrl(urlValue) && <p className="field-hint">「https://」で始まる形で入れると、あとで開けます。</p>}
          {videoId &&
            (youtubeKey ? (
              <>
                {videoBusy && <p className="field-hint">動画の説明を 読みこみ中…</p>}
                {videoNote && <p className={videoNote.kind === 'filled' ? 'video-note' : 'field-hint'}>{videoNote.text}</p>}
                {!videoBusy && (!videoNote || videoNote.kind === 'error') && (!ingredientsText.trim() || !steps.trim()) && (
                  <button type="button" className="btn btn-sub btn-full video-fetch" onClick={() => void fetchVideoText()}>
                    動画の説明から 材料と作り方を入れる
                  </button>
                )}
              </>
            ) : (
              <p className="field-hint">設定で YouTube の「鍵」を入れると、動画の説明から 材料と作り方も 自動で入ります。</p>
            ))}
          {site &&
            (siteFetcher ? (
              <>
                {siteBusy && <p className="field-hint">{siteName}の ページを 読みこみ中…</p>}
                {siteNote && <p className={siteNote.kind === 'filled' ? 'video-note site-note' : siteNote.kind === 'error' ? 'field-error' : 'field-hint'}>{siteNote.text}</p>}
                {!siteBusy && (!siteNote || siteNote.kind === 'error') && (!ingredientsText.trim() || !steps.trim()) && (
                  <button type="button" className="btn btn-sub btn-full video-fetch site-fetch" onClick={() => void fillFromSitePage(!original)}>
                    {siteName}から 材料と作り方を入れる
                  </button>
                )}
              </>
            ) : (
              <p className="field-hint">設定で「取りこみ係」を つなぐと、{siteName}の 材料と作り方も 自動で入ります。</p>
            ))}
          {notSite && <p className="field-hint">{notSite}</p>}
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

        <Field label="材料（分量つき）">
          <textarea
            className="input textarea textarea-grow"
            value={ingredientsText}
            rows={5}
            placeholder={'例：\n鶏むね肉　1枚\nしょうゆ　大さじ2\nみりん　大さじ2'}
            onChange={(e) => setIngredientsText(e.target.value)}
          />
        </Field>

        <Field label="主な材料" hint="さがすときに使います。タップで選び、もう一度タップすると はずれます">
          {suggestions.length > 0 && (
            <div className="suggest">
              <p className="suggest-lead">「材料」の欄から 見つけました。タップすると入ります</p>
              <div className="chips">
                {suggestions.map((sg) => (
                  <Chip key={sg} label={`＋ ${sg}`} onClick={() => setIngredients(addUnique(ingredients, sg))} />
                ))}
              </div>
              {suggestions.length > 1 && (
                <button
                  type="button"
                  className="btn btn-sub btn-full"
                  onClick={() => setIngredients(suggestions.reduce((list, sg) => addUnique(list, sg), ingredients))}
                >
                  見つけた材料を 全部入れる
                </button>
              )}
            </div>
          )}
          <IngredientPicker selected={ingredients} onChange={setIngredients} />
        </Field>

        <Field label="作り方">
          <textarea
            className="input textarea textarea-grow"
            value={steps}
            rows={6}
            placeholder={'例：\n1. 鶏肉を ひと口大に切る\n2. フライパンで 皮から焼く'}
            onChange={(e) => setSteps(e.target.value)}
          />
        </Field>

        <Field label="記録の画像" hint="レシピのスクリーンショットなど。文字が読める大きさで残します（何枚でも）">
          <input ref={recordRef} type="file" accept="image/*" multiple hidden onChange={onPickRecords} />
          {records.length > 0 && (
            <ul className="record-grid">
              {records.map((r, i) => (
                <li key={r.id} className="record-item">
                  <RecordThumb record={r} />
                  <span className="record-no">{i + 1}</span>
                  <button
                    type="button"
                    className="record-remove"
                    onClick={() => setRecords(records.filter((x) => x.id !== r.id))}
                    aria-label={`${i + 1}枚目の画像を はずす`}
                  >
                    <IconClose size={18} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {recordBusy ? (
            <div className="photo-pick photo-pick-busy record-busy">{recordBusy}</div>
          ) : (
            <button type="button" className="btn btn-sub btn-full" onClick={() => recordRef.current?.click()}>
              <IconImage size={20} />
              画像を追加
            </button>
          )}
          {recordError && <p className="field-error">{recordError}</p>}
          {records.length > 0 && !recordBusy && !ocrImages && (
            <button
              type="button"
              className="btn btn-sub btn-full ocr-start"
              onClick={() => {
                setOcrNote(null);
                setOcrImages(imagesToRead(records));
              }}
            >
              <IconScanText size={20} />
              画像から文字を読む
            </button>
          )}
          {ocrImages && (
            <OcrPanel
              images={ocrImages}
              getTexts={() => latestText.current}
              getName={() => latestName.current}
              onApply={(patch, note, newName) => {
                if (newName && !latestName.current.trim()) {
                  setName(newName);
                  setNameError(false);
                }
                autoPick(patch.ingredientsText);
                if (patch.ingredientsText !== undefined) setIngredientsText(patch.ingredientsText);
                if (patch.steps !== undefined) setSteps(patch.steps);
                if (patch.memo !== undefined) setMemo(patch.memo);
                setOcrImages(null);
                setOcrNote(note);
              }}
              onClose={() => setOcrImages(null)}
            />
          )}
          {ocrNote && <p className="video-note ocr-note">{ocrNote}</p>}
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
        <button type="button" className="btn btn-main" onClick={save} disabled={photoBusy || recordBusy !== null || saving}>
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
        {photo.from === 'site' && <span className="photo-from">サイトの画像</span>}
      </div>
      <div className="photo-actions">
        <button type="button" className="btn btn-sub" onClick={onPick}>
          <IconImage size={20} />
          {photo.from === 'user' ? '写真をかえる' : '自分の写真にかえる'}
        </button>
        {photo.from !== 'youtube' && (
          <button type="button" className="btn btn-ghost" onClick={onRemove}>
            はずす
          </button>
        )}
      </div>
    </div>
  );
}
