// 段階5のためし: レシピのスクショに似た画像を作って、Tesseract.js で どのくらい読めるかを調べる。
// つかいかた: node scripts/ocr-trial.mjs
// 画像と結果は screenshots/ocr-trial/ に入る(公開しない)。レシピの文は ためし用に作ったもの。

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import { createWorker } from 'tesseract.js';

const outDir = resolve('screenshots/ocr-trial');
mkdirSync(outDir, { recursive: true });

const candidates = [
  process.env.CHROME_PATH,
  process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);
const executablePath = candidates.find((p) => existsSync(p));

const FONT = `font-family: 'Noto Sans JP', 'Yu Gothic UI', 'Meiryo', sans-serif;`;

// ---------- ためしの画像 ----------
const chicken = {
  ing: ['鶏むね肉 1枚（300g）', '片栗粉 大さじ1', 'しょうゆ 大さじ2', 'みりん 大さじ2', '砂糖 小さじ2', 'サラダ油 大さじ1'],
  steps: ['①鶏むね肉を そぎ切りにして、片栗粉をまぶす。', '②フライパンに油を熱して、両面を焼く。', '③しょうゆ、みりん、砂糖を入れて、からめたら完成。'],
};
const insta = (dark) => {
  const fg = dark ? '#f2f2f2' : '#111';
  const bg = dark ? '#000' : '#fff';
  const sub = dark ? '#a8a8a8' : '#737373';
  return `<body style="margin:0;background:${bg};color:${fg};${FONT}font-size:15px;line-height:1.45">
  <div style="display:flex;align-items:center;gap:10px;padding:10px 12px"><div style="width:32px;height:32px;border-radius:50%;background:linear-gradient(45deg,#f9a03f,#d62976)"></div><b>oishii_gohan_kitchen</b><span style="margin-left:auto">•••</span></div>
  <div style="height:330px;background:radial-gradient(circle at 30% 40%,#e9b97a,#a0522d 60%,#5a2e12)"></div>
  <div style="padding:8px 12px;font-size:22px;letter-spacing:12px">♡ ◯ ➤</div>
  <div style="padding:0 12px"><b>いいね！1,234件</b></div>
  <div style="padding:4px 12px 0"><b>oishii_gohan_kitchen</b> 【鶏むね肉の甘辛だれ】<br>しっとり やわらかで ごはんが進む！🍚<br><br>【材料】2人分<br>${chicken.ing.join('<br>')}<br><br>【作り方】<br>${chicken.steps.join('<br>')}<br><br><span style="color:${dark ? '#e0f1ff' : '#00376b'}">#鶏むね肉 #節約レシピ #おうちごはん</span></div>
  <div style="padding:6px 12px;color:${sub};font-size:13px">コメント56件をすべて見る</div>
  </body>`;
};

