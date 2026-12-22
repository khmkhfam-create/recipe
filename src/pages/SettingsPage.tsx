// 設定の画面:材料ボタンの整理、バックアップ(段階3)、このアプリについて
import { useEffect, useState } from 'react';
import { Chip, ConfirmDialog } from '../components';
import { IconBack, IconClose } from '../icons';
import { DEFAULT_INGREDIENTS } from '../ingredients';
import { back } from '../router';
import { useStore } from '../store';
import { normalize } from '../text';

function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function SettingsPage() {
  const { recipes, customIngredients, hiddenIngredients, setCustomIngredients, setHiddenIngredients, showToast } = useStore();
  const [removing, setRemoving] = useState<string | null>(null);
  const [usage, setUsage] = useState<number | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);

  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => setUsage(e.usage ?? null)).catch(() => {});
    navigator.storage?.persisted?.().then(setPersisted).catch(() => {});
  }, [recipes]);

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

        <section className="card-section">
          <h2>バックアップ</h2>
          <p className="section-note">全部のデータ（写真も）をファイルに書き出す機能と、読みこむ機能は、このあと作ります。</p>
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
