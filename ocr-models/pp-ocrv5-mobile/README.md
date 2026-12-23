# 画像の文字を読む道具の 部品（PP-OCRv5 mobile）

- `det.onnx`：画像の中で 文字が書いてある場所を さがす部品
- `rec.onnx`：さがした場所の 文字を読む部品（日本語・中国語・英語など）
- `dict.json`：`rec.onnx` が読める 文字の一覧

どれも PaddlePaddle（PaddleOCR）が Hugging Face で公開しているものです。
約束（ライセンス）は Apache License 2.0 です（`LICENSE`）。
Copyright (c) PaddlePaddle Authors.

どこから持ってきたか、ファイルの確かめ用の番号（sha256）は `source.json` にあります。
`dict.json` は、`inference.yml` の `character_dict` を JSON の形に うつしたものです（中身は 変えていません）。
