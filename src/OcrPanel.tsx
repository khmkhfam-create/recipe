// 記録の画像から 文字を読んで、確かめてから 欄に入れる ところ(登録・編集の画面の中)
import { useEffect, useRef, useState } from 'react';
import { Chip } from './components';
import { OCR_MB, ocrErrorMessage, readTextFromImages, type OcrStatus } from './ocr';
import { defaultPlace, lineCount, ocrPatch, ocrSplit, type OcrPlace } from './ocrText';
import { FIELD_LABEL } from './share';

type Texts = { ingredientsText: string; steps: string; memo: string };

function statusText(s: OcrStatus | null): string {
  if (!s || s.kind === 'prepare') {
    if (!s?.first) return '読む準備をしています…';
    const mb = Math.round(s.ratio * OCR_MB);
    return `読むための道具を 受け取っています…（はじめての1回だけ。${mb} / 約${OCR_MB}MB）`;
  }
  return s.total > 1 ? `文字を読んでいます…（${s.index + 1}/${s.total}枚目）` : '文字を読んでいます…';
}

function progress(s: OcrStatus | null): number {
  if (!s) return 0;
  if (s.kind === 'prepare') return s.first ? s.ratio : 0;
  return (s.index + s.ratio) / s.total;
}

export function OcrPanel({
  images,
  getTexts,
  onApply,
  onClose,
}: {
  images: Blob[];
  /** いま 欄に入っている文 */
  getTexts: () => Texts;
  onApply: (patch: Partial<Texts>, note: string) => void;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<OcrStatus | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [place, setPlace] = useState<OcrPlace>('split');
  const [run, setRun] = useState(0);
  const ctrl = useRef<AbortController | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const c = new AbortController();
    ctrl.current = c;
    setText(null);
    setError(null);
    setStatus(null);
    readTextFromImages(images, (s) => !c.signal.aborted && setStatus(s), c.signal)
      .then((t) => {
        if (c.signal.aborted) return;
        setText(t);
        setPlace(defaultPlace(t));
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(ocrErrorMessage(e));
      });
    return () => c.abort();
  }, [images, run]);

  // 読みはじめたら、ようすが見えるところまで 動かす(画面の下のほうに あるため)
  useEffect(() => {
    const t = window.setTimeout(() => panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 150);
    return () => window.clearTimeout(t);
  }, [images, run]);

  // 読み終わったら、結果が見えるところまで 動かす
  const done = text !== null;
  useEffect(() => {
    if (done) panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [done]);

  if (error) {
    return (
      <div className="ocr-panel" ref={panelRef}>
        <p className="field-error">{error}</p>
        <div className="ocr-buttons">
          <button type="button" className="btn btn-sub" onClick={() => setRun((n) => n + 1)}>
            もう一度 読む
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            とじる
          </button>
        </div>
      </div>
    );
  }

  if (text === null) {
    return (
      <div className="ocr-panel ocr-busy" ref={panelRef} role="status">
        <p className="ocr-status">{statusText(status)}</p>
        <div className="ocr-bar">
          <span style={{ width: `${Math.round(progress(status) * 100)}%` }} />
        </div>
        <p className="field-hint">画像は スマホの外に 送りません。</p>
        <button
          type="button"
          className="text-btn"
          onClick={() => {
            ctrl.current?.abort();
            onClose();
          }}
        >
          やめる
        </button>
      </div>
    );
  }

  if (!text.trim()) {
    return (
      <div className="ocr-panel" ref={panelRef}>
        <p className="ocr-status">文字が 見つかりませんでした。</p>
        <p className="field-hint">写真の上の文字や、手書きの文字は 読めないことがあります。</p>
        <div className="ocr-buttons">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            とじる
          </button>
        </div>
      </div>
    );
  }

  const split = ocrSplit(text);
  const places: OcrPlace[] = split ? ['split', 'ingredientsText', 'steps', 'memo'] : ['ingredientsText', 'steps', 'memo'];
  const now = place === 'split' && !split ? 'memo' : place;
  const current = getTexts();
  const filled = now === 'split' ? !!(current.ingredientsText.trim() || current.steps.trim()) : !!current[now].trim();
  let hint: string;
  if (now === 'split' && split) {
    const parts = [split.ingredientsText && `材料 ${lineCount(split.ingredientsText)}行`, split.steps && `作り方 ${lineCount(split.steps)}行`].filter(Boolean);
    hint = `${parts.join('・')}を 入れます。`;
  } else hint = `「${FIELD_LABEL[now === 'split' ? 'memo' : now]}」の欄に 全部 入れます。`;
  if (filled) hint += 'いまの文は 消さずに、うしろに 書き足します。';

  const apply = () => {
    const r = ocrPatch(text, now, getTexts());
    if (r.where.length === 0) return onClose();
    onApply(r.patch, `読んだ文字を ${r.where.join('と')}に入れました。まちがいがあれば 直してください。`);
  };

  return (
    <div className="ocr-panel" ref={panelRef}>
      <h3 className="ocr-title">読んだ文字</h3>
      <p className="field-hint">まちがいを直してから、入れる場所を えらんでください。いらない行は 消してください。</p>
      <textarea className="input textarea textarea-grow ocr-text" value={text} rows={8} onChange={(e) => setText(e.target.value)} aria-label="読んだ文字" />
      <div className="chips ocr-places">
        {places.map((p) => (
          <Chip key={p} label={p === 'split' ? '材料と作り方に分ける' : FIELD_LABEL[p]} selected={now === p} onClick={() => setPlace(p)} />
        ))}
      </div>
      <p className="field-hint">{hint}</p>
      <div className="ocr-buttons">
        <button type="button" className="btn btn-main" onClick={apply}>
          入れる
        </button>
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          入れない
        </button>
      </div>
    </div>
  );
}
