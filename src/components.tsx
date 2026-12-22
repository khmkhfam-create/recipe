// いろいろな画面で使う部品
import { useEffect, useState, type ReactNode } from 'react';
import { BowlArt, IconBook, IconCheck, IconPlus, IconSearch } from './icons';
import { go } from './router';
import { useStore } from './store';
import type { Recipe, RecordImage } from './types';

/** Blob(保存した写真)を、画面に出せる URL にする。使い終わったら片づける */
export function useObjectUrl(blob?: Blob): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) {
      setUrl(undefined);
      return;
    }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

const WARM = ['#ecd3b8', '#e6c7ad', '#e9d7b0', '#d7dcc2', '#efcdbd', '#e2d0bd'];

function colorFor(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return WARM[h % WARM.length];
}

/** レシピの写真。写真がなければ おわんの絵 */
export function RecipeImage({ blob, name, className = '' }: { blob?: Blob; name: string; className?: string }) {
  const url = useObjectUrl(blob);
  if (blob) {
    return (
      <div className={`photo ${className}`} style={{ background: colorFor(name) }}>
        {url && <img src={url} alt="" draggable={false} />}
      </div>
    );
  }
  return (
    <div className={`photo photo-empty ${className}`} style={{ background: colorFor(name) }}>
      <BowlArt size={56} />
    </div>
  );
}

/** レシピの 横長の行(写真と料理名)。押すと onClick */
export function RecipeRow({ recipe, onClick, children }: { recipe: Recipe; onClick: () => void; children?: ReactNode }) {
  return (
    <button type="button" className="row-card" onClick={onClick}>
      <RecipeImage blob={recipe.thumb ?? recipe.photo} name={recipe.name} className="row-photo" />
      <span className="row-body">
        <span className="row-name">{recipe.name}</span>
        {children}
      </span>
    </button>
  );
}

/** 記録用の画像の 小さい画像 */
export function RecordThumb({ record }: { record: RecordImage }) {
  const url = useObjectUrl(record.thumb);
  return <span className="record-thumb">{url && <img src={url} alt="" draggable={false} />}</span>;
}

/**
 * 画面の上に重ねて出すもの(写真を大きく見る など)を、スマホの「もどる」で とじられるようにする。
 * 出したときに 履歴を1つ足し、「もどる」が押されたら onClose を呼ぶ。
 */
export function useBackToClose(onClose: () => void): void {
  useEffect(() => {
    const d = (history.state as { depth?: number } | null)?.depth ?? 0;
    history.pushState({ depth: d + 1, layer: true }, '', location.href);
    const onPop = () => onClose();
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      // ボタンで とじたときは、足した履歴を もどしておく
      if ((history.state as { layer?: boolean } | null)?.layer) history.back();
    };
    // 出したときに 1回だけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** 小さなボタン(材料・タグ)。選ぶと色がつく */
export function Chip({
  label,
  selected,
  onClick,
  muted,
}: {
  label: string;
  selected?: boolean;
  onClick?: () => void;
  muted?: boolean;
}) {
  return (
    <button
      type="button"
      className={`chip${selected ? ' chip-on' : ''}${muted ? ' chip-muted' : ''}`}
      aria-pressed={selected}
      onClick={onClick}
    >
      {selected && <IconCheck size={16} />}
      {label}
    </button>
  );
}

/** 「本当に消しますか?」などを聞く窓 */
export function ConfirmDialog({
  title,
  message,
  okLabel,
  cancelLabel = 'やめる',
  danger,
  onOk,
  onCancel,
}: {
  title: string;
  message?: ReactNode;
  okLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  onOk: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);
  return (
    <div className="dialog-back" onClick={onCancel}>
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dialog-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="dialog-title">{title}</h2>
        {message && <div className="dialog-message">{message}</div>}
        <div className="dialog-buttons">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button type="button" className={`btn ${danger ? 'btn-danger' : 'btn-main'}`} onClick={onOk}>
            {okLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** 画面の下に すこしだけ出る お知らせ */
export function Toast() {
  const { toast } = useStore();
  if (!toast) return null;
  return (
    <div className="toast" role="status">
      {toast}
    </div>
  );
}

/** 画面の下の ボタンの列 */
export function BottomNav({ active }: { active: 'list' | 'search' | null }) {
  return (
    <nav className="bottom-nav" aria-label="画面の切りかえ">
      <button type="button" className={`nav-item${active === 'list' ? ' nav-on' : ''}`} onClick={() => go('/', { replace: true })}>
        <IconBook size={26} />
        <span>レシピ</span>
      </button>
      <button type="button" className="nav-add" onClick={() => go('/new')} aria-label="レシピを登録">
        <span className="nav-add-circle">
          <IconPlus size={34} />
        </span>
        <span>登録</span>
      </button>
      <button type="button" className={`nav-item${active === 'search' ? ' nav-on' : ''}`} onClick={() => go('/search', { replace: true })}>
        <IconSearch size={26} />
        <span>さがす</span>
      </button>
    </nav>
  );
}
