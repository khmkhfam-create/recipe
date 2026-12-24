// アプリを スマホの大きさで動かして、画面の写真をとる。動作の確認もする。
// つかいかた:
//   npm run build ; npm run preview   (べつの画面で動かしておく)
//   npm run shot -- <URL> <保存先のフォルダ>
// Chrome か Edge が入っていれば動く。場所がちがうときは CHROME_PATH で教える。
// YouTube の画像を取るので、インターネットにつながっている必要がある。

import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const url = process.argv[2] ?? 'http://localhost:4173/';
const outDir = resolve(process.argv[3] ?? 'screenshots');
mkdirSync(outDir, { recursive: true });

const candidates = [
  process.env.CHROME_PATH,
  process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].filter(Boolean);
const executablePath = candidates.find((p) => existsSync(p));
if (!executablePath) throw new Error('Chrome が見つかりません。CHROME_PATH に場所を入れてください。');

const browser = await puppeteer.launch({ executablePath, headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 412, height: 915, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const problems = [];
page.on('pageerror', (e) => problems.push(`画面のエラー: ${e.message}`));
page.on('console', (m) => m.type() === 'error' && problems.push(`画面のエラー: ${m.text()}`));
page.on('response', (r) => r.status() >= 400 && problems.push(`  ↑ ${r.status()} ${r.url()}`));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (name, fullPage = false) => {
  await wait(450);
  await page.screenshot({ path: join(outDir, `${name}.png`), fullPage });
  console.log(`とりました: ${name}.png`);
};
/** 文字で ボタンを探して押す */
const clickText = (selector, text) =>
  page.evaluate(
    (sel, t) => {
      const el = [...document.querySelectorAll(sel)].find((e) => e.textContent.trim().includes(t));
      if (!el) throw new Error(`見つかりません: ${t}`);
      el.click();
    },
    selector,
    text,
  );
/** 保存場所から レシピを読む(写真の大きさも調べる) */
const readRecipes = () =>
  page.evaluate(async () => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('ouchi-recipe-cho', 1);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const all = await new Promise((res) => {
      const req = db.transaction('recipes').objectStore('recipes').getAll();
      req.onsuccess = () => res(req.result);
    });
    db.close();
    const size = async (b) => {
      if (!b) return null;
      const img = await createImageBitmap(b);
      return { w: img.width, h: img.height, kb: Math.round(b.size / 1024) };
    };
    return Promise.all(
      all.map(async (r) => ({
        name: r.name,
        url: r.url,
        from: r.photoFrom,
        photo: await size(r.photo),
        thumb: await size(r.thumb),
        ingredients: r.ingredients,
        tags: r.tags,
        ingredientsText: r.ingredientsText,
        steps: r.steps,
        memo: r.memo,
        records: await Promise.all((r.records ?? []).map(async (x) => ({ image: await size(x.image), thumb: await size(x.thumb) }))),
      })),
    );
  });

// テスト用の料理の写真を描く(木のテーブルに お皿)
const DRAW = `
function drawFood(w, h, colors, seed) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#caa074'); bg.addColorStop(1, '#a6764c');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(80,50,20,.14)'; g.lineWidth = w / 220;
  for (let y = 0; y < h; y += h / 11) { g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w * .3, y + h * .02, w * .6, y - h * .02, w, y); g.stroke(); }
  const cx = w / 2, cy = h / 2, r = Math.min(w, h) * 0.4;
  g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.arc(cx + r * .05, cy + r * .07, r, 0, 7); g.fill();
  g.fillStyle = '#fbf8f2'; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
  g.strokeStyle = '#e8e0d2'; g.lineWidth = r * .035; g.beginPath(); g.arc(cx, cy, r * .8, 0, 7); g.stroke();
  for (let i = 0; i < 16; i++) {
    g.fillStyle = colors[i % colors.length]; g.beginPath();
    const a = rnd() * 6.28, d = rnd() * r * .42;
    g.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * (.12 + rnd() * .12), r * (.09 + rnd() * .1), rnd() * 3, 0, 7);
    g.fill();
  }
  return c;
}`;

// ---------- 1. はじめて開いたとき(空) ----------
await page.goto(url, { waitUntil: 'networkidle0' });
await page.evaluate(() => document.fonts.ready);
await shot('01-empty');

// テスト用の写真ファイル(4000 x 3000 の大きな写真)を作る
const photoPath = join(outDir, 'test-photo-4000x3000.jpg');
const dataUrl = await page.evaluate((code) => {
  const drawFood = new Function(`${code}; return drawFood;`)();
  return drawFood(4000, 3000, ['#c8752f', '#e9b44c', '#7a9a4a'], 7).toDataURL('image/jpeg', 0.92);
}, DRAW);
writeFileSync(photoPath, Buffer.from(dataUrl.split(',')[1], 'base64'));

// ---------- 2. 登録の画面で 登録する ----------
await page.click('.nav-add');
await page.waitForSelector('.form');
await shot('02-new-form');
await page.type('.input-big', '鶏むね肉のやわらか照り焼き');
await page.type('input[type=url]', 'これ作りたい！ https://example.com/recipe/teriyaki すごく簡単');
await page.click('.input-big'); // URL の欄から はなれる(URL だけになるはず)
const file = await page.$('input[type=file]');
await file.uploadFile(photoPath);
await page.waitForSelector('.photo-preview-img img', { timeout: 15000 });
await clickText('.chip', '鶏むね肉');
await clickText('.chip', '玉ねぎ');
await page.type('.add-box input', 'れんこん');
await clickText('.add-box .btn', '追加');
const tagBox = (await page.$$('.add-box input'))[1];
await clickText('.chip', '主菜');
await tagBox.type('#おもてなし #時短');
await clickText('.add-box .btn:not([disabled])', '追加');
await (await page.$$('textarea')).at(-1).type('しょうゆは少なめでOK。\n子どもに好評'); // いちばん下の メモ
await shot('03-new-filled', true);
await clickText('.action-bar .btn', '保存する');
await page.waitForSelector('.detail-name');
await shot('04-detail-saved');
await shot('04b-detail-saved-full', true);

const saved = (await readRecipes())[0];
console.log('保存した レシピ:', JSON.stringify(saved));

// ---------- 3. いろいろなレシピを入れて、一覧を見る ----------
await page.evaluate(async (code) => {
  const drawFood = new Function(`${code}; return drawFood;`)();
  const blob = (c) => new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
  const list = [
    ['かぼちゃの煮物', 'https://cookpad.com/recipe/1', ['かぼちゃ'], ['副菜', '作りおき'], ['#e0a03a', '#f2c25b', '#5d7a3a']],
    ['ふわとろオムライス', 'https://www.instagram.com/p/abc/', ['卵', '玉ねぎ', '鶏もも肉', 'ごはん'], ['主菜'], ['#f4cf4a', '#d2452f', '#f7e08a']],
    ['豚バラ大根', '', ['豚バラ肉', '大根', 'しょうが'], ['主菜', '作りおき'], ['#a65f32', '#e9d9b8', '#6b8f3a']],
    ['きのこの和風パスタ', 'https://www.kurashiru.com/recipes/x', ['パスタ', 'きのこ', 'ベーコン'], ['ごはん・麺', '時短'], ['#d9b98a', '#8a6a4a', '#4f7a3a']],
    ['ほうれん草のごま和え', '', ['ほうれん草'], ['副菜', 'お弁当'], ['#3f7a35', '#5f9a45', '#d8c49a']],
  ];
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('ouchi-recipe-cho', 1);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const now = Date.now();
  const recs = [];
  for (let i = 0; i < list.length; i++) {
    const [name, url, ingredients, tags, colors] = list[i];
    const b = await blob(drawFood(800, 600, colors, i + 3));
    recs.push({ id: `seed${i}`, name, url, photo: b, thumb: b, photoFrom: 'user', ingredients, tags, memo: '', createdAt: now - (i + 1) * 60000, updatedAt: now - (i + 1) * 60000 });
  }
  // 写真なしの YouTube(あとで自動でサムネイルが入るはず)と、写真なし
  recs.push({ id: 'yt1', name: 'テスト用の YouTube 動画（横長）', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', ingredients: [], tags: ['時短'], memo: '', createdAt: now - 10 * 60000, updatedAt: now - 10 * 60000 });
  recs.push({ id: 'yt2', name: 'テスト用の YouTube 動画（古い 4:3）', url: 'https://youtu.be/jNQXAC9IVRw?si=abc', ingredients: [], tags: [], memo: '', createdAt: now - 11 * 60000, updatedAt: now - 11 * 60000 });
  recs.push({ id: 'nophoto', name: 'なすの揚げびたし', url: '', ingredients: ['なす', 'しょうが'], tags: ['副菜'], memo: '', createdAt: now - 12 * 60000, updatedAt: now - 12 * 60000 });
  const tx = db.transaction('recipes', 'readwrite');
  for (const r of recs) tx.objectStore('recipes').put(r);
  await new Promise((r) => (tx.oncomplete = r));
  db.close();
}, DRAW);
await page.goto(url + '#/', { waitUntil: 'networkidle0' });
// YouTube のサムネイルが 自動で入るのを待つ
for (let i = 0; i < 30; i++) {
  const all = await readRecipes();
  if (all.filter((r) => r.url.includes('youtu') && r.photo).length === 2) break;
  await wait(500);
}
await page.reload({ waitUntil: 'networkidle0' });
await shot('05-list');
await shot('05b-list-full', true);
for (const r of await readRecipes()) if (r.url.includes('youtu')) console.log('YouTube:', r.name, JSON.stringify({ from: r.from, photo: r.photo, thumb: r.thumb }));

// ---------- 3b. さがす(段階2) ----------
await clickText('.nav-item', 'さがす');
await page.waitForSelector('.seg');
await shot('20-search-start');
await page.type('.search-box input', 'おむ'); // ひらがなで カタカナの「オムライス」が出るはず
await page.waitForSelector('.row-card');
await shot('21-search-kana');
const kanaNames = await page.$$eval('.row-name', (els) => els.map((e) => e.textContent));
console.log('「おむ」でさがした結果:', kanaNames.join(' / '));
await page.click('.search-clear');
await clickText('.chip', '#作りおき');
await page.waitForSelector('.row-card');
await shot('22-search-tag');
console.log('「#作りおき」でしぼった結果:', (await page.$$eval('.row-name', (els) => els.map((e) => e.textContent))).join(' / '));

await clickText('.seg-btn', '材料から');
await page.waitForSelector('.float-action');
for (const i of ['卵', '玉ねぎ', '鶏もも肉']) await clickText('.chip', i);
await shot('23-ingredients-pick');
await clickText('.float-action .btn', 'けっかを見る');
await page.waitForSelector('.row-card');
await shot('24-ingredients-result');
const rows = await page.$$eval('.row-card', (els) =>
  els.map((e) => [e.querySelector('.row-name')?.textContent, e.querySelector('.match-badge')?.textContent, e.querySelector('.missing, .all-ok')?.textContent].join(' | ')),
);
console.log('材料からさがした結果:\n  ' + rows.join('\n  '));

// くわしい画面に行って もどっても、結果が残っているか
await clickText('.row-card', 'ふわとろオムライス');
await page.waitForSelector('.detail-name');
await page.goBack();
await page.waitForSelector('.have-box');
console.log('くわしい画面から もどっても 結果が残っている:', (await page.$$('.row-card')).length > 0 ? 'はい' : 'いいえ');

// くわしい画面のタグを押すと、そのタグで さがす画面が開くか
await page.goto(url + '#/', { waitUntil: 'networkidle0' });
await clickText('.card', 'かぼちゃの煮物');
await page.waitForSelector('.detail-name');
await clickText('.pill-btn', '#作りおき');
await page.waitForSelector('.row-card');
await shot('25-tag-from-detail');
console.log('タグから さがした結果:', (await page.$$eval('.row-name', (els) => els.map((e) => e.textContent))).join(' / '));
await page.goto(url + '#/', { waitUntil: 'networkidle0' });
await page.waitForSelector('.grid');

// ---------- 3c. 共有・材料と作り方・記録の画像(段階3) ----------
const enc = encodeURIComponent;
const shareUrl = (title, text) => `${url}?title=${enc(title)}&text=${enc(text)}&url=`;
const fieldValues = () =>
  page.evaluate(() => {
    const t = [...document.querySelectorAll('.field')].map((f) => [f.querySelector('.field-label')?.textContent, f.querySelector('input:not([type=file]), textarea')?.value]);
    return Object.fromEntries(t.filter(([, v]) => v !== undefined));
  });

// A. 登録ずみの YouTube 動画のリンクを共有 → 「もうあります」と出る
await page.goto(shareUrl('', 'https://youtube.com/shorts/dQw4w9WgXcQ?si=share'), { waitUntil: 'networkidle0' });
await page.waitForSelector('.share');
await shot('29-share-known-link');
console.log('登録ずみのリンク:', await page.$$eval('.share .row-name', (els) => els.map((e) => e.textContent).join(' ')));
// まだ登録していない 動画のリンクを共有 → すぐ登録の画面が開き、料理名に 動画の題名が入る
await page.goto(shareUrl('', 'https://youtu.be/jNQXAC9IVRw?si=share'), { waitUntil: 'networkidle0' });
await page.evaluate(async () => {
  // 「古い 4:3」のテスト用レシピを 消しておく(まだ登録していない動画にするため)
  const db = await new Promise((res) => (indexedDB.open('ouchi-recipe-cho', 1).onsuccess = (e) => res(e.target.result)));
  const tx = db.transaction('recipes', 'readwrite');
  tx.objectStore('recipes').delete('yt2');
  await new Promise((r) => (tx.oncomplete = r));
  db.close();
});
await page.goto(shareUrl('', 'https://youtu.be/jNQXAC9IVRw?si=share'), { waitUntil: 'networkidle0' });
await page.waitForSelector('.form');
await page.waitForFunction(() => document.querySelector('.input-big')?.value.length > 0, { timeout: 15000 });
await page.waitForSelector('.photo-from', { timeout: 15000 });
await shot('30-share-youtube');
const ytForm = await fieldValues();
console.log('YouTube を共有:', JSON.stringify({ name: ytForm['料理名必須'], url: ytForm['URL'], address: await page.evaluate(() => location.search + location.hash) }));
await clickText('.action-bar .btn', 'やめる');
await page.waitForSelector('.dialog');
await clickText('.dialog .btn', 'やめる');
await page.waitForSelector('.grid');

// B. ページの文を選んで共有 → 共有の画面。「材料と作り方に分ける」で 新しく登録
const pageText = '"とろとろ親子丼\n材料（2人分）\n鶏もも肉 200g\n玉ねぎ 1/2個\n卵 3個\nごはん どんぶり2杯\nめんつゆ 大さじ4\n\n作り方\n1. 玉ねぎを うす切りにする。\n2. 鶏肉と玉ねぎを めんつゆで煮る。\n3. とき卵を回し入れ、ふたをして 30秒。"\nhttps://example.com/oyakodon/?utm_source=line#:~:text=%E6%9D%90%E6%96%99';
await page.goto(shareUrl('とろとろ親子丼 | れいのレシピサイト', pageText), { waitUntil: 'networkidle0' });
await page.waitForSelector('.share');
await shot('31-share-text');
console.log('入れる場所(はじめ):', await page.$eval('.share .chip-on', (e) => e.textContent));
await clickText('.share-actions .btn', '新しいレシピとして登録');
await page.waitForSelector('.form');
await shot('32-share-new-form', true);
const ojForm = await fieldValues();
console.log('共有から入ったもの:', JSON.stringify({ name: ojForm['料理名必須'], url: ojForm['URL'], 材料: ojForm['材料（分量つき）'], 作り方: ojForm['作り方'], メモ: ojForm['メモ'] }));
console.log('見つけた材料:', (await page.$$eval('.suggest .chip', (els) => els.map((e) => e.textContent))).join(' '));
await clickText('.suggest .btn', '全部入れる');

// 記録の画像を 2枚(スマホのスクリーンショットのような、たてに長い画像)
const shotPaths = [];
for (const [i, lines] of [
  ['とろとろ親子丼', '', '材料（2人分）', '鶏もも肉 200g', '玉ねぎ 1/2個', '卵 3個', 'めんつゆ 大さじ4'],
  ['作り方', '', '1. 玉ねぎを うす切りにする。', '2. 鶏肉と玉ねぎを めんつゆで煮る。', '3. とき卵を回し入れ、', '   ふたをして 30秒。'],
].entries()) {
  const png = await page.evaluate((ls) => {
    const c = document.createElement('canvas');
    c.width = 1080;
    c.height = 2400;
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#f3e3d3';
    g.fillRect(0, 0, c.width, 220);
    g.fillStyle = '#222';
    g.font = 'bold 64px "Yu Gothic", Meiryo, sans-serif';
    ls.forEach((l, j) => g.fillText(l, 70, 380 + j * 120));
    g.font = '36px "Yu Gothic", Meiryo, sans-serif';
    g.fillStyle = '#888';
    for (let j = 0; j < 9; j++) g.fillText('ここに 説明の文が つづきます。小さい文字も 読めるかを たしかめます。', 70, 1400 + j * 80);
    return c.toDataURL('image/png');
  }, lines);
  const path = join(outDir, `test-screenshot-${i + 1}.png`);
  writeFileSync(path, Buffer.from(png.split(',')[1], 'base64'));
  shotPaths.push(path);
}
const recordInput = await page.$('input[type=file][multiple]');
await recordInput.uploadFile(...shotPaths);
await page.waitForFunction(() => document.querySelectorAll('.record-item').length === 2, { timeout: 20000 });
await page.evaluate(() => document.querySelector('.record-grid').scrollIntoView({ block: 'center' }));
await shot('33-form-records');
await clickText('.action-bar .btn', '保存する');
await page.waitForSelector('.detail-name');
await shot('34-detail-stage3', true);
const oj = (await readRecipes()).find((r) => r.name === 'とろとろ親子丼');
console.log('保存した 親子丼:', JSON.stringify({ url: oj.url, ingredients: oj.ingredients, records: oj.records }));
await page.click('.record-open');
await page.waitForSelector('.reader-img img');
await wait(300);
await shot('35-reader');
await clickText('.reader-btn', '大きくする');
await shot('36-reader-big');
await page.goBack(); // スマホの「もどる」で とじる
await wait(300);
console.log('「もどる」で 画像の画面が とじた:', (await page.$('.reader')) === null && (await page.$('.detail-name')) !== null ? 'はい' : 'いいえ');

// C. 同じページの文を、もう一度共有 → 「このリンクのレシピが、もうあります」 → 書き足す
await page.goto(shareUrl('', '"4. お好みで 三つ葉を のせる。" https://example.com/oyakodon#:~:text=%E4%B8%89'), { waitUntil: 'networkidle0' });
await page.waitForSelector('.share');
await shot('37-share-append');
console.log('入れる場所(はじめ):', await page.$eval('.share .chip-on', (e) => e.textContent), '/ 見つかったレシピ:', await page.$$eval('.share .row-name', (els) => els.map((e) => e.textContent).join(' ')));
await clickText('.share .row-card', 'とろとろ親子丼');
await page.waitForSelector('.detail-name');
const oj2 = (await readRecipes()).find((r) => r.name === 'とろとろ親子丼');
console.log('書き足したあとの 作り方:', JSON.stringify(oj2.steps));

// ---------- 3d. バックアップ(段階3) ----------
const dlDir = join(outDir, 'downloads');
rmSync(dlDir, { recursive: true, force: true });
mkdirSync(dlDir, { recursive: true });
const cdp = await browser.target().createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dlDir });
await page.goto(url + '#/settings', { waitUntil: 'networkidle0' });
await page.evaluate(() => document.querySelector('.backup').scrollIntoView({ block: 'start' }));
await shot('38-backup');
await clickText('.backup .btn', 'ファイルに書き出す');
let zipName = null;
for (let i = 0; i < 40 && !zipName; i++) {
  await wait(250);
  zipName = readdirSync(dlDir).find((f) => f.endsWith('.zip'));
}
if (!zipName) throw new Error('バックアップのファイルが できませんでした');
const zipPath = join(dlDir, zipName);
console.log('書き出したファイル:', zipName, `(${Math.round(statSync(zipPath).size / 1024)} KB)`);
const before = (await readRecipes()).length;

// 1品を 保存場所から直接消して、読みこみで もどるかを見る
await page.evaluate(async () => {
  const db = await new Promise((res) => (indexedDB.open('ouchi-recipe-cho', 1).onsuccess = (e) => res(e.target.result)));
  const tx = db.transaction('recipes', 'readwrite');
  tx.objectStore('recipes').delete('seed4');
  await new Promise((r) => (tx.oncomplete = r));
  db.close();
});
await page.reload({ waitUntil: 'networkidle0' });
console.log('消したあと:', (await readRecipes()).length, '品');
const backupInput = await page.$('.backup input[type=file]');
await backupInput.uploadFile(zipPath);
await page.waitForSelector('.dialog');
await shot('39-import-confirm');
console.log('読みこむ前の確認:', await page.$eval('.dialog-message', (e) => e.textContent));
await clickText('.dialog .btn', '読みこむ');
await page.waitForSelector('.toast');
console.log('読みこんだ:', await page.$eval('.toast', (e) => e.textContent));
const afterImport = await readRecipes();
const oj3 = afterImport.find((r) => r.name === 'とろとろ親子丼');
console.log('読みこんだあと:', afterImport.length, '品 (書き出す前は', before, '品) / 親子丼の記録の画像:', JSON.stringify(oj3.records));
// 同じファイルを もう一度 読みこむ → 「もう全部 入っています」
await backupInput.uploadFile(zipPath);
await page.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('もう全部'), { timeout: 10000 });
console.log('もう一度 読みこむ:', await page.$eval('.toast', (e) => e.textContent));
await page.goto(url + '#/', { waitUntil: 'networkidle0' });
await page.waitForSelector('.grid');

