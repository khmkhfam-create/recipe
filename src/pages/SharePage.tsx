// 共有で受け取った画面:新しく登録するか、登録ずみのレシピに書き足すかを えらぶ
import { useEffect, useMemo, useRef, useState } from 'react';
import { Chip, RecipeRow, useObjectUrl } from '../components';
import { IconClose, IconLink, IconSearch } from '../icons';
import { makeRecordImage } from '../image';
import { go } from '../router';
import { kanaKey, searchByText } from '../search';
import {
  appendText,
  cleanTitle,
  cleanUrl,
  FIELD_LABEL,
  findByUrl,
  getPendingShare,
  guessField,
  setNewDraft,
  setOcrRequest,
  setPendingShare,
  sharedBody,
  sharePending,
  splitRecipeText,
  type Shared,
} from '../share';
import { useStore } from '../store';
import { extractUrl, siteLabel } from '../text';
import type { Recipe, TextField } from '../types';

/** 見出しの前の 1行が、料理名と同じか(同じなら メモには入れない) */
function isSameName(line: string, name: string): boolean {
  const a = kanaKey(line);
  const b = kanaKey(name);
  return a !== '' && b !== '' && (a.includes(b) || b.includes(a));
}

/** 文を入れる場所。split = 「材料」と「作り方」に分けて入れる */
type Place = 'split' | TextField;

interface Pieces {
  ingredientsText: string;
  steps: string;
  memo: string;
}

function analyze(s: Shared) {
  const url = cleanUrl(s.url.trim() || extractUrl(s.text) || extractUrl(s.title) || '');
  const body = sharedBody(s);
  const split = body ? splitRecipeText(body) : null;
  const place: Place = split ? 'split' : guessField(body);
  return { url, body, split, place, title: cleanTitle(s.title), images: s.images ?? [] };
}

function SharedImage({ blob, n }: { blob: Blob; n: number }) {
  const src = useObjectUrl(blob);
  return <li className="share-image">{src && <img src={src} alt={`受け取った画像 ${n}枚目`} />}</li>;
}

export function SharePage() {
  // 画像つきの共有は、受け取ったものを 取り出し終わるまで 待つ
  const [waiting, setWaiting] = useState(() => sharePending() !== null);
  useEffect(() => {
    const p = sharePending();
    if (!p) return;
    let alive = true;
    void p.finally(() => alive && setWaiting(false));
    return () => {
      alive = false;
    };
  }, []);
  if (waiting) return <p className="loading">受け取っています…</p>;
  return <ShareContent />;
}

