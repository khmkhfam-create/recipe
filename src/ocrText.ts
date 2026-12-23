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
}

/** 自信が これより低い行は、絵やアイコンを 文字とまちがえたものとして すてる */
export const MIN_CONF = 25;

/** 読むときの 画像の大きさの 倍率。小さい画像は 大きくし、大きすぎる画像は 小さくする */
export function ocrScale(width: number): number {
  if (width < 700) return Math.min(2, 1000 / width);
  if (width > 1600) return 1600 / width;
  return 1;
}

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
export function keepLine(line: OcrLine, index: number, count: number, piece: Piece, overlap: number): boolean {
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
      // 日本語の文字の まわりに入る すき間をとる(「鶏 む ね 肉 1 枚」→「鶏むね肉1枚」)
      .replace(/(?<=[^\x00-\x7F])[ \t\u3000]+|[ \t\u3000]+(?=[^\x00-\x7F])/g, '')
      // 行の頭の「@」は、たいてい「●」の読みまちがい
      .replace(/^[@＠$]+(?=[^\x00-\x7F])/, '●')
  );
}

/** 文の終わりの しるしで終わっているか */
const SENTENCE_END = /[。．.!！?？」』)）】>＞♪]$|\p{Extended_Pictographic}$/u;
/** 分量で終わっているか(材料の行。うしろに 次の行を つながない) */
const QTY_END =
  /([0-9０-９½¼]\s*(g|ｇ|kg|ml|ｍｌ|cc|ｃｃ|個|本|枚|片|かけ|切れ|袋|パック|缶|合|カップ|束|株|玉|尾|房|丁|杯|杯分|人分|人前)|大さじ\s*[0-9０-９/½]*|小さじ\s*[0-9０-９/½]*|少々|適量|適宜|ひとつまみ|お好みで)[)）]?$/i;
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
  const right = Math.max(...ls.map((l) => l.x1));
  const wrapEdge = right - Math.max(width * 0.05, lineH * 2.2);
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
      prev.x1 >= wrapEdge &&
      Math.abs(cur.x0 - prev.x0) <= width * 0.04 &&
      !SENTENCE_END.test(prev.text) &&
      !QTY_END.test(prev.text) &&
      !NEW_LINE_START.test(cur.text) &&
      !HEADING.test(cur.text) &&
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
  return out.join('\n');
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
