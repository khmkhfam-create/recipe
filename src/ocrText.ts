// 画像から読んだ文字を、レシピの形に ととのえる。
// 画面やブラウザの道具は使わない(テストしやすいように、読むところ ocr.ts と 分けてある)。
import { appendText, FIELD_LABEL, guessField, recipeFromDescription } from './share';
import type { TextField } from './types';

/** 読んだ 1行(場所は 画像の中の 点の位置) */
export interface OcrLine {
  text: string;
  /** どのくらい自信があるか(0〜100) */
  conf: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** 左右2列に ならんだところの行なら、その列の 左はしと 右はし */
  left?: number;
  right?: number;
  /** 左と右に 大きく はなれた 表の行(つぎの行と つながない) */
  sparse?: boolean;
  /** 1文字の 横はば(料理名を えらぶときに使う。英数字は 半分くらいで 数える) */
  pitch?: number;
}

/** 自信が これより低い行は、絵やアイコンを 文字とまちがえたものとして すてる */
export const MIN_CONF = 25;

export interface Piece {
  top: number;
  height: number;
}

/**
 * 長い画像を、画面1枚分くらいずつに切る(となりと 少し重ねる)。
 * 長い画像を そのまま読むと、表のところが めちゃくちゃになることがあるため。
 */
export function slicePlan(width: number, height: number): { pieces: Piece[]; overlap: number } {
  const size = Math.round(width * 2.2);
  const overlap = Math.round(width * 0.2);
  if (height <= size * 1.2) return { pieces: [{ top: 0, height }], overlap: 0 };
  const pieces: Piece[] = [];
  for (let top = 0; ; top += size - overlap) {
    if (top + size >= height) {
      pieces.push({ top, height: height - top });
      break;
    }
    pieces.push({ top, height: size });
  }
  return { pieces, overlap };
}

/**
 * 重なったところの行が 2回入らないように、その行を この切れはしで使うかを決める。
 * 重なりの まんなかより上は 前の切れはし、下は 次の切れはしで使う(切れた行は 使わない)。
 */
export function keepLine(line: { y0: number; y1: number }, index: number, count: number, piece: Piece, overlap: number): boolean {
  const mid = (line.y0 + line.y1) / 2;
  if (index > 0 && mid < overlap / 2) return false;
  if (index < count - 1 && mid >= piece.height - overlap / 2) return false;
  return true;
}

/** 読んだ 1行を きれいにする */
export function tidyOcrLine(raw: string): string {
  return (
    raw
      .trim()
      // 全角の数字は ふつうの数字にする(「３.」→「3.」)
      .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      // 日本語の文字の まわりに入る すき間をとる(「鶏 む ね 肉 1 枚」→「鶏むね肉1枚」)
      .replace(/(?<=[^\x00-\x7F])[ \t\u3000]+|[ \t\u3000]+(?=[^\x00-\x7F])/g, '')
      // 行の頭の「@」は、たいてい「●」の読みまちがい
      .replace(/^[@＠$]+(?=[^\x00-\x7F])/, '●')
      // 行の頭の チェックのしるし(✓)は かざりなので とる
      .replace(/^[√✓✔☑]\s*/, '')
  );
}

/** 1つの行の中で、べつべつに読んだ文字を つなぐ しるし(さいごに 空白になる。tidyOcrLine で 消えないように ふつうの空白とは べつ) */
export const JOIN = '\u2002';

/** 文の終わりの しるしで終わっているか */
const SENTENCE_END = /[。．.!！?？」』)）】>＞♪]$|\p{Extended_Pictographic}$/u;
/** 分量で終わっているか(材料の行。うしろに 次の行を つながない) */
const QTY_END =
  /([0-9０-９½¼]\s*(g|ｇ|kg|ml|ｍｌ|cc|ｃｃ|個|本|枚|片|かけ|切れ|袋|パック|缶|合|カップ|束|株|玉|尾|房|丁|杯|杯分|人分|人前)|(大さじ|小さじ|カップ)\s*[0-9０-９/½]*(と[0-9０-９/½]+)?|少々|適量|適宜|ひとつまみ|お好みで)[)）]?$/i;