// ---------- 3e. YouTube の説明から 材料と作り方(段階4) ----------
// 本物の鍵は使わない。YouTube の窓口の代わりに、ためし用の答えを返す(説明の文は ためし用に作ったもの)
// にせものの鍵。本物の鍵とまちがえられないように、2つに分けて書いてから つなげる
const GOOD_KEY = ['AIza', 'TestKeyForScreenshotsOnly0123456789'].join('');
const BAD_KEY = ['AIza', 'BadKeyForScreenshotsOnly00123456789'].join('');
const fakeVideos = {
  dQw4w9WgXcQ: {
    title: 'テスト用 和風ハンバーグ',
    description: [
      'きょうは 和風ハンバーグ！',
      '00:00 はじめに',
      '01:10 材料',
      '',
      '【材料】（2人分）',
      '合いびき肉 300g',
      '玉ねぎ 1/2個',
      '卵 1個',
      'パン粉 大さじ4',
      '＜ソース＞',
      'しょうゆ 大さじ2',
      'みりん 大さじ2',
      '',
      '【作り方】',
      '1. 玉ねぎを みじん切りにして 炒める。',
      '2. ひき肉、卵、パン粉と まぜて 形を作る。',
      '3. 両面を焼いて、ソースを からめる。',
      '',
      '▼チャンネル登録はこちら',
      'https://example.com/channel',
      '#ハンバーグ #料理',
    ].join('\n'),
  },
  jNQXAC9IVRw: {
    title: 'テスト用 ふわふわ卵焼き #shorts',
    description: [
      'ふわふわ卵焼きの作り方です♪',
      '',
      '卵...3個',
      '砂糖...大さじ1',
      'しょうゆ...小さじ1/2',
      'サラダ油...適量',
      '',
      '卵焼き',
      '',
      '卵をよくといて、砂糖と しょうゆを まぜる。',
      'フライパンに油をひき、3回に分けて 焼いて 巻く。',
      'ーーーーーー',
      'https://example.com',
    ].join('\n'),
  },
};
const apiCalls = [];
const fakeApi = (req) => {
  const u = new URL(req.url());
  if (u.hostname !== 'www.googleapis.com' || u.pathname !== '/youtube/v3/videos') return req.continue();
  const id = u.searchParams.get('id');
  apiCalls.push(id);
  const headers = { 'access-control-allow-origin': '*' };
  if (u.searchParams.get('key') !== GOOD_KEY) {
    const body = { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', errors: [{ reason: 'badRequest' }], details: [{ reason: 'API_KEY_INVALID' }] } };
    return req.respond({ status: 400, contentType: 'application/json', headers, body: JSON.stringify(body) });
  }
  const v = fakeVideos[id];
  return req.respond({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ items: v ? [{ snippet: v }] : [] }) });
};
await page.setRequestInterception(true);
page.on('request', fakeApi);
const removeKey = async () => {
  await clickText('.yt-key .btn', '鍵を消す');
  await page.waitForSelector('.dialog');
  await clickText('.dialog .btn', '消す');
  await page.waitForSelector('.key-box input');
};

