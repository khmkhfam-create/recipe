// オフラインでも開けるようにする service worker。
// この元の形から、ビルドのときに dist/sw.js が作られる(版の番号と、ファイルの一覧が入る)。

const VERSION = '__VERSION__';
const CACHE = 'recipe-cho-' + VERSION;
const FILES = __FILES__;
// 文字を読む道具の置き場所と、それを しまう場所(アプリを新しくしても 消さない。道具の版がかわったら 入れかえる)
const OCR_DIR = '__OCR_DIR__';
const OCR_CACHE = 'recipe-cho-' + OCR_DIR.replace(/\//g, '-');
// 「共有」で受け取ったものを、アプリが開くまで 少しのあいだ しまっておく場所
const SHARE_CACHE = 'recipe-cho-share';
const KEEP = [CACHE, OCR_CACHE, SHARE_CACHE];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('recipe-cho-') && !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** ほかのアプリから「共有」で送られてきたもの(画像も)を しまって、アプリの「共有の画面」を開く */
async function receiveShare(req) {
  const form = await req.formData();
  const str = (k) => (typeof form.get(k) === 'string' ? form.get(k) : '');
  const files = form
    .getAll('images')
    .filter((f) => typeof f === 'object' && f && f.size > 0 && /^image\//.test(f.type))
    .slice(0, 20);
  const cache = await caches.open(SHARE_CACHE);
  for (const k of await cache.keys()) await cache.delete(k);
  await Promise.all(files.map((f, i) => cache.put(`./shared/${i}`, new Response(f, { headers: { 'Content-Type': f.type } }))));
  const meta = { title: str('title'), text: str('text'), url: str('url'), count: files.length };
  await cache.put('./shared/meta', new Response(JSON.stringify(meta), { headers: { 'Content-Type': 'application/json' } }));
  return Response.redirect(new URL('./?shared=1', self.registration.scope).href, 303);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.method === 'POST' && url.pathname.endsWith('/share-target')) {
    event.respondWith(receiveShare(req).catch(() => Response.redirect(new URL('./', self.registration.scope).href, 303)));
    return;
  }
  if (req.method !== 'GET') return;

  // 文字を読む道具:保存してあれば それを使い、なければ受け取って 道具の場所に保存する
  if (url.pathname.startsWith(new URL(OCR_DIR + '/', self.registration.scope).pathname)) {
    event.respondWith(
      caches.open(OCR_CACHE).then((cache) =>
        cache.match(req, { ignoreSearch: true }).then(
          (hit) =>
            hit ||
            fetch(req).then((res) => {
              if (res.ok && res.type === 'basic') cache.put(req, res.clone());
              return res;
            }),
        ),
      ),
    );
    return;
  }

  // ページを開くとき:電波がなくても すぐ開けるように、保存しておいた画面を先に使う
  if (req.mode === 'navigate') {
    event.respondWith(
      caches.open(CACHE).then((cache) =>
        cache.match('./').then((hit) => hit || fetch(req)),
      ),
    );
    return;
  }

  // そのほかのファイル:保存してあれば それを使い、なければ取りに行って保存する
  event.respondWith(
    caches.open(CACHE).then((cache) =>
      cache.match(req, { ignoreSearch: true }).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok && res.type === 'basic') cache.put(req, res.clone());
            return res;
          }),
      ),
    ),
  );
});