/** 新しい行の始まりの しるし(番号、●、【 など) */
const NEW_LINE_START = /^([0-9０-９]+\s*[.．、)）:：]|[①-⑳❶-❿➀-➉●○◎・■□◆◇★☆▼▽※【\[#＃<＜(（\-]|step|ステップ|手順)/i;

/** 見出しの行(「作り方」「材料（2人分）」など) */
const HEADING = /^[【\[■●◆◇〈<＜（(★☆▼▽◎○・]?\s*(材料|ざいりょう|作り方|つくり方|作りかた|手順|ポイント|コツ)/;

/**
 * 文字が つまった行か(表の行のように、左と右に はなれて 書いてある 行ではないか)。
 * 日本語の文字は だいたい 行の高さと同じ はば、英数字は その半分くらい として はかる。
 */
function dense(l: OcrLine, lineH: number): boolean {
  let units = 0;
  for (const ch of l.text) units += /[\x00-\x7F]/.test(ch) ? 0.55 : 1;
  return units * lineH >= (l.x1 - l.x0) * 0.6;
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

/**
 * 読んだ行を つないで 文にする。
 * ・自信の低い行(アイコンなど)は すてる
 * ・行と行のあいだが 広いところには、空の行を入れる
 * ・右はしまで とどいて 折り返した文は、1行に もどす
 */
export function linesToText(lines: OcrLine[], width: number): string {
  const ls = lines.map((l) => ({ ...l, text: tidyOcrLine(l.text) })).filter((l) => l.conf >= MIN_CONF && l.text !== '');
  if (ls.length === 0) return '';
  const lineH = median(ls.map((l) => l.y1 - l.y0));
  // ふつうの 行と行のあいだ。これより ずっと広いところに 空の行を入れる(表のように もともと広いときは 入れない)
  const gaps = ls.slice(1).map((l, i) => l.y0 - ls[i].y1).filter((g) => g >= 0);
  const blankGap = Math.max(median(gaps) * 2.2, lineH * 0.9);
  // 文の 右はし。ここから 2文字分くらいまでに 終わる行は、折り返したもの かもしれない
  // (左右2列の ところは、その列の 右はし)
  const right = Math.max(...ls.map((l) => l.x1));
  const wrapEdge = (l: OcrLine) => {
    const r = l.right ?? right;
    return r - Math.max((l.right === undefined ? width : r - (l.left ?? 0)) * 0.05, lineH * 2.2);
  };
  const out: string[] = [];
  for (let i = 0; i < ls.length; i++) {
    const cur = ls[i];
    const prev = ls[i - 1];
    if (!prev) {
      out.push(cur.text);
      continue;
    }
    const gap = cur.y0 - prev.y1;
    const wide = gap > blankGap;
    const wrapped =
      !wide &&
      gap >= -lineH * 0.3 &&
      prev.x1 >= wrapEdge(prev) &&
      Math.abs(cur.x0 - prev.x0) <= width * 0.04 &&
      !SENTENCE_END.test(prev.text) &&
      !QTY_END.test(prev.text) &&
      !NEW_LINE_START.test(cur.text) &&
      !HEADING.test(cur.text) &&
      !prev.sparse &&
      dense(prev, lineH);
    if (wrapped) {
      const last = out[out.length - 1];
      const space = /[A-Za-z0-9]$/.test(last) && /^[A-Za-z0-9]/.test(cur.text) ? ' ' : '';
      out[out.length - 1] = last + space + cur.text;
      continue;
    }
    if (wide) out.push('');
    out.push(cur.text);
  }
  return out.join('\n').replace(/\u2002+/g, ' ');
}

// ---------- 読む道具が見つけた 文字の四角を、行にする ----------

/** 読む道具が 見つけた 文字の四角 1つ(場所は 画像の中の 点の位置) */
export interface OcrBox {
  text: string;
  /** どのくらい自信があるか(0〜100) */
  conf: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** 文字の高さの めやす(四角は 少し広げてあるので、広げる前の 高さ) */
  th?: number;
}

/** 自信が これより低い四角は、絵やアイコンを 文字とまちがえたもの */
export const BOX_MIN_CONF = 50;

/** SNS の画面の ボタンなど(レシピではない 文字) */
const UI_WORD =
  /^(フォロ[ーｰ\-−一~〜]?(する|中)?|フォローバック|.{0,10}さらに表示|メッセージ(を送信)?|コメントする[.…]*|コメントを追加[.…]*|コメント[0-9,]+件(をすべて見る|を見る)?|いいね[！!]?[0-9,.]+万?件|[0-9,.]+万?件のいいね|返信する|翻訳を見る|もっと見る|[.…]*続きを読む|上にスワイプしてさらに表示|オリジナル音源)$/;
/** 文字の 数(英数字や 記号は 半分くらいの はばなので 0.55 で 数える) */
const charUnits = (t: string) => [...t].reduce((a, c) => a + (/[\x00-\x7f]/.test(c) ? 0.55 : 1), 0);

/** 行の 1文字の 横はば。四角は 上下左右に 同じだけ 広げてあるので、その分を 引く */
function pitchOf(boxes: OcrBox[]): { pitch?: number } {
  let w = 0;
  let n = 0;
  for (const b of boxes) {
    const pad = b.th === undefined ? 0 : b.y1 - b.y0 - b.th;
    w += Math.max(0, b.x1 - b.x0 - pad);
    n += charUnits(b.text);
  }
  return n >= 2 ? { pitch: w / n } : {};
}

/** 日本語の文字(かな・カタカナ・漢字) */
const JP = /[\u3040-\u30ff\u3400-\u9fff]/;

/**
 * SNS の画面の 文字で、レシピではない行か。
 * ・アカウントの名前(英数字と _ . だけ)
 * ・音楽の名前(「·」で つないだ 英数字)
 * ・数や しるし だけの 短い行(「8」「-60」など。絵文字や アイコンの 読みまちがい)
 */
function junkLine(text: string): boolean {
  const t = text.replace(/\u2002/g, ' ').trim();
  if (JP.test(t)) return false;
  if (/^@?[A-Za-z0-9_.]{3,30}$/.test(t) && /[_.]/.test(t)) return true;
  if (/[A-Za-z0-9]\s?·\s?[A-Za-z]/.test(t)) return true;
  return !/[A-Za-z]/.test(t) && t.replace(/\s/g, '').length <= 4;
}

/** 行の頭の しるしだけ(つぎの文字と 空白を入れずに つなぐ) */
const BULLET = /^[★☆●○◎◆◇■□▲△▼▽・※♪]$/;
/** 手順の番号だけの四角(丸の中の「3」など) */
const BADGE = /^([0-9０-９]{1,2}|[①-⑳❶-❿➀-➉])$/;
/** 数だけの四角(いいねの数、写真の 何枚目 など) */
const COUNT = /^([0-9][0-9,.]*(万|[kKmM])?|[0-9]{1,2}\/[0-9]{1,2})$/;
/** 分量らしい文字(材料の表の 右がわ) */
const QTY_LIKE = /^[:：]?\s*([0-9０-９½¼]|大さじ|小さじ|カップ|少々|適量|適宜|ひとつまみ|お好み|約)/;

interface Row {
  boxes: OcrBox[];
  y0: number;
  y1: number;
}

interface Seg {
  boxes: OcrBox[];
  /** 行の頭につける 手順の番号(「3.」など) */
  badge?: string;
  left?: number;
  right?: number;
}

const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
const rowText = (boxes: OcrBox[]): string => boxes.map((b) => b.text).join('');

/** 同じ高さに ならんだ四角を 1つの行にまとめる */
function groupRows(boxes: OcrBox[]): Row[] {
  const sorted = [...boxes].sort((a, b) => a.y0 + a.y1 - (b.y0 + b.y1));
  const rows: Row[] = [];
  for (const b of sorted) {
    let target: Row | undefined;
    for (let i = rows.length - 1; i >= Math.max(0, rows.length - 4); i--) {
      const r = rows[i];
      const ov = Math.min(b.y1, r.y1) - Math.max(b.y0, r.y0);
      if (ov < 0.5 * Math.min(b.y1 - b.y0, r.y1 - r.y0)) continue;
      // 横に 大きく重なる四角は、上下に ならんだ べつの行(となりの四角と 少し重なるのは ふつう)
      if (r.boxes.some((o) => Math.min(o.x1, b.x1) - Math.max(o.x0, b.x0) > 0.6 * Math.min(o.x1 - o.x0, b.x1 - b.x0))) continue;
      target = r;
      break;
    }
    if (target) {
      target.boxes.push(b);
      // 行の上下は 四角の 平均にする(となりの行まで 広がらないように)
      target.y0 = mean(target.boxes.map((x) => x.y0));
      target.y1 = mean(target.boxes.map((x) => x.y1));
    } else rows.push({ boxes: [b], y0: b.y0, y1: b.y1 });
  }
  for (const r of rows) r.boxes.sort((a, b) => a.x0 - b.x0);
  return rows.sort((a, b) => a.y0 + a.y1 - (b.y0 + b.y1));
}

/** 行の中の すき間(左の四角の 右はし 〜 右の四角の 左はし)。左と右に 分けられるところ */
function gaps(r: Row): { g0: number; g1: number; at: number }[] {
  const out: { g0: number; g1: number; at: number }[] = [];
  let maxX1 = -Infinity;
  for (let i = 0; i < r.boxes.length - 1; i++) {
    maxX1 = Math.max(maxX1, r.boxes[i].x1);
    const next = r.boxes[i + 1].x0;
    if (next > maxX1) out.push({ g0: maxX1, g1: next, at: i + 1 });
  }
  return out;
}

const span = (bs: OcrBox[]) => Math.max(...bs.map((b) => b.x1)) - Math.min(...bs.map((b) => b.x0));

/**
 * 左右2列の はじまりに なりそうな行か。左も右も 文が長く、右が 分量(材料の表)ではないとき。
 */
function columnStart(r: Row, width: number): { g0: number; g1: number } | null {
  const h = r.y1 - r.y0;
  let best: { g0: number; g1: number } | null = null;
  for (const g of gaps(r)) {
    if (g.g1 - g.g0 < 0.5 * h) continue;
    const left = r.boxes.slice(0, g.at);
    const right = r.boxes.slice(g.at);
    if (span(left) < width * 0.28 || span(right) < width * 0.28) continue;
    if (QTY_LIKE.test(rowText(right)) || /[:：]$/.test(rowText(left))) continue;
    if (!best || g.g1 - g.g0 > best.g1 - best.g0) best = g;
  }
  return best;
}

/** 左右2列の ところを さがして、左の列 → 右の列 の順に ならべる */
function toSegs(rows: Row[], width: number): Seg[][] {
  const blocks: Seg[][] = [];
  let flow: Seg[] = [];
  let i = 0;
  while (i < rows.length) {
    const start = columnStart(rows[i], width);
    if (start) {
      let lo = start.g0;
      let hi = start.g1;
      const run = [i];
      let twoSided = 1;
      let j = i + 1;
      while (j < rows.length) {
        const r = rows[j];
        const prev = rows[run[run.length - 1]];
        if (r.y0 - prev.y1 > Math.max(r.y1 - r.y0, prev.y1 - prev.y0)) break;
        const g = gaps(r).find((x) => x.g1 > lo && x.g0 < hi);
        const minX0 = Math.min(...r.boxes.map((b) => b.x0));
        const maxX1 = Math.max(...r.boxes.map((b) => b.x1));
        if (g) {
          lo = Math.max(lo, g.g0);
          hi = Math.min(hi, g.g1);
          twoSided++;
        } else if (maxX1 <= hi) lo = Math.max(lo, maxX1);
        else if (minX0 >= lo) hi = Math.min(hi, minX0);
        else break;
        run.push(j);
        j++;
      }
      if (twoSided >= 2 && hi > lo) {
        if (flow.length) blocks.push(flow);
        flow = [];
        const m = (lo + hi) / 2;
        const left: Seg[] = [];
        const right: Seg[] = [];
        for (const k of run) {
          const l = rows[k].boxes.filter((b) => (b.x0 + b.x1) / 2 < m);
          const rt = rows[k].boxes.filter((b) => (b.x0 + b.x1) / 2 >= m);
          if (l.length) left.push({ boxes: l });
          if (rt.length) right.push({ boxes: rt });
        }
        for (const col of [left, right]) {
          const all = col.flatMap((s) => s.boxes);
          const lx = Math.min(...all.map((b) => b.x0));
          const rx = Math.max(...all.map((b) => b.x1));
          for (const s of col) Object.assign(s, { left: lx, right: rx });
          blocks.push(col);
        }
        i = j;
        continue;
      }
    }
    flow.push({ boxes: rows[i].boxes });
    i++;
  }
  if (flow.length) blocks.push(flow);
  return blocks;
}

const segY0 = (s: Seg) => Math.min(...s.boxes.map((b) => b.y0));
const segY1 = (s: Seg) => Math.max(...s.boxes.map((b) => b.y1));

/**
 * 丸の中の 手順の番号(左に はなれて ある四角)を、その手順の 1行目の頭に「3.」として つける。
 * 番号は 手順の まんなかの高さに あることが多いので、上の行へ さかのぼる。
 */
function applyBadges(segs: Seg[]): void {
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const [badge, first] = s.boxes;
    if (!first || !BADGE.test(badge.text)) continue;
    if (badge.x1 - badge.x0 > 2.2 * (badge.y1 - badge.y0) || first.x0 < badge.x1 - 2) continue;
    s.boxes.shift();
    const x = first.x0;
    const h = first.y1 - first.y0;
    let k = i;
    while (k > 0) {
      const above = segs[k - 1];
      if (above.badge) break;
      if (Math.abs(above.boxes[0].x0 - x) > h * 0.6) break;
      if (segY0(segs[k]) - segY1(above) > h * 0.8) break;
      if (SENTENCE_END.test(rowText(above.boxes))) break;
      k--;
    }
    const n = badge.text.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
    segs[k].badge = /^[0-9]+$/.test(n) ? `${n}.` : n;
  }
}

/**
 * 読む道具が 見つけた 文字の四角を、上から順の 行にする。
 * ・自信の低い四角(アイコンなど)と、SNS の画面の ボタンの文字は すてる
 * ・画面のいちばん上の 時刻の行と、右はしの 数だけの行(いいねの数など)は すてる
 * ・左右2列に ならんだ文は、左の列を 読んでから 右の列を読む
 * ・丸の中の 手順の番号は、手順の頭に「3.」として つける
 */
export function boxesToLines(boxes: OcrBox[], width: number, height: number): OcrLine[] {
  const clean = boxes
    .map((b) => ({ ...b, text: tidyOcrLine(b.text) }))
    .filter((b) => b.conf >= BOX_MIN_CONF && b.text !== '' && !UI_WORD.test(b.text));
  let rows = groupRows(clean);
  // スマホの いちばん上の 時刻など
  if (rows.length && rows[0].y1 < height * 0.06 && /^[0-9]{1,2}[:：][0-9]{2}/.test(rowText(rows[0].boxes))) rows = rows.slice(1);
  rows = rows.filter((r) => !(r.boxes.length === 1 && COUNT.test(r.boxes[0].text) && r.boxes[0].x0 > width * 0.6));
  const out: OcrLine[] = [];
  for (const segs of toSegs(rows, width)) {
    applyBadges(segs);
    for (const s of segs) {
      if (!s.boxes.length) continue;
      const h = mean(s.boxes.map((b) => b.y1 - b.y0));
      // となりの四角と はなれていれば 空白で、近ければ そのまま つなぐ(「★」と 材料の名前 など)
      let text = '';
      s.boxes.forEach((b, i) => {
        const t = i > 0 ? b.text.replace(/^[:：]\s*/, '') : b.text;
        if (!t) return;
        const near = i === 0 || b.x0 - s.boxes[i - 1].x1 < h * 0.3 || BULLET.test(text);
        text += (text && !near ? JOIN : '') + t;
      });
      const sparse = s.boxes.some((b, i) => i > 0 && b.x0 - s.boxes[i - 1].x1 > h * 1.5);
      if (!s.badge && junkLine(text)) continue;
      out.push({
        text: (s.badge ? s.badge + JOIN : '') + text,
        conf: mean(s.boxes.map((b) => b.conf)),
        x0: s.boxes[0].x0,
        x1: Math.max(...s.boxes.map((b) => b.x1)),
        y0: segY0(s),
        y1: segY1(s),
        ...(s.left !== undefined ? { left: s.left, right: s.right } : {}),
        ...(sparse ? { sparse } : {}),
        ...pitchOf(s.boxes),
      });
    }
  }
  return out;
}

/**
 * 料理名らしい文字を えらぶ(見つからなければ 空)。
 * 1. まわりより 1文字の はばが ずっと広い(大きい文字の)行。スマホの画面の いちばん上の 見出しは のぞく
 * 2. なければ、【】の中(「材料」「2人分」などは のぞく)
 */
export function guessTitle(lines: OcrLine[], width: number, height: number): string {
  const clean = (t: string) => t.replace(/\u2002+/g, ' ').trim();
  const ok = (t: string) =>
    [...t].filter((c) => JP.test(c)).length >= 3 &&
    [...t].length <= 30 &&
    !HEADING.test(t) &&
    !NEW_LINE_START.test(t) &&
    !QTY_END.test(t) &&
    !/[@_#＃。]|人分|人前/.test(t);
  const phone = height / width >= 1.7;
  const sized = lines.filter((l) => l.pitch !== undefined);
  const size = (l: OcrLine) => l.pitch ?? 0;
  const med = median(sized.map(size));
  let best: OcrLine | null = null;
  for (const l of sized) {
    if (l.sparse || !ok(clean(l.text))) continue;
    if (phone && (l.y0 + l.y1) / 2 < height * 0.1) continue;
    // まわりより 3割 大きく、画面の はばの 4.4% 以上(SNS の ふつうの文字は 4% くらい)
    if (size(l) < Math.max(med * 1.3, width * 0.044)) continue;
    if (!best || size(l) > size(best)) best = l;
  }
  if (best) return clean(best.text).replace(/^[【「『[]+|[】」』\]]+$/g, '');
  for (const l of lines) {
    const m = /【([^】]{2,30})】/.exec(l.text);
    if (m && JP.test(m[1]) && !HEADING.test(m[1]) && !/人分|人前|材料|作り方/.test(m[1])) return m[1].trim();
  }
  return '';
}

// ---------- 読んだ文を、どの欄に入れるか ----------

/** 文を入れる場所。split = 「材料」と「作り方」に分けて入れる */
export type OcrPlace = 'split' | TextField;

/** 材料と作り方に 分けられるか(分けられなければ null) */
export function ocrSplit(text: string): { ingredientsText: string; steps: string } | null {
  return text.trim() ? recipeFromDescription(text) : null;
}

/** はじめに えらんでおく 入れる場所 */
export function defaultPlace(text: string): OcrPlace {
  return ocrSplit(text) ? 'split' : guessField(text);
}

type Texts = { ingredientsText: string; steps: string; memo: string };

/**
 * 読んだ文を 欄に入れた あとの文と、入れた欄の名前。いまの文は 消さない(うしろに 書き足す)。
 */
export function ocrPatch(text: string, place: OcrPlace, current: Texts): { patch: Partial<Texts>; where: string[] } {
  const body = text.trim();
  if (!body) return { patch: {}, where: [] };
  const split = place === 'split' ? ocrSplit(body) : null;
  if (split) {
    const patch: Partial<Texts> = {};
    const where: string[] = [];
    if (split.ingredientsText) {
      patch.ingredientsText = appendText(current.ingredientsText, split.ingredientsText);
      where.push(FIELD_LABEL.ingredientsText);
    }
    if (split.steps) {
      patch.steps = appendText(current.steps, split.steps);
      where.push(FIELD_LABEL.steps);
    }
    return { patch, where };
  }
  const field: TextField = place === 'split' ? 'memo' : place;
  return { patch: { [field]: appendText(current[field], body) }, where: [FIELD_LABEL[field]] };
}

/** 行の数(空の行は 数えない) */
export const lineCount = (s: string): number => s.split('\n').filter((l) => l.trim()).length;