// A. 設定で鍵を入れる(まちがった鍵 → 注意が出る / 正しい鍵 → 使えます)
await page.goto(url + '#/settings', { waitUntil: 'networkidle0' });
await page.type('.key-box input', 'AIza123');
await clickText('.key-box .btn', '保存');
console.log('形のちがう鍵:', await page.$eval('.yt-key .field-error', (e) => e.textContent));
await page.$eval('.key-box input', (el) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '');
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.type('.key-box input', BAD_KEY);
await clickText('.key-box .btn', '保存');
await page.waitForSelector('.yt-key .field-error');
await shot('40-key-bad');
console.log('ちがう鍵:', await page.$eval('.yt-key .field-error', (e) => e.textContent));
await clickText('.yt-key .btn', '鍵を消す');
await page.waitForSelector('.dialog');
await shot('41-key-remove-confirm');
await clickText('.dialog .btn', '消す');
await page.waitForSelector('.key-box input');
await page.type('.key-box input', GOOD_KEY);
await clickText('.key-box .btn', '保存');
await page.waitForSelector('.yt-key .video-note');
await shot('42-key-ok');
console.log('正しい鍵:', await page.$eval('.yt-key .video-note', (e) => e.textContent), '/ 画面の鍵:', await page.$eval('.key-now', (e) => e.textContent));

