/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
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

/**
 * ビルドのあとに sw.js を作る。
 * dist のファイル名を ぜんぶ書きこみ、中身から版の番号を作るので、
 * アプリを作りなおすと スマホの中の古いファイルも 入れかわる。
 */
function serviceWorker(): Plugin {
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
        hash.update(rel);
        hash.update(readFileSync(full));
        files.push(rel === 'index.html' ? './' : `./${rel}`);
      }
      const template = readFileSync(resolve(root, 'sw/sw-template.js'), 'utf8');
      if (template.split("'__VERSION__'").length !== 2 || template.split('__FILES__;').length !== 2) {
        throw new Error('sw/sw-template.js の 目じるし(__VERSION__ / __FILES__)が 1つずつ ありません');
      }
      const sw = template
        .replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12)))
        .replace('__FILES__;', `${JSON.stringify(files, null, 2)};`);
      writeFileSync(join(outDir, 'sw.js'), sw);
    },
  };
}

export default defineConfig({
  // どこに置いても動くように、ファイルの場所は 相対にする(GitHub Pages など)
  base: './',
  plugins: [react(), serviceWorker()],
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
