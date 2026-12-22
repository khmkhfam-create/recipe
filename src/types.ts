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
  /** 写真がどこから来たか。user = 自分で選んだ / youtube = 動画のサムネイル */
  photoFrom?: 'user' | 'youtube';
  /** YouTube のサムネイルのときの 動画の番号 */
  photoVideoId?: string;
  /** 主な材料 */
  ingredients: string[];
  tags: string[];
  memo: string;
  createdAt: number;
  updatedAt: number;
}

/** 写真 1枚ぶん(大・小のセット) */
export interface PhotoSet {
  photo: Blob;
  thumb: Blob;
  from: 'user' | 'youtube';
  videoId?: string;
}