// B. 登録ずみの YouTube のレシピ → 「動画の説明から 材料と作り方を入れる」
await page.goto(url + '#/r/yt1', { waitUntil: 'networkidle0' });
await page.waitForSelector('.video-fill .btn');
await shot('43-detail-video-button');
await clickText('.video-fill .btn', '動画の説明から');
await page.waitForFunction(() => !document.querySelector('.video-fill .btn'), { timeout: 10000 });
await shot('44-detail-video-filled', true);
const yt1 = (await readRecipes()).find((r) => r.url.includes('dQw4w9WgXcQ'));
console.log('説明から入れた(くわしい画面):', JSON.stringify({ 材料: yt1.ingredientsText, 作り方: yt1.steps }));

// C. まだ登録していない YouTube のリンクを共有 → 料理名・材料・作り方が 自動で入る
await page.goto(shareUrl('', 'https://youtu.be/jNQXAC9IVRw?si=share'), { waitUntil: 'networkidle0' });
await page.waitForSelector('.form');
await page.waitForSelector('.video-note', { timeout: 15000 });
await page.waitForFunction(() => document.querySelector('.input-big')?.value.length > 0, { timeout: 15000 });
await shot('45-share-youtube-filled', true);
const tf = await fieldValues();
console.log('共有で入った(登録の画面):', JSON.stringify({ name: tf['料理名必須'], 材料: tf['材料（分量つき）'], 作り方: tf['作り方'], お知らせ: await page.$eval('.video-note', (e) => e.textContent) }));
console.log('見つけた材料:', (await page.$$eval('.suggest .chip', (els) => els.map((e) => e.textContent))).join(' '));
await clickText('.action-bar .btn', 'やめる');
await page.waitForSelector('.dialog');
await clickText('.dialog .btn', 'やめる');
await page.waitForSelector('.grid');
console.log('YouTube の窓口に たずねた動画:', apiCalls.join(', '));

