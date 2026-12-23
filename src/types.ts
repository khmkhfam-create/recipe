/** レシピ 1件 */
export interface Recipe {
  id: string;
  /** 料理名(必須) */
  name: string;
  /** Webページ・SNS・動画の URL(なければ空) */
  url: string;
  /** 大きい写真(くわしい画面で使う) */
  photo?: Blob;
  /** 小さい写真(一覧で使う) */
  thumb?: Blob;
  /** 写真がどこから来たか。user = 自分で選んだ / youtube = 動画のサムネイル / site = レシピサイトの写真 */
  photoFrom?: 'user' | 'youtube' | 'site';
  /** YouTube のサムネイルのときの 動画の番号 */
  photoVideoId?: string;
  /** 主な材料(さがすときに使う) */
  ingredients: string[];
  /** 材料(分量つき)。自由に書く文。段階3から(古いレシピには ない) */
  ingredientsText?: string;
  /** 作り方。自由に書く文。段階3から */
  steps?: string;
  /** 記録用の画像(レシピのスクリーンショットなど)。段階3から */
  records?: RecordImage[];
  tags: string[];
  memo: string;
  createdAt: number;
  updatedAt: number;
}

/** 写真 1枚ぶん(大・小のセット) */
export interface PhotoSet {
  photo: Blob;
  thumb: Blob;
  from: 'user' | 'youtube' | 'site';
  videoId?: string;
}

/** 記録用の画像 1枚。文字が読める大きさで残す */
export interface RecordImage {
  id: string;
  /** 大きい画像(読むとき) */
  image: Blob;
  /** 小さい画像(ならべて見せるとき) */
  thumb: Blob;
  /** 大きい画像の 横と縦(px) */
  w: number;
  h: number;
}

/** 文を入れる欄。ingredientsText = 材料(分量つき) / steps = 作り方 / memo = メモ */
export type TextField = 'ingredientsText' | 'steps' | 'memo';