const oyako = {
  ing: [['鶏もも肉', '200g'], ['玉ねぎ', '1/2個'], ['卵', '3個'], ['ごはん', 'どんぶり2杯分'], ['●だし汁', '150ml'], ['●しょうゆ', '大さじ2'], ['●みりん', '大さじ2'], ['●砂糖', '小さじ1']],
  steps: ['玉ねぎは うす切り、鶏もも肉は ひと口大に切る。', '鍋に●を入れて にたて、玉ねぎと鶏肉を入れて 5分にる。', 'とき卵を まわし入れ、ふたをして 30秒で火を止める。', 'ごはんに のせて できあがり。'],
};
const extraSteps = ['三つ葉を のせると 香りがよくなります。', '卵は 2回に分けて入れると、ふわとろに なります。', 'あまったら 冷蔵庫で 2日ほど 保存できます。'];
const site = (long) => `<body style="margin:0;background:#fffaf3;color:#3b2a1a;${FONT}font-size:15px;line-height:1.6">
  <div style="background:#e8692c;color:#fff;padding:12px 14px;font-weight:bold">クックノート</div>
  <div style="height:220px;background:linear-gradient(160deg,#f6d27a,#d98b2b)"></div>
  <h1 style="font-size:22px;margin:14px">ふわとろ親子丼</h1>
  <div style="margin:0 14px;color:#8a7a6a;font-size:13px">調理時間 15分 ／ 2人分</div>
  <h2 style="font-size:18px;margin:18px 14px 6px;border-left:5px solid #e8692c;padding-left:8px">材料（2人分）</h2>
  <div style="margin:0 14px">${oyako.ing.map(([n, q]) => `<div style="display:flex;justify-content:space-between;border-bottom:1px dotted #c9b8a6;padding:6px 2px"><span>${n}</span><span>${q}</span></div>`).join('')}</div>
  <h2 style="font-size:18px;margin:18px 14px 6px;border-left:5px solid #e8692c;padding-left:8px">作り方</h2>
  <div style="margin:0 14px">${oyako.steps.map((s, i) => `<div style="display:flex;gap:10px;padding:8px 0"><span style="flex:none;width:24px;height:24px;border-radius:50%;background:#e8692c;color:#fff;text-align:center;line-height:24px;font-weight:bold">${i + 1}</span><span>${s}</span></div>`).join('')}</div>
  ${long ? `<h2 style="font-size:18px;margin:18px 14px 6px;border-left:5px solid #e8692c;padding-left:8px">コツ・ポイント</h2><div style="margin:0 14px 30px">${extraSteps.map((s) => `<p style="margin:6px 0">${s}</p>`).join('')}</div><div style="height:900px;background:linear-gradient(#fffaf3,#f3e6d6)"></div>` : ''}
  </body>`;

const cabbage = ['キャベツ 1/4個', 'ごま油 大さじ1', '鶏ガラスープの素 小さじ1', '塩 少々', 'いりごま 適量', 'ちぎって レンジ600Wで 2分！'];
const story = `<body style="margin:0;height:915px;overflow:hidden;${FONT}
  background: radial-gradient(circle at 20% 25%, #7fb069 0 12%, transparent 30%), radial-gradient(circle at 75% 60%, #e6aa68 0 15%, transparent 35%), radial-gradient(circle at 40% 85%, #ca3c25 0 10%, transparent 28%), linear-gradient(135deg, #556b2f, #c2b280 50%, #8b5a2b)">
  <canvas id="n" width="412" height="915" style="position:absolute;inset:0;opacity:.12"></canvas>
  <div style="position:absolute;top:200px;left:0;right:0;text-align:center;color:#fff;font-weight:900;font-size:24px;line-height:1.7;-webkit-text-stroke:1.2px #000;paint-order:stroke fill;text-shadow:0 1px 3px rgba(0,0,0,.6)">
  ズボラ😋 やみつきキャベツ<br><span style="font-size:20px">${cabbage.join('<br>')}</span></div>
  <script>const c=document.getElementById('n').getContext('2d');const d=c.createImageData(412,915);for(let i=0;i<d.data.length;i+=4){const v=Math.random()*255;d.data[i]=d.data[i+1]=d.data[i+2]=v;d.data[i+3]=255}c.putImageData(d,0,0)</script>
  </body>`;

const cases = [
  { id: 'A', name: 'インスタ風（白）', html: insta(false), truth: ['鶏むね肉の甘辛だれ', ...chicken.ing, ...chicken.steps] },
  { id: 'B', name: 'インスタ風（黒）', html: insta(true), truth: ['鶏むね肉の甘辛だれ', ...chicken.ing, ...chicken.steps] },
  { id: 'C', name: 'レシピサイト風', html: site(false), truth: ['ふわとろ親子丼', ...oyako.ing.map(([n, q]) => n + q), ...oyako.steps] },
  { id: 'D', name: '写真の上の文字', html: story, truth: ['やみつきキャベツ', ...cabbage] },
  { id: 'E', name: '長いスクショ', html: site(true), full: true, truth: ['ふわとろ親子丼', ...oyako.ing.map(([n, q]) => n + q), ...oyako.steps, ...extraSteps] },
];