// 鍵を消して、もとにもどす
await page.goto(url + '#/settings', { waitUntil: 'networkidle0' });
await removeKey();
page.off('request', fakeApi);
await page.setRequestInterception(false);
await page.goto(url + '#/', { waitUntil: 'networkidle0' });
await page.waitForSelector('.grid');

// ---------- 3e. レシピサイトから取りこむ(段階4の のこり。取りこみ係は にせもので 答える) ----------
const FETCHER = 'https://script.google.com/macros/s/AKfycb_TEST_ONLY_fake_fetcher_0123456789/exec';
const KURASHIRU = 'https://www.kurashiru.com/recipes/104a2275-01f1-49ab-a775-0d911b850ac5';
const sitePhoto = await page.screenshot({ encoding: 'base64', clip: { x: 0, y: 0, width: 240, height: 180 } });
const fetcherCalls = [];
const fakeFetcher = (req) => {
  if (!req.url().startsWith(FETCHER)) return req.continue();
  const body = JSON.parse(req.postData() || '{}');
  fetcherCalls.push({ method: req.method(), type: req.headers()['content-type'], keyLength: (body.key || '').length, key: body.key, url: body.url ?? '(ためす)' });
  const headers = { 'access-control-allow-origin': '*' };
  const json = (o) => req.respond({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(o) });
  if (body.ping) return json({ ok: true, version: 2, sites: [] });
  if (body.url === KURASHIRU)
    return json({
      ok: true,
      version: 2,
      site: 'クラシル',
      recipe: {
        name: 'レンジで手軽に親子丼',
        yield: '1人前',
        ingredients: ['ごはん 150g', '鶏むね肉 150g', '玉ねぎ 1/4個', '溶き卵 1個分', 'めんつゆ 大さじ2'],
        steps: ['玉ねぎは薄切りにします。', '鶏むね肉は一口大に切ります。', 'レンジで加熱し、溶き卵を回し入れます。'],
        image: { type: 'image/png', data: sitePhoto },
      },
    });
  // クックパッドの プレミアムの レシピ(データが ない) / 版1の 係(クックパッドを 知らない)
  if (body.url === 'https://cookpad.com/jp/recipes/26285592') return json({ ok: false, error: 'norecipe' });
  if (body.url === 'https://cookpad.com/jp/recipes/1') return json({ ok: false, error: 'site' });
  if (body.url === 'https://www.lettuceclub.net/recipe/dish/37453/')
    return json({ ok: true, version: 2, site: 'レタスクラブ', recipe: { name: '豚肉のフライパン蒸し', yield: '２人分', ingredients: ['豚こま切れ肉 150g', 'ブロッコリー 1/2個'], steps: ['ブロッコリーは小房に分ける。', '蒸し焼きにする。'] } });
  return json({ ok: false, error: 'fetch', status: 403 });
};
await page.setRequestInterception(true);
page.on('request', fakeFetcher);

// A. 設定で 取りこみ係を つなぐ(形のちがう アドレス → 注意 / 正しい アドレス → つながりました)
await page.goto(url + '#/settings', { waitUntil: 'networkidle0' });
await page.type('.site-fetcher .key-box input', 'https://example.com/exec');
await clickText('.site-fetcher .key-box .btn', 'つなぐ');
console.log('形のちがう アドレス:', await page.$eval('.site-fetcher .field-error', (e) => e.textContent));
await page.$eval('.site-fetcher .key-box input', (el) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '');
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.type('.site-fetcher .key-box input', FETCHER);
await clickText('.site-fetcher .key-box .btn', 'つなぐ');
await page.waitForSelector('.site-fetcher .video-note');
await page.evaluate(() => document.querySelector('.site-fetcher').scrollIntoView({ block: 'start' }));
await shot('45a-fetcher-ok');
console.log('取りこみ係:', await page.$eval('.site-fetcher .video-note', (e) => e.textContent), '/', await page.$eval('.site-fetcher .key-now', (e) => e.textContent));

