// ビルドのときに vite.config.ts で 入れる 値

/** 文字を読む道具の 置き場所。例: ocr/ort1.31.1-ppocrv5m-1a2b3c4d */
declare const __OCR_DIR__: string;
/** 文字を読む道具の 大きなファイル(はじめに受け取るもの)と その大きさ */
declare const __OCR_FILES__: { path: string; size: number }[];
