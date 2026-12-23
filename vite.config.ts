/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { createReadStream, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** dist の中の ファイルを ぜんぶ集める */
function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

/**
 * 文字を読む道具の ファイル(onnxruntime-web と PP-OCRv5 mobile)。
 * アプリのサイトに いっしょに置いて、スマホは ここから受け取る(ほかの会社のサイトは 使わない)。
 * 置き場所に 版と 中身の番号を入れるので、道具を新しくすると スマホも 新しいものを 受け取りなおす。
 */
function ocrFiles() {
  const ort = resolve('node_modules/onnxruntime-web');
  const ortVersion = (JSON.parse(readFileSync(join(ort, 'package.json'), 'utf8')) as { version: string }).version;
  const models = resolve('ocr-models/pp-ocrv5-mobile');
  const modelHash = createHash('sha256');
  for (const f of ['det.onnx', 'rec.onnx', 'dict.json']) modelHash.update(readFileSync(join(models, f)));
  const dir = `ocr/ort${ortVersion}-ppocrv5m-${modelHash.digest('hex').slice(0, 8)}`;
  // big: はじめに 受け取る量を 知らせるための ファイル(この順に 受け取る)
  const files: { from: string; to: string; big?: boolean }[] = [
    { from: join(ort, 'dist/ort.wasm.min.mjs'), to: 'ort.wasm.min.mjs' },
    { from: join(ort, 'dist/ort-wasm-simd-threaded.mjs'), to: 'ort-wasm-simd-threaded.mjs' },
    { from: join(ort, 'dist/ort-wasm-simd-threaded.wasm'), to: 'ort-wasm-simd-threaded.wasm', big: true },
    { from: join(models, 'det.onnx'), to: 'det.onnx', big: true },
    { from: join(models, 'rec.onnx'), to: 'rec.onnx', big: true },
    { from: join(models, 'dict.json'), to: 'dict.json', big: true },
    { from: join(models, 'LICENSE'), to: 'LICENSE-PP-OCRv5.txt' },
  ];
  const notice = [
    'この中のファイルは、画像の文字を読むための道具です。',
    '',
    `onnxruntime-web ${ortVersion} (MIT) https://github.com/microsoft/onnxruntime`,
    '  ort.wasm.min.mjs, ort-wasm-simd-threaded.mjs, ort-wasm-simd-threaded.wasm',
    '',
    'MIT License',
    '',
    'Copyright (c) Microsoft Corporation',
    '',
    MIT,
    '',
    'PP-OCRv5 mobile (Apache-2.0, Copyright (c) PaddlePaddle Authors) https://github.com/PaddlePaddle/PaddleOCR',
    '  det.onnx: https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_det_onnx',
    '  rec.onnx, dict.json: https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_rec_onnx',
    '  dict.json は inference.yml の character_dict を JSON にしたもの',
    '  約束の文: LICENSE-PP-OCRv5.txt',
    '',
  ].join('\n');
  const big = files.filter((f) => f.big).map((f) => ({ path: f.to, size: statSync(f.from).size }));
  return { dir, files, notice, big };
}

const MIME: Record<string, string> = { mjs: 'text/javascript', wasm: 'application/wasm', json: 'application/json', txt: 'text/plain; charset=utf-8' };

/** 文字を読む道具を、dist/ocr/… に置く(開発のときは node_modules から そのまま出す) */
function ocrAssets(ocr: ReturnType<typeof ocrFiles>): Plugin {
  return {
    name: 'ocr-files',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = decodeURIComponent((req.url ?? '').split('?')[0]);
        const f = ocr.files.find((x) => path.endsWith(`/${ocr.dir}/${x.to}`));
        if (!f) return next();
        res.setHeader('Content-Type', MIME[f.to.split('.').pop() ?? ''] ?? 'application/octet-stream');
        createReadStream(f.from).pipe(res);
      });
    },
    generateBundle() {
      if (this.meta.watchMode) return;
      for (const f of ocr.files) this.emitFile({ type: 'asset', fileName: `${ocr.dir}/${f.to}`, source: readFileSync(f.from) });
      this.emitFile({ type: 'asset', fileName: `${ocr.dir}/NOTICE.txt`, source: ocr.notice });
    },
  };
}

/**
 * ビルドのあとに sw.js を作る。
 * dist のファイル名を ぜんぶ書きこみ、中身から版の番号を作るので、
 * アプリを作りなおすと スマホの中の古いファイルも 入れかわる。
 */
function serviceWorker(ocrDir: string): Plugin {
  let outDir = 'dist';
  let root = '.';
  return {
    name: 'make-service-worker',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const hash = createHash('sha256');
      const files: string[] = [];
      for (const full of listFiles(outDir).sort()) {
        const rel = relative(outDir, full).split('\\').join('/');
        if (rel === 'sw.js' || rel.endsWith('.map')) continue;
        // 文字を読む道具は 大きいので、はじめから保存はしない(使うときに 受け取って 保存する)
        if (rel.startsWith('ocr/')) continue;
        hash.update(rel);
        hash.update(readFileSync(full));
        files.push(rel === 'index.html' ? './' : `./${rel}`);
      }
      const template = readFileSync(resolve(root, 'sw/sw-template.js'), 'utf8');
      if (template.split("'__VERSION__'").length !== 2 || template.split('__FILES__;').length !== 2 || template.split("'__OCR_DIR__'").length !== 2) {
        throw new Error('sw/sw-template.js の 目じるし(__VERSION__ / __FILES__ / __OCR_DIR__)が 1つずつ ありません');
      }
      const sw = template
        .replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12)))
        .replace('__FILES__;', `${JSON.stringify(files, null, 2)};`)
        .replace("'__OCR_DIR__'", JSON.stringify(ocrDir));
      writeFileSync(join(outDir, 'sw.js'), sw);
    },
  };
}

const ocr = ocrFiles();

export default defineConfig({
  // どこに置いても動くように、ファイルの場所は 相対にする(GitHub Pages など)
  base: './',
  plugins: [react(), ocrAssets(ocr), serviceWorker(ocr.dir)],
  define: {
    __OCR_DIR__: JSON.stringify(ocr.dir),
    __OCR_FILES__: JSON.stringify(ocr.big),
  },
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