// B. まだ登録していない クラシルの リンクを 共有 → 料理名・材料・作り方・写真・主な材料が 自動で入る
await page.goto(shareUrl('', KURASHIRU + '?utm_source=share'), { waitUntil: 'networkidle0' });
await page.waitForSelector('.form');
await page.waitForSelector('.site-note', { timeout: 15000 });
await shot('45b-share-site-filled', true);
const sf = await fieldValues();
console.log('サイトから入った(登録の画面):', JSON.stringify({ name: sf['料理名必須'], url: sf['URL'], 材料: sf['材料（分量つき）'], 作り方: sf['作り方'], 写真: await page.$eval('.photo-from', (e) => e.textContent).catch(() => 'なし'), お知らせ: await page.$eval('.site-note', (e) => e.textContent) }));
await clickText('.action-bar .btn', '保存する');
await page.waitForSelector('.detail-name');
const k5 = (await readRecipes()).find((r) => r.url === KURASHIRU);
console.log('保存した(サイト):', JSON.stringify({ name: k5?.name, 主な材料: k5?.ingredients, 写真: k5?.from, 写真の大きさ: k5?.photo }));

// C. 登録ずみの レタスクラブの レシピ(材料も作り方も ない) → くわしい画面の ボタンで 入れる
await page.evaluate(async () => {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open('ouchi-recipe-cho', 1);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const tx = db.transaction('recipes', 'readwrite');
  tx.objectStore('recipes').put({ id: 'site1', name: 'フライパン蒸し', url: 'https://www.lettuceclub.net/recipe/dish/37453/', ingredients: [], tags: [], memo: '', createdAt: 1, updatedAt: 1 });
  await new Promise((r) => (tx.oncomplete = r));
  db.close();
});
await page.goto(url + '#/r/site1', { waitUntil: 'networkidle0' });
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.site-fill');
await page.evaluate(() => document.querySelector('.site-fill').scrollIntoView({ block: 'center' }));
await shot('45c-detail-site-button');
await clickText('.site-fill', 'レタスクラブから');
await page.waitForFunction(() => !document.querySelector('.site-fill'), { timeout: 10000 });
const s1 = (await readRecipes()).find((r) => r.url === 'https://www.lettuceclub.net/recipe/dish/37453/');
console.log('サイトから入れた(くわしい画面):', JSON.stringify({ 材料: s1.ingredientsText, 作り方: s1.steps, 主な材料: s1.ingredients, 名前: s1.name }));
await page.evaluate(async () => {
  const db = await new Promise((res) => {
    const r = indexedDB.open('ouchi-recipe-cho', 1);
    r.onsuccess = () => res(r.result);
  });
  const tx = db.transaction('recipes', 'readwrite');
  tx.objectStore('recipes').delete('site1');
  await new Promise((r) => (tx.oncomplete = r));
  db.close();
});

