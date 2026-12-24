// 設定の画面:材料ボタンの整理、バックアップ、このアプリについて
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { backupFileName, makeBackup, mergeList, planImport, readBackup, type Backup } from '../backup';
import { Chip, ConfirmDialog } from '../components';
import * as db from '../db';
import { IconBack, IconClose } from '../icons';
import { DEFAULT_INGREDIENTS } from '../ingredients';
import { back } from '../router';
import { isFetcherUrl, pingFetcher, SITES, siteErrorMessage, type Fetcher } from '../siteRecipe';
import { useStore } from '../store';
import { formatDate, normalize } from '../text';
import { errorMessage, fetchVideoInfo, isLikelyApiKey, maskKey, TEST_VIDEO_ID } from '../youtubeApi';

function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function SettingsPage() {
  const { recipes, saveRecipes, customIngredients, hiddenIngredients, setCustomIngredients, setHiddenIngredients, showToast, youtubeKey, setYoutubeKey, siteFetcher, setSiteFetcherUrl } =
    useStore();
  const [removing, setRemoving] = useState<string | null>(null);
  const [usage, setUsage] = useState<number | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);

  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => setUsage(e.usage ?? null)).catch(() => {});
    navigator.storage?.persisted?.().then(setPersisted).catch(() => {});
  }, [recipes]);

  // ---------- YouTube の鍵 ----------
  const [keyInput, setKeyInput] = useState('');
  const [keyState, setKeyState] = useState<{ busy?: boolean; ok?: boolean; text?: string }>({});
  const [askKeyRemove, setAskKeyRemove] = useState(false);

  /** 鍵で 動画の説明を もらえるか ためす */
  const testKey = async (key: string) => {
    setKeyState({ busy: true });
    const res = await fetchVideoInfo(TEST_VIDEO_ID, key);
    setKeyState(res.ok ? { ok: true, text: '使えます。YouTube のリンクを登録すると、材料と作り方が 自動で入ります。' } : { ok: false, text: errorMessage(res.error) });
  };

  const saveKey = async () => {
    const key = keyInput.trim();
    if (!isLikelyApiKey(key)) {
      setKeyState({ ok: false, text: '「AIza」で始まる 39文字の鍵を、そのまま貼りつけてください。' });
      return;
    }
    await setYoutubeKey(key);
    setKeyInput('');
    await testKey(key);
  };

  // ---------- レシピサイトの 取りこみ係 ----------
  const [fetcherInput, setFetcherInput] = useState('');
  const [fetcherState, setFetcherState] = useState<{ busy?: boolean; ok?: boolean; text?: string }>({});
  const [askFetcherRemove, setAskFetcherRemove] = useState(false);

  /** 取りこみ係に つながるか ためす(はじめての ときは、係が この アプリの 合言葉を おぼえる) */
  const testFetcher = async (f: Fetcher) => {
    setFetcherState({ busy: true });
    const res = await pingFetcher(f);
    setFetcherState(
      res.ok
        ? { ok: true, text: 'つながりました。取りこめる サイトの リンクを 登録すると、材料と作り方が 自動で入ります。' }
        : { ok: false, text: siteErrorMessage(res.error) },
    );
  };

  const saveFetcher = async () => {
    const u = fetcherInput.trim();
    if (!isFetcherUrl(u)) {
      setFetcherState({ ok: false, text: '「https://script.google.com/macros/s/」で始まって「/exec」で終わる アドレスを、そのまま 貼りつけてください。' });
      return;
    }
    const f = await setSiteFetcherUrl(u);
    setFetcherInput('');
    if (f) await testFetcher(f);
  };

  // ---------- バックアップ ----------
  const [lastBackup, setLastBackup] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ backup: Backup; plan: ReturnType<typeof planImport> } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    db.getMeta<number | null>('lastBackupAt', null).then(setLastBackup).catch(() => {});
  }, []);

  /** 全部のレシピを 1つのファイルにして、ダウンロードする */
  const doExport = async () => {
    if (!recipes || recipes.length === 0 || exporting) return;
    setExporting(true);
    try {
      const blob = await makeBackup(recipes, { customIngredients, hiddenIngredients });
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = backupFileName();
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 60_000);
      const now = Date.now();
      await db.setMeta('lastBackupAt', now);
      setLastBackup(now);
      showToast('書き出しました');
    } catch {
      showToast('書き出せませんでした。もう一度ためしてください');
    } finally {
      setExporting(false);
    }
  };

  /** えらんだファイルを読んで、何品 入るかを たしかめる */
  const onPickBackup = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !recipes) return;
    setImportError(null);
    setImportBusy(true);
    try {
      const backup = await readBackup(file);
      const plan = planImport(recipes, backup.recipes);
      if (plan.put.length === 0) showToast('このファイルのレシピは、もう全部 入っています');
      else setAsking({ backup, plan });
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'このファイルは 読みこめませんでした。');
    } finally {
      setImportBusy(false);
    }
  };

  const doImport = async () => {
    if (!asking) return;
    const { backup, plan } = asking;
    setAsking(null);
    setImportBusy(true);
    try {
      await saveRecipes(plan.put);
      await setCustomIngredients(mergeList(customIngredients, backup.meta.customIngredients));
      // かくす材料は、このスマホで まだ決めていないときだけ ファイルのものを使う
      if (hiddenIngredients.length === 0 && backup.meta.hiddenIngredients.length > 0) await setHiddenIngredients(backup.meta.hiddenIngredients);
      const parts = [plan.added && `${plan.added}品を追加`, plan.updated && `${plan.updated}品を新しく`].filter(Boolean);
      showToast(`${parts.join('、')}しました`);
    } catch {
      showToast('読みこめませんでした。もう一度ためしてください');
    } finally {
      setImportBusy(false);
    }
  };

  const hidden = new Set(hiddenIngredients.map(normalize));
  const toggleHidden = (item: string) => {
    const v = normalize(item);
    void setHiddenIngredients(hidden.has(v) ? hiddenIngredients.filter((x) => normalize(x) !== v) : [...hiddenIngredients, item]);
  };

  return (
    <div className="page page-with-bar">
      <header className="top-bar top-bar-sub">
        <button type="button" className="icon-btn" onClick={() => back('/')} aria-label="もどる">
          <IconBack size={26} />
        </button>
        <h1 className="page-title">設定</h1>
      </header>

      <div className="settings">
        <section className="card-section yt-key">
          <h2>YouTube の説明を取りこむ</h2>
          <p className="section-note">
            YouTube の「鍵」（API キー）を入れると、YouTube のリンクを登録したときに、動画の説明に書いてある 材料と作り方が 自動で入ります。
          </p>
          <p className="section-note">
            鍵は このスマホの中だけに保存します。バックアップのファイルにも 入れません。YouTube に送るのは 動画の番号と 鍵だけです。
          </p>
          {youtubeKey ? (
            <>
              <p className="key-now">
                鍵：<strong>入っています</strong>（{maskKey(youtubeKey)}）
              </p>
              <div className="key-buttons">
                <button type="button" className="btn btn-sub" onClick={() => void testKey(youtubeKey)} disabled={keyState.busy}>
                  {keyState.busy ? 'ためし中…' : 'ためす'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setAskKeyRemove(true)}>
                  鍵を消す
                </button>
              </div>
            </>
          ) : (
            <div className="add-box key-box">
              <input
                type="text"
                value={keyInput}
                placeholder="AIza で始まる 39文字"
                onChange={(e) => setKeyInput(e.target.value)}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                aria-label="YouTube の鍵"
              />
              <button type="button" className="btn btn-main" onClick={() => void saveKey()} disabled={!keyInput.trim() || keyState.busy}>
                保存
              </button>
            </div>
          )}
          {keyState.busy && !youtubeKey && <p className="section-note">ためし中…</p>}
          {keyState.text && <p className={keyState.ok ? 'video-note' : 'field-error'}>{keyState.text}</p>}
        </section>

        <section className="card-section yt-key site-fetcher">
          <h2>レシピサイトから取りこむ</h2>
          <p className="section-note">
            あなたの Google の中に「取りこみ係」（Apps Script）を つくって つなぐと、レシピサイトの リンクを 登録したときに、料理名・材料・作り方・写真が 自動で入ります。
          </p>
          <p className="section-note">取りこめる サイト：{SITES.map((s) => s.name).join('、')}</p>
          <p className="section-note">
            楽天レシピ・Nadia・白ごはん.com・デリッシュキッチン・E・レシピは、サイトの きまり などの ため 取りこみません。クックパッドの プレミアム（有料）の レシピも 取りこめません。
          </p>
          <p className="section-note">
            取りこみ係に 送るのは、レシピの ページの リンクと 合言葉だけです。係の アドレスと 合言葉は このスマホの中だけに保存し、バックアップにも 入れません。
          </p>
          {siteFetcher ? (
            <>
              <p className="key-now">
                取りこみ係：<strong>つないであります</strong>（…{siteFetcher.url.slice(-12, -5)}）
              </p>
              <div className="key-buttons">
                <button type="button" className="btn btn-sub" onClick={() => void testFetcher(siteFetcher)} disabled={fetcherState.busy}>
                  {fetcherState.busy ? 'ためし中…' : 'ためす'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setAskFetcherRemove(true)}>
                  はずす
                </button>
              </div>
            </>
          ) : (
            <div className="add-box key-box">
              <input
                type="url"
                value={fetcherInput}
                placeholder="https://script.google.com/macros/s/…/exec"
                onChange={(e) => setFetcherInput(e.target.value)}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                aria-label="取りこみ係の アドレス"
              />
              <button type="button" className="btn btn-main" onClick={() => void saveFetcher()} disabled={!fetcherInput.trim() || fetcherState.busy}>
                つなぐ
              </button>
            </div>
          )}
          {fetcherState.busy && !siteFetcher && <p className="section-note">ためし中…</p>}
          {fetcherState.text && <p className={fetcherState.ok ? 'video-note' : 'field-error'}>{fetcherState.text}</p>}
        </section>

        <section className="card-section">
          <h2>材料ボタンの整理</h2>
          <p className="section-note">
            タップすると、登録の画面に 出す・出さない が切りかわります。うすい色のボタンは、いま出していないものです。
          </p>
          {DEFAULT_INGREDIENTS.map((g) => (
            <div key={g.group} className="chip-group">
              <h3>{g.group}</h3>
              <div className="chips">
                {g.items.map((i) => (
                  <Chip key={i} label={i} muted={hidden.has(normalize(i))} onClick={() => toggleHidden(i)} />
                ))}
              </div>
            </div>
          ))}
          <div className="chip-group">
            <h3>自分で追加した材料</h3>
            {customIngredients.length === 0 ? (
              <p className="section-note">まだありません。登録の画面の「ほかの材料」から追加できます。</p>
            ) : (
              <ul className="selected-list">
                {customIngredients.map((i) => (
                  <li key={i}>
                    <button type="button" className="pill pill-remove" onClick={() => setRemoving(i)} aria-label={`${i} のボタンを消す`}>
                      {i}
                      <IconClose size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="card-section backup">
          <h2>バックアップ</h2>
          <p className="section-note">
            全部のレシピを、写真や画像もいっしょに 1つのファイルに書き出します。スマホをかえたときや、データが消えてしまったときに、そのファイルを読みこむと もとにもどせます。
          </p>
          <button type="button" className="btn btn-main btn-big btn-full" onClick={doExport} disabled={exporting || !recipes || recipes.length === 0}>
            {exporting ? '書き出し中…' : 'ファイルに書き出す'}
          </button>
          <p className="section-note">
            {lastBackup ? `前回の書き出し：${formatDate(lastBackup)}` : 'まだ 書き出していません。'}
            <br />
            ファイルは「ダウンロード」に入ります。Google ドライブなどにも 入れておくと、スマホをなくしても安心です。
          </p>
          <input ref={fileRef} type="file" accept=".zip,application/zip,application/x-zip-compressed" hidden onChange={onPickBackup} />
          <button type="button" className="btn btn-sub btn-big btn-full" onClick={() => fileRef.current?.click()} disabled={importBusy || !recipes}>
            {importBusy ? '読みこみ中…' : 'ファイルを読みこむ'}
          </button>
          {importError && <p className="field-error">{importError}</p>}
        </section>

        <section className="card-section">
          <h2>このアプリについて</h2>
          <dl className="about">
            <div>
              <dt>登録したレシピ</dt>
              <dd>{recipes?.length ?? 0} 品</dd>
            </div>
            {usage !== null && (
              <div>
                <dt>使っている容量</dt>
                <dd>{formatBytes(usage)}</dd>
              </div>
            )}
            {persisted !== null && (
              <div>
                <dt>データを消されにくくする設定</dt>
                <dd>{persisted ? 'オン' : 'オフ'}</dd>
              </div>
            )}
          </dl>
          {persisted === false && (
            <p className="section-note">「データを消されにくくする設定」は、ホーム画面に追加して使うと オンになりやすくなります。</p>
          )}
          <p className="section-note">
            データは このスマホの中だけに保存しています。Chrome の「データを削除」をすると消えるので、ときどきバックアップしてください。
          </p>
        </section>
      </div>

      <div className="action-bar">
        <button type="button" className="btn btn-ghost btn-wide" onClick={() => back('/')}>
          <IconBack size={22} />
          もどる
        </button>
      </div>

      {asking && (
        <ConfirmDialog
          title="バックアップを読みこみますか？"
          message={
            <>
              {asking.backup.exportedAt > 0 && `${formatDate(asking.backup.exportedAt)} に書き出した `}ファイルです（{asking.backup.recipes.length}品）。
              <br />
              {asking.plan.added > 0 && (
                <>
                  ・このスマホにない {asking.plan.added}品を 追加します。
                  <br />
                </>
              )}
              {asking.plan.updated > 0 && (
                <>
                  ・ファイルのほうが新しい {asking.plan.updated}品を 入れかえます。
                  <br />
                </>
              )}
              いまのレシピは 消えません。
            </>
          }
          okLabel="読みこむ"
          onOk={() => void doImport()}
          onCancel={() => setAsking(null)}
        />
      )}

      {askKeyRemove && (
        <ConfirmDialog
          title="YouTube の鍵を消しますか？"
          message={
            <>
              消すと、YouTube の説明は 取りこまれなくなります。
              <br />
              鍵は Google のページに残っているので、また入れられます。
            </>
          }
          okLabel="消す"
          danger
          onOk={() => {
            setAskKeyRemove(false);
            setKeyState({});
            void setYoutubeKey('');
            showToast('鍵を消しました');
          }}
          onCancel={() => setAskKeyRemove(false)}
        />
      )}

      {askFetcherRemove && (
        <ConfirmDialog
          title="取りこみ係を はずしますか？"
          message={
            <>
              はずすと、レシピサイトから 取りこまれなくなります。
              <br />
              取りこみ係は Google に のこっているので、同じ アドレスで また つなげます。
            </>
          }
          okLabel="はずす"
          danger
          onOk={() => {
            setAskFetcherRemove(false);
            setFetcherState({});
            void setSiteFetcherUrl('');
            showToast('取りこみ係を はずしました');
          }}
          onCancel={() => setAskFetcherRemove(false)}
        />
      )}

      {removing && (
        <ConfirmDialog
          title="この材料のボタンを消しますか？"
          message={
            <>
              「{removing}」のボタンを消します。
              <br />
              登録ずみのレシピの材料は そのまま残ります。
            </>
          }
          okLabel="消す"
          danger
          onOk={() => {
            void setCustomIngredients(customIngredients.filter((x) => x !== removing));
            showToast(`「${removing}」のボタンを消しました`);
            setRemoving(null);
          }}
          onCancel={() => setRemoving(null)}
        />
      )}
    </div>
  );
}