// ---------- 画像を作る(そのままと、白黒にして 黒い画面は 白黒を反転したもの) ----------
const browser = await puppeteer.launch({ executablePath, headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 412, height: 915, deviceScaleFactor: 2.625, isMobile: true });
for (const c of cases) {
  await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1">' + c.html, { waitUntil: 'load' });
  c.raw = Buffer.from(await page.screenshot({ type: 'png', fullPage: !!c.full }));
  writeFileSync(join(outDir, `${c.id}-raw.png`), c.raw);
  const prepped = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const cv = document.createElement('canvas');
    cv.width = img.width;
    cv.height = img.height;
    const x = cv.getContext('2d');
    x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, cv.width, cv.height);
    const a = d.data;
    let sum = 0;
    for (let i = 0; i < a.length; i += 4) sum += 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2];
    const dark = sum / (a.length / 4) < 128;
    for (let i = 0; i < a.length; i += 4) {
      const g = 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2];
      a[i] = a[i + 1] = a[i + 2] = dark ? 255 - g : g;
    }
    x.putImageData(d, 0, 0);
    const jpeg = await new Promise((res) => {
      const c2 = document.createElement('canvas');
      c2.width = img.width;
      c2.height = img.height;
      c2.getContext('2d').drawImage(img, 0, 0);
      res(c2.toDataURL('image/jpeg', 0.85));
    });
    return { url: cv.toDataURL('image/png'), jpeg, dark, w: cv.width, h: cv.height };
  }, c.raw.toString('base64'));
  c.jpeg = Buffer.from(prepped.jpeg.split(',')[1], 'base64');
  c.prep = Buffer.from(prepped.url.split(',')[1], 'base64');
  c.size = `${prepped.w}×${prepped.h}`;
  c.dark = prepped.dark;
  writeFileSync(join(outDir, `${c.id}-prep.png`), c.prep);
}
await browser.close();

// ---------- 読む ----------
const norm = (s) => s.normalize('NFKC').replace(/\s+/g, '');
// 日本語の文字のあいだに入る すき間をとる
const tidy = (s) => s.replace(/(?<=[^\x00-\x7F])[ \t]+(?=[^\x00-\x7F])/g, '').replace(/(?<=[^\x00-\x7F])[ \t]+(?=[0-9])|(?<=[0-9])[ \t]+(?=[^\x00-\x7F])/g, '');
// 文のどこかに いちばん近い形で入っているか(はじめと終わりは自由)
const nearest = (t, text) => {
  const m = t.length;
  const n = text.length;
  let prev = new Array(n + 1).fill(0);
  for (let i = 1; i <= m; i++) {
    const cur = new Array(n + 1);
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (t[i - 1] === text[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return Math.min(...prev);
};

const t0 = Date.now();
const worker = await createWorker('jpn', 1, {
  langPath: resolve('node_modules/@tesseract.js-data/jpn/4.0.0_best_int'),
  gzip: true,
  cacheMethod: 'none',
});
console.log(`準備: ${((Date.now() - t0) / 1000).toFixed(1)}秒`);

const report = [];
for (const c of cases) {
  for (const kind of process.env.KINDS ? process.env.KINDS.split(',') : ['raw', 'prep']) {
    const s = Date.now();
    const { data } = await worker.recognize(c[kind]);
    const sec = (Date.now() - s) / 1000;
    const text = tidy(data.text);
    writeFileSync(join(outDir, `${c.id}-${kind}.txt`), text);
    const flat = norm(text);
    let total = 0;
    let wrong = 0;
    let perfect = 0;
    const bad = [];
    for (const line of c.truth) {
      const t = norm(line);
      const d = Math.min(nearest(t, flat), t.length);
      total += t.length;
      wrong += d;
      if (d === 0) perfect++;
      else bad.push(`${line}（${d}文字ちがう）`);
    }
    const acc = ((1 - wrong / total) * 100).toFixed(1);
    report.push({ id: c.id, name: c.name, kind, size: c.size, sec: sec.toFixed(1), acc, perfect: `${perfect}/${c.truth.length}`, bad });
    console.log(`${c.id} ${c.name} ${({ raw: 'そのまま', prep: '白黒', jpeg: 'JPEG' })[kind]} ${c.size}: 正しい文字 ${acc}% / 全部合った行 ${perfect}/${c.truth.length} / ${sec.toFixed(1)}秒`);
  }
}
await worker.terminate();
writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2));
