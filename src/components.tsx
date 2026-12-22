// いろいろな画面で使う部品
import { useEffect, useState, type ReactNode } from 'react';
import { BowlArt, IconBook, IconCheck, IconPlus, IconSearch } from './icons';
import { go } from './router';
import { useStore } from './store';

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
