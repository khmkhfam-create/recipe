/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { createReadStream, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** dist の中の ファイルを ぜんぶ集める */
function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

/**
 * 文字を読む道具(Tesseract.js)の ファイル。
 * アプリのサイトに いっしょに置いて、スマホは ここから受け取る(ほかの会社のサイトは 使わない)。
 * 置き場所に 版の番号を入れるので、道具を新しくすると スマホも 新しいものを 受け取りなおす。
 */
function ocrFiles() {
  const require = createRequire(import.meta.url);
  const pkg = (dir: string) => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { version: string };
  const tjs = dirname(require.resolve('tesseract.js/package.json'));
  // tesseract.js が 使う版の core を使う
  const core = dirname(createRequire(join(tjs, 'package.json')).resolve('tesseract.js-core/package.json'));
  const lang = dirname(require.resolve('@tesseract.js-data/jpn/package.json'));
  const dir = `ocr/t${pkg(tjs).version}-c${pkg(core).version}-jpn${pkg(lang).version}`;
  // 文字を読むだけの形(LSTM)の 3種類。スマホは このうち 1つだけを受け取る
  const cores = ['tesseract-core-relaxedsimd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'];
  const files: { from: string; to: string }[] = [
    { from: join(tjs, 'dist/worker.min.js'), to: 'worker.min.js' },
    ...cores.map((f) => ({ from: join(core, f), to: `core/${f}` })),
    { from: join(lang, '4.0.0_best_int/jpn.traineddata.gz'), to: 'lang/jpn.traineddata.gz' },
    { from: join(tjs, 'LICENSE.md'), to: 'LICENSE-tesseract.js.txt' },
    { from: join(core, 'LICENSE'), to: 'LICENSE-tesseract.js-core.txt' },
  ];
  const notice = [
    'この中のファイルは、画像の文字を読むための道具です。',
    `tesseract.js ${pkg(tjs).version} (Apache-2.0) https://github.com/naptha/tesseract.js`,
    `tesseract.js-core ${pkg(core).version} (Apache-2.0) https://github.com/naptha/tesseract.js-core`,
    `jpn.traineddata: tessdata_best (Apache-2.0) https://github.com/tesseract-ocr/tessdata_best ,`,
    `  @tesseract.js-data/jpn ${pkg(lang).version} (MIT) から`,
    '',
  ].join('\n');
  return { dir, files, notice };
}

/** 文字を読む道具を、dist/ocr/… に置く(開発のときは node_modules から そのまま出す) */
function ocrAssets(ocr: ReturnType<typeof ocrFiles>): Plugin {
  return {
    name: 'ocr-files',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = decodeURIComponent((req.url ?? '').split('?')[0]);
        const f = ocr.files.find((x) => path.endsWith(`/${ocr.dir}/${x.to}`));
        if (!f) return next();
        res.setHeader('Content-Type', f.to.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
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
  },
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