// D. 取りこまない サイトの リンク → わけが 出る / サイトが ことわった → 注意が出る
await page.goto(url + '#/new', { waitUntil: 'networkidle0' });
await page.type('input[type=url]', 'https://recipe.rakuten.co.jp/recipe/1234567890/');
await page.waitForFunction(() => [...document.querySelectorAll('.field-hint')].some((e) => e.textContent.includes('楽天レシピ')));
console.log('取りこまない サイト:', await page.$$eval('.field-hint', (els) => els.map((e) => e.textContent).find((t) => t.includes('楽天'))));
await page.$eval('input[type=url]', (el) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '');
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.type('input[type=url]', 'https://park.ajinomoto.co.jp/recipe/card/705648/');
await page.waitForSelector('.form .field-error', { timeout: 15000 });
await shot('45d-site-refused');
console.log('サイトが ことわった:', await page.$eval('.form .field-error', (e) => e.textContent), '/ ボタン:', await page.$eval('.site-fetch', (e) => e.textContent));
const typeUrl = async (u) => {
  await page.$eval('input[type=url]', (el) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.type('input[type=url]', u);
};
await typeUrl('https://cookpad.com/jp/recipes/26285592');
await page.waitForFunction(() => document.querySelector('.form .field-error')?.textContent.includes('プレミアム'), { timeout: 15000 });
await shot('45e-cookpad-premium');
console.log('クックパッドの プレミアム:', await page.$eval('.form .field-error', (e) => e.textContent), '/ ボタン:', await page.$eval('.site-fetch', (e) => e.textContent));
await typeUrl('https://cookpad.com/jp/recipes/1');
await page.waitForFunction(() => document.querySelector('.form .field-error')?.textContent.includes('古い'), { timeout: 15000 });
console.log('版1の 係:', await page.$eval('.form .field-error', (e) => e.textContent));
await clickText('.action-bar .btn', 'やめる');
await page.waitForSelector('.dialog');
await clickText('.dialog .btn', 'やめる');
await page.waitForSelector('.grid');
const keys = [...new Set(fetcherCalls.map((c) => c.key))];
console.log('取りこみ係に 送ったもの:', JSON.stringify(fetcherCalls.map(({ key, ...c }) => c)), '/ 合言葉の数:', keys.length);

// E. 取りこみ係を はずす
await page.goto(url + '#/settings', { waitUntil: 'networkidle0' });
await clickText('.site-fetcher .btn', 'はずす');
await page.waitForSelector('.dialog');
await clickText('.dialog .btn', 'はずす');
await page.waitForSelector('.site-fetcher .key-box input');
page.off('request', fakeFetcher);
await page.setRequestInterception(false);
await page.goto(url + '#/', { waitUntil: 'networkidle0' });
await page.waitForSelector('.grid');

// ---------- 4. 登録の画面で YouTube の URL を入れる ----------
await page.click('.nav-add');
await page.waitForSelector('.form');
await page.type('input[type=url]', 'https://youtube.com/shorts/dQw4w9WgXcQ?si=share');
await page.waitForSelector('.photo-from', { timeout: 15000 });
await page.evaluate(() => window.scrollTo(0, 120));
await shot('06-youtube-in-form');

// 料理名なしで 保存 → 注意が出る(動画の題名が自動で入るので、いったん消す)
await page.waitForFunction(() => document.querySelector('.input-big')?.value.length > 0, { timeout: 15000 });
await page.$eval('.input-big', (el) => {
  // React の入力の欄を 空にする(人が消したのと同じように)
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '');
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await clickText('.action-bar .btn', '保存する');
await page.waitForSelector('.field-error');
await shot('07-name-required');

// 入力したまま「やめる」 → 確認が出る
await clickText('.action-bar .btn', 'やめる');
await page.waitForSelector('.dialog');
await shot('08-leave-confirm');
await clickText('.dialog .btn', 'やめる');
await page.waitForSelector('.grid');

// ---------- 5. 写真を大きく見る、削除する ----------
await clickText('.card', 'ふわとろオムライス');
await page.waitForSelector('.detail-name');
await shot('09-detail');
await page.click('.hero-photo-btn');
await page.waitForSelector('.viewer img');
await shot('10-photo-viewer');
await page.click('.viewer-close');
await clickText('.btn-text-danger', '削除');
await page.waitForSelector('.dialog');
await shot('11-delete-confirm');
await clickText('.dialog .btn', '削除する');
await page.waitForSelector('.grid');
await wait(200);
await shot('12-after-delete');
const names = (await readRecipes()).map((r) => r.name);
console.log('削除のあと:', names.includes('ふわとろオムライス') ? 'まだ残っている(おかしい)' : '消えた', `(${names.length}件)`);

// ---------- 6. 写真なしのレシピ、設定、さがす ----------
await clickText('.card', 'なすの揚げびたし');
await page.waitForSelector('.detail-name');
await shot('13-detail-no-photo');
await page.goto(url + '#/settings', { waitUntil: 'networkidle0' });
await shot('14-settings', true);
await page.goto(url + '#/search', { waitUntil: 'networkidle0' });
await shot('15-search');

// ---------- 7. 画像の文字を読む(段階5) ----------
// ためし用に作ったスクショ(レシピの文も ためし用)
const FONT = "font-family: 'Noto Sans JP', 'Yu Gothic UI', 'Meiryo', sans-serif;";
const instaHtml = `<body style="margin:0;background:#fff;color:#111;${FONT}font-size:15px;line-height:1.45">
  <div style="padding:10px 12px"><b>oishii_gohan_kitchen</b></div>
  <div style="height:330px;background:radial-gradient(circle at 30% 40%,#e9b97a,#a0522d 60%,#5a2e12)"></div>
  <div style="padding:8px 12px;font-size:22px;letter-spacing:12px">♡ ◯ ➤</div>
  <div style="padding:4px 12px 0"><b>oishii_gohan_kitchen</b> 【鶏むね肉の甘辛だれ】<br>しっとり やわらかで ごはんが進む！<br><br>【材料】2人分<br>鶏むね肉 1枚（300g）<br>片栗粉 大さじ1<br>しょうゆ 大さじ2<br>みりん 大さじ2<br>砂糖 小さじ2<br><br>【作り方】<br>①鶏むね肉を そぎ切りにして、片栗粉をまぶす。<br>②フライパンに油を熱して、両面を焼く。<br>③しょうゆ、みりん、砂糖を入れて、からめたら完成。<br><br><span style="color:#00376b">#鶏むね肉 #おうちごはん</span></div>
  </body>`;
const rows5 = [['鶏もも肉', '200g'], ['玉ねぎ', '1/2個'], ['卵', '3個'], ['ごはん', 'どんぶり2杯分'], ['だし汁', '150ml'], ['しょうゆ', '大さじ2'], ['みりん', '大さじ2']];
const steps5 = ['玉ねぎは うす切り、鶏もも肉は ひと口大に切る。', '鍋に だし汁と調味料を入れて にたて、玉ねぎと鶏肉を入れて 5分にる。', 'とき卵を まわし入れ、ふたをして 30秒で火を止める。', 'ごはんに のせて できあがり。'];
const longHtml = `<body style="margin:0;background:#fffaf3;color:#3b2a1a;${FONT}font-size:15px;line-height:1.6">
  <div style="background:#e8692c;color:#fff;padding:12px 14px;font-weight:bold">クックノート</div>
  <div style="height:420px;background:linear-gradient(160deg,#f6d27a,#d98b2b)"></div>
  <h1 style="font-size:22px;margin:14px">ふわとろ親子丼</h1>
  <h2 style="font-size:18px;margin:18px 14px 6px">材料（2人分）</h2>
  <div style="margin:0 14px">${rows5.map(([n, q]) => `<div style="display:flex;justify-content:space-between;border-bottom:1px dotted #c9b8a6;padding:6px 2px"><span>${n}</span><span>${q}</span></div>`).join('')}</div>
  <h2 style="font-size:18px;margin:18px 14px 6px">作り方</h2>
  <div style="margin:0 14px">${steps5.map((t, i) => `<p style="margin:10px 0">${i + 1}. ${t}</p>`).join('')}</div>
  <div style="height:1500px;background:linear-gradient(#fffaf3,#f3e6d6)"></div>
  </body>`;
const ocrMaker = await browser.newPage();
await ocrMaker.setViewport({ width: 412, height: 915, deviceScaleFactor: 2.625, isMobile: true });
const ocrInsta = join(outDir, 'test-ocr-insta.png');
await ocrMaker.setContent('<meta name="viewport" content="width=device-width,initial-scale=1">' + instaHtml, { waitUntil: 'load' });
await ocrMaker.screenshot({ path: ocrInsta });
const ocrLong = join(outDir, 'test-ocr-long.png');
await ocrMaker.setContent('<meta name="viewport" content="width=device-width,initial-scale=1">' + longHtml, { waitUntil: 'load' });
await ocrMaker.screenshot({ path: ocrLong, fullPage: true });
await ocrMaker.close();

// アプリが どこに 取りに行ったかを 調べる(よそのサイトに 行っていないか)
const requested = new Set();
const watchReq = (r) => requested.add(new URL(r.url()).origin);
page.on('request', watchReq);
const ocrCacheKeys = () =>
  page.evaluate(async () => {
    const name = (await caches.keys()).find((k) => k.startsWith('recipe-cho-ocr-'));
    if (!name) return [];
    return (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname.split('/').slice(-2).join('/'));
  });
const waitRead = async (label) => {
  const t = Date.now();
  await page.waitForSelector('.ocr-text, .ocr-panel .field-error', { timeout: 180000 });
  const err = await page.$('.ocr-panel .field-error');
  if (err) throw new Error(`${label}: ${await err.evaluate((e) => e.textContent)}`);
  console.log(`${label}: ${((Date.now() - t) / 1000).toFixed(1)}秒`);
};

// A. 記録の画像だけ入れて保存 → くわしい画面の「記録の画像から 文字を読む」→ 編集の画面で すぐ読む
await page.goto(url + '#/new', { waitUntil: 'networkidle0' });
console.log('sw.js が 動いている:', await page.evaluate(() => !!navigator.serviceWorker.controller));
await page.type('.input-big', 'テスト 甘辛だれ');
await (await page.$('input[type=file][multiple]')).uploadFile(ocrInsta);
await page.waitForFunction(() => document.querySelectorAll('.record-item').length === 1, { timeout: 20000 });
await page.evaluate(() => document.querySelector('.ocr-start').scrollIntoView({ block: 'center' }));
await shot('46-form-ocr-button');
await clickText('.action-bar .btn', '保存する');
await page.waitForSelector('.detail-name');
await page.evaluate(() => [...document.querySelectorAll('.video-fill .btn')].at(-1)?.scrollIntoView({ block: 'center' }));
await shot('47-detail-ocr-button');
await clickText('.video-fill .btn', '記録の画像から 文字を読む');
await page.waitForSelector('.ocr-panel');
await shot('48-ocr-busy');
await waitRead('文字を読んだ(はじめて。道具を受け取る)');
await shot('49-ocr-result');
console.log('読んだ文字:', JSON.stringify(await page.$eval('.ocr-text', (e) => e.value)));
console.log('料理名の候補の欄(料理名が 入っているので 出ない):', !!(await page.$('.ocr-name')));
console.log('入れる場所:', (await page.$$eval('.ocr-places .chip', (els) => els.map((e) => e.textContent + (e.getAttribute('aria-pressed') === 'true' ? '(えらんだ)' : '')))).join(' '));
await clickText('.ocr-buttons .btn', '入れる');
await page.waitForSelector('.ocr-note');
await shot('50-ocr-filled', true);
const filled5 = await fieldValues();
console.log('入った:', JSON.stringify({ 材料: filled5['材料（分量つき）'], 作り方: filled5['作り方'], お知らせ: await page.$eval('.ocr-note', (e) => e.textContent) }));
await clickText('.action-bar .btn', '保存する');
await page.waitForSelector('.detail-name');
console.log('道具の保存場所:', (await ocrCacheKeys()).join(', '));

// B. 2回目は 保存した道具で読む(電波なし)
await page.setOfflineMode(true);
await clickText('.action-bar .btn', '編集する');
await page.waitForSelector('.ocr-start');
await clickText('.ocr-start', '画像から文字を読む');
await waitRead('文字を読んだ(2回目・電波なし)');
await clickText('.ocr-buttons .btn', '入れない');
await page.setOfflineMode(false);
await clickText('.action-bar .btn', 'やめる');
await page.waitForSelector('.detail-name');

// C. 長いスクショを「共有」で受け取る → 新しく登録 → すぐ読む(切って読む)
const shareForm = async (files) => {
  await page.goto(url + '#/', { waitUntil: 'networkidle0' });
  await page.evaluate(() => {
    const f = document.createElement('form');
    f.id = 'share-form';
    f.method = 'POST';
    f.action = './share-target';
    f.enctype = 'multipart/form-data';
    f.innerHTML = '<input name="title"><input name="text"><input name="url"><input type="file" name="images" multiple>';
    document.body.append(f);
  });
  await (await page.$('#share-form input[type=file]')).uploadFile(...files);
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.evaluate(() => document.getElementById('share-form').submit())]);
  await page.waitForSelector('.share-images', { timeout: 15000 });
};
await shareForm([ocrLong]);
await shot('51-share-image');
console.log('共有のあとのアドレス:', page.url().replace(url, './'));
await clickText('.share-actions .btn', '新しいレシピとして登録');
await page.waitForSelector('.ocr-panel', { timeout: 30000 });
await waitRead('長いスクショを読んだ');
await shot('52-share-ocr-result');
const longText = await page.$eval('.ocr-text', (e) => e.value);
console.log('読んだ文字(長いスクショ):', JSON.stringify(longText));
console.log('料理名の候補:', await page.$eval('.ocr-name input', (e) => e.value));
await clickText('.ocr-buttons .btn', '入れる');
await page.waitForSelector('.ocr-note');
console.log('入った料理名:', await page.$eval('.input-big', (e) => e.value), '/ お知らせ:', await page.$eval('.ocr-note', (e) => e.textContent));
await page.$eval('.input-big', (e) => e.select());
await page.type('.input-big', 'テスト 親子丼');
await clickText('.action-bar .btn', '保存する');
await page.waitForSelector('.detail-name');
const oy5 = (await readRecipes()).find((r) => r.name === 'テスト 親子丼');
console.log('保存した:', JSON.stringify({ 材料: oy5.ingredientsText, 作り方: oy5.steps, 記録の画像: oy5.records.map((x) => x.image) }));

// D. 登録ずみのレシピに 画像を書き足す → 編集の画面で 足した画像だけ読む
await shareForm([ocrInsta]);
await clickText('.share-actions .btn', '登録ずみのレシピに書き足す');
await page.waitForSelector('.share .search-box input');
await page.type('.share .search-box input', 'テスト 親子丼');
await clickText('.share .row-name', 'テスト 親子丼');
await page.waitForSelector('.ocr-panel', { timeout: 30000 });
await waitRead('書き足した画像を読んだ');
console.log('書き足した画像の 読んだ文字(はじめ):', JSON.stringify((await page.$eval('.ocr-text', (e) => e.value)).slice(0, 40)));
await clickText('.ocr-buttons .btn', '入れない');
await clickText('.action-bar .btn', 'やめる');
const oy6 = (await readRecipes()).find((r) => r.name === 'テスト 親子丼');
console.log('書き足したあとの 記録の画像:', oy6.records.length, '枚');
page.off('request', watchReq);
console.log('取りに行った ところ:', [...requested].join(', '));

await browser.close();
if (problems.length) {
  console.log('--- 見つかった問題 ---');
  for (const p of problems) console.log(p);
} else console.log('画面のエラーは ありませんでした');