function ShareContent() {
  const { recipes, saveRecipe, showToast } = useStore();
  const shared = getPendingShare();
  const info = useMemo(() => (shared ? analyze(shared) : null), [shared]);
  const [place, setPlace] = useState<Place>(info?.place ?? 'memo');
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');
  const [openBody, setOpenBody] = useState(false);
  const [busy, setBusy] = useState(false);
  const pickRef = useRef<HTMLElement>(null);
  const matches = useMemo(() => (recipes && info ? findByUrl(recipes, info.url) : []), [recipes, info]);

  /** 入れる場所ごとの 文 */
  const pieces = (): Pieces => {
    const p: Pieces = { ingredientsText: '', steps: '', memo: '' };
    if (!info?.body) return p;
    if (place === 'split' && info.split) return { ingredientsText: info.split.ingredientsText, steps: info.split.steps, memo: info.split.rest };
    p[place === 'split' ? 'memo' : place] = info.body;
    return p;
  };

  /** 新しいレシピとして登録する画面へ(入れるものを 先に入れておく) */
  const startNew = () => {
    if (!info) return;
    const p = pieces();
    let name = info.title;
    // 見出しの前の文が 1行だけなら、料理名のことが多い。題名がなければ 料理名にし、題名と同じなら メモに入れない
    if (place === 'split' && p.memo && !p.memo.includes('\n') && p.memo.length <= 30) {
      if (!name) {
        name = p.memo;
        p.memo = '';
      } else if (isSameName(p.memo, name)) p.memo = '';
    }
    setNewDraft({ name, autoName: true, url: info.url, ...p, images: info.images });
    setPendingShare(null);
    go('/new', { replace: true });
  };

  // リンクだけの共有で、まだ登録していないリンクなら、えらぶことがないので すぐ登録の画面へ
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!recipes || !info || autoStarted.current) return;
    if (!info.body && info.images.length === 0 && matches.length === 0) {
      autoStarted.current = true;
      startNew();
    }
  });

  useEffect(() => {
    if (picking) pickRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [picking]);

  if (!info) {
    return (
      <div className="page">
        <div className="empty">
          <h2>共有されたものは ありません</h2>
          <p>ほかのアプリの「共有」から、このアプリを えらんでください。</p>
          <button type="button" className="btn btn-main btn-big" onClick={() => go('/', { replace: true })}>
            一覧へ
          </button>
        </div>
      </div>
    );
  }
  if (recipes === null) return <p className="loading">読みこみ中…</p>;

  const append = async (r: Recipe) => {
    if (busy) return;
    setBusy(true);
    const p = pieces();
    if (place === 'split' && isSameName(p.memo, r.name)) p.memo = '';
    try {
      // 画像は 記録の画像にして 足す(あとで 編集の画面で 文字を読む)
      const added = [];
      const originals: Blob[] = [];
      for (const img of info.images) {
        try {
          added.push(await makeRecordImage(img));
          originals.push(img);
        } catch {
          // 読みこめない画像は とばす
        }
      }
      const updated: Recipe = {
        ...r,
        ingredientsText: appendText(r.ingredientsText, p.ingredientsText),
        steps: appendText(r.steps, p.steps),
        memo: appendText(r.memo, p.memo),
        records: [...(r.records ?? []), ...added],
        updatedAt: Date.now(),
      };
      const where = (Object.keys(FIELD_LABEL) as TextField[]).filter((k) => p[k].trim()).map((k) => FIELD_LABEL[k]);
      if (added.length) where.push('記録の画像');
      await saveRecipe(updated);
      showToast(`${where.join('・')}に 書き足しました`);
      setPendingShare(null);
      if (added.length) {
        // 足した画像の 文字を、編集の画面で すぐ読む
        setOcrRequest({ recipeId: r.id, recordIds: added.map((a) => a.id), originals });
        go(`/edit/${encodeURIComponent(r.id)}`, { replace: true });
      } else go(`/r/${encodeURIComponent(r.id)}`, { replace: true });
    } catch {
      setBusy(false);
      showToast('保存できませんでした。もう一度ためしてください');
    }
  };

  /** 書き足すものが あるか(文か 画像) */
  const hasContent = !!info.body || info.images.length > 0;
  const places: Place[] = info.split ? ['split', 'ingredientsText', 'steps', 'memo'] : ['ingredientsText', 'steps', 'memo'];
  const long = info.body.length > 160 || info.body.split('\n').length > 6;
  const list = query.trim() ? searchByText(recipes, query, []) : recipes;

  return (
    <div className="page">
      <header className="top-bar top-bar-sub">
        <button type="button" className="icon-btn" onClick={() => go('/', { replace: true })} aria-label="やめる">
          <IconClose size={26} />
        </button>
        <h1 className="page-title">共有されたもの</h1>
      </header>

      <div className="share">
        <section className="card-section share-got">
          {info.title && <p className="share-title">{info.title}</p>}
          {info.url && (
            <p className="share-url">
              <IconLink size={18} />
              <span className="share-site">{siteLabel(info.url) || 'リンク'}</span>
              <span className="share-url-text">{info.url}</span>
            </p>
          )}
          {info.images.length > 0 && (
            <>
              <p className="share-images-lead">画像 {info.images.length}枚</p>
              <ul className="share-images">
                {info.images.map((b, i) => (
                  <SharedImage key={i} blob={b} n={i + 1} />
                ))}
              </ul>
              <p className="field-hint">登録すると「記録の画像」に入り、画像の文字を読みます。</p>
            </>
          )}
          {info.body && (
            <>
              <div className={`share-body${long && !openBody ? ' share-body-cut' : ''}`}>{info.body}</div>
              {long && (
                <button type="button" className="text-btn" onClick={() => setOpenBody(!openBody)}>
                  {openBody ? 'たたむ' : '全部見る'}
                </button>
              )}
            </>
          )}
        </section>

        {info.body && (
          <section className="share-section">
            <h2>文を入れる場所</h2>
            <div className="chips">
              {places.map((p) => (
                <Chip key={p} label={p === 'split' ? '材料と作り方に分ける' : FIELD_LABEL[p]} selected={place === p} onClick={() => setPlace(p)} />
              ))}
            </div>
            {place === 'split' && <p className="field-hint">「材料」の見出しの下を 材料に、「作り方」の見出しの下を 作り方に入れます。</p>}
          </section>
        )}

        {matches.length > 0 && (
          <section className="share-section">
            <h2>このリンクのレシピが、もうあります</h2>
            <ul className="result-list">
              {matches.map((r) => (
                <li key={r.id}>
                  <RecipeRow recipe={r} onClick={() => (hasContent ? void append(r) : go(`/r/${encodeURIComponent(r.id)}`, { replace: true }))}>
                    <span className="row-action">{hasContent ? 'このレシピに書き足す' : 'このレシピを見る'}</span>
                  </RecipeRow>
                </li>
              ))}
            </ul>
          </section>
        )}

        {!picking && (
          <div className="share-actions">
            <button type="button" className={`btn btn-big btn-full ${matches.length ? 'btn-sub' : 'btn-main'}`} onClick={startNew}>
              {matches.length ? 'べつのレシピとして 新しく登録' : '新しいレシピとして登録'}
            </button>
            {(info.body || info.images.length > 0) && recipes.length > 0 && (
              <button type="button" className="btn btn-sub btn-big btn-full" onClick={() => setPicking(true)}>
                {matches.length ? 'ほかのレシピに書き足す' : '登録ずみのレシピに書き足す'}
              </button>
            )}
          </div>
        )}

        {picking && (
          <section className="share-section" ref={pickRef}>
            <h2>どのレシピに書き足しますか？</h2>
            <div className="search-box">
              <IconSearch size={22} />
              <input
                type="search"
                value={query}
                placeholder="料理名で しぼる"
                onChange={(e) => setQuery(e.target.value)}
                enterKeyHint="search"
                aria-label="料理名で しぼる"
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
            </div>
            {list.length === 0 ? (
              <p className="search-note">見つかりません。</p>
            ) : (
              <ul className="result-list">
                {list.map((r) => (
                  <li key={r.id}>
                    <RecipeRow recipe={r} onClick={() => void append(r)} />
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="btn btn-ghost btn-full" onClick={() => setPicking(false)}>
              えらぶのを やめる
            </button>
          </section>
        )}
      </div>
    </div>
  );
}
