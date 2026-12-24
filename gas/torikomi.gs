/**
 * おうちレシピ帖の「取りこみ係」(Google Apps Script)
 *
 * アプリから レシピのページの リンクを 受け取り、そのページ 1まい だけを 読んで、
 * 料理名・何人分・材料・作り方・写真 だけを アプリに 返します。
 * ・読むのは、利用規約で「自分で使うのは よい」と 読める サイトの、レシピの ページだけ
 * ・ページの中の「レシピの データ」(schema.org の Recipe)だけを 使う。ページの ほかの文は 返さない
 *   (クックパッドだけは、データの 写真が SNS 用の カードなので、ページの 料理の 写真の アドレスを 使う)
 * ・はじめて つないだ アプリの 合言葉を おぼえ、ほかの 合言葉の たのみは ことわる
 * ・Google に たのむ 許可は「ほかの サイトを 読む」(UrlFetchApp)だけ
 *
 * つかいかたは README の「レシピサイトから取りこむ」を 見てください。
 */

var FETCHER_VERSION = 2;

/** 読んでよい サイト(アプリの src/siteRecipe.ts の SITES と 同じにする) */
var SITES = [
  { host: 'www.kurashiru.com', name: 'クラシル', path: /^\/recipes\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/?$/ },
  { host: 'www.kyounoryouri.jp', name: 'みんなのきょうの料理', path: /^\/recipe\/\d+(_[^/]*)?\.html$/ },
  { host: 'www.lettuceclub.net', name: 'レタスクラブ', path: /^\/recipe\/dish\/\d+\/?$/ },
  { host: 'park.ajinomoto.co.jp', name: '味の素パーク', path: /^\/recipe\/card\/\d+\/?$/ },
  { host: 'www.kikkoman.co.jp', name: 'キッコーマン', path: /^\/homecook\/search\/recipe\/\d+\/?(index\.html)?$/ },
  { host: 'www.orangepage.net', name: 'オレンジページ', path: /^\/recipes\/(detail_)?\d+\/?$/ },
  { host: 'cookpad.com', name: 'クックパッド', path: /^\/jp\/recipes\/\d+\/?$/ },
];

var MAX_PAGE = 3 * 1024 * 1024;
var MAX_IMAGE = 2 * 1024 * 1024;

// ---------- アプリからの たのみ ----------

function doPost(e) {
  var out;
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    out = handle(req, PropertiesService.getScriptProperties());
  } catch (err) {
    out = { ok: false, error: 'server', detail: String((err && err.message) || err).slice(0, 200) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return ContentService.createTextOutput('おうちレシピ帖の 取りこみ係です。アプリから つかいます。');
}

/** アプリを つなぎなおすとき(スマホを かえた など)に、エディタで 1回 動かす */
function forgetKey() {
  PropertiesService.getScriptProperties().deleteProperty('APP_KEY');
}

function handle(req, props) {
  var key = typeof req.key === 'string' ? req.key : '';
  if (!/^[A-Za-z0-9_-]{32,64}$/.test(key)) return { ok: false, error: 'key' };
  var saved = props.getProperty('APP_KEY');
  if (!saved) {
    // はじめて つないだ アプリの 合言葉を おぼえる
    props.setProperty('APP_KEY', key);
    saved = key;
  }
  if (key !== saved) return { ok: false, error: 'key' };
  if (req.ping) return { ok: true, version: FETCHER_VERSION, sites: SITES.map(function (s) { return s.name; }) };

  var url = checkUrl(String(req.url || ''));
  if (!url) return { ok: false, error: 'site' };
  var page = fetchPage(url);
  if (page.error) return { ok: false, error: page.error, status: page.status };
  var recipe = findRecipe(page.html);
  if (!recipe) return { ok: false, error: 'norecipe' };
  var photo = sitePhoto(page.url, page.html) || recipe.imageUrl;
  if (photo) {
    var img = fetchImage(resolveUrl(page.url, photo));
    if (img) recipe.image = img;
  }
  delete recipe.imageUrl;
  return { ok: true, version: FETCHER_VERSION, site: siteOf(page.url).name, url: page.url, recipe: recipe };
}

// ---------- ページを読む ----------

function fetchPage(url) {
  for (var i = 0; i < 4; i++) {
    var res = UrlFetchApp.fetch(url, {
      followRedirects: false,
      muteHttpExceptions: true,
      headers: { 'Accept-Language': 'ja,en;q=0.5' },
    });
    var code = res.getResponseCode();
    if (code >= 300 && code < 400) {
      var loc = header(res.getHeaders(), 'location');
      var next = loc ? checkUrl(resolveUrl(url, loc)) : null;
      if (!next) return { error: 'site' };
      url = next;
      continue;
    }
    if (code === 404 || code === 410) return { error: 'notfound', status: code };
    if (code !== 200) return { error: 'fetch', status: code };
    var bytes = res.getContent();
    if (bytes.length > MAX_PAGE) return { error: 'fetch', status: 413 };
    var m = /charset=([\w-]+)/i.exec(header(res.getHeaders(), 'content-type') || '');
    return { html: res.getContentText(m ? m[1] : 'UTF-8'), url: url };
  }
  return { error: 'fetch' };
}

function fetchImage(url) {
  if (!/^https:\/\//.test(url)) return null;
  try {
    var res = UrlFetchApp.fetch(url, { followRedirects: true, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return null;
    var type = String(header(res.getHeaders(), 'content-type') || '').split(';')[0].trim().toLowerCase();
    if (!/^image\/(jpeg|png|webp|gif)$/.test(type)) return null;
    var bytes = res.getContent();
    if (bytes.length > MAX_IMAGE) return null;
    return { type: type, data: Utilities.base64Encode(bytes) };
  } catch (e) {
    return null; // 写真が取れなくても、文は 返す
  }
}

/** サイトの データの 写真が 料理の 写真でない ときの、ページの 料理の 写真 */
function sitePhoto(url, html) {
  var site = siteOf(url);
  if (!site || site.host !== 'cookpad.com') return '';
  var at = html.indexOf('id="recipe_image"');
  if (at < 0) return '';
  var re = /https:\/\/img-global-jp\.cpcdn\.com\/recipes\/[0-9a-z]+\/(\d+)x\d+[^\/\s"']*\/[^\s"',<>]+?\.jpg/g;
  var block = html.slice(at, at + 6000);
  var best = '';
  var bestGap = Infinity;
  var m;
  while ((m = re.exec(block))) {
    var gap = Math.abs(Number(m[1]) - 480);
    if (gap < bestGap) {
      best = m[0];
      bestGap = gap;
    }
  }
  return best;
}

function header(headers, name) {
  for (var k in headers) if (k.toLowerCase() === name) return String(headers[k]);
  return '';
}

// ---------- リンクを たしかめる(テストで 使うので、Google の 道具を 使わない) ----------

function splitUrl(url) {
  var m = /^https:\/\/([^/?#:@]+)(\/[^?#]*)?(\?[^#]*)?(#.*)?$/i.exec(url);
  return m ? { host: m[1].toLowerCase(), path: m[2] || '/' } : null;
}

function siteOf(url) {
  var u = splitUrl(url);
  if (!u) return null;
  for (var i = 0; i < SITES.length; i++) if (SITES[i].host === u.host && SITES[i].path.test(u.path)) return SITES[i];
  return null;
}

/** 読んでよい レシピの ページなら、? や # を とった リンクを 返す */
function checkUrl(url) {
  var u = splitUrl(url);
  if (!u || !siteOf(url)) return null;
  return 'https://' + u.host + u.path;
}

function resolveUrl(base, ref) {
  ref = String(ref).trim();
  if (/^https?:\/\//i.test(ref)) return ref;
  var m = /^(https?:\/\/[^/]+)(\/[^?#]*)?/i.exec(base);
  if (!m) return ref;
  if (ref.indexOf('//') === 0) return 'https:' + ref;
  if (ref.charAt(0) === '/') return m[1] + ref;
  var dir = (m[2] || '/').replace(/[^/]*$/, '');
  return m[1] + dir + ref;
}

// ---------- ページの中の レシピの データを 取りだす ----------

function findRecipe(html) {
  var re = /<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  var m;
  while ((m = re.exec(html))) {
    var data;
    try {
      data = JSON.parse(m[1].trim());
    } catch (e) {
      continue;
    }
    var r = pickRecipe(data, 0);
    if (r) return toRecipe(r);
  }
  return null;
}

function pickRecipe(x, depth) {
  if (!x || typeof x !== 'object' || depth > 5) return null;
  if (Array.isArray(x)) {
    for (var i = 0; i < x.length; i++) {
      var r = pickRecipe(x[i], depth + 1);
      if (r) return r;
    }
    return null;
  }
  var t = x['@type'];
  if (t === 'Recipe' || (Array.isArray(t) && t.indexOf('Recipe') >= 0)) return x;
  return pickRecipe(x['@graph'], depth + 1) || pickRecipe(x.mainEntity, depth + 1);
}

function toRecipe(r) {
  var ingredients = list(r.recipeIngredient || r.ingredients).map(cleanIngredient).filter(Boolean).slice(0, 100);
  var steps = [];
  addSteps(r.recipeInstructions, steps, 0);
  steps = steps.map(cleanStep).filter(Boolean).slice(0, 60);
  return {
    name: cleanText(r.name).slice(0, 100),
    yield: cleanYield(r.recipeYield),
    ingredients: ingredients,
    steps: steps,
    imageUrl: imageUrl(r.image),
  };
}

function list(x) {
  if (x === undefined || x === null) return [];
  return Array.isArray(x) ? x : [x];
}

function addSteps(x, out, depth) {
  if (x === undefined || x === null || depth > 4) return;
  if (typeof x === 'string') {
    // 1つの文に まとめて 書いてある サイトは、行で 分ける
    x.split(/\r?\n|<br\s*\/?>/i).forEach(function (s) { out.push(s); });
    return;
  }
  if (Array.isArray(x)) {
    x.forEach(function (y) { addSteps(y, out, depth + 1); });
    return;
  }
  if (typeof x === 'object') {
    if (x.itemListElement) {
      if (x.name) out.push('【' + cleanText(x.name) + '】');
      addSteps(x.itemListElement, out, depth + 1);
    } else if (x.text !== undefined) out.push(String(x.text));
    else if (x.name !== undefined) out.push(String(x.name));
  }
}

function imageUrl(x) {
  if (!x) return '';
  if (typeof x === 'string') return x;
  if (Array.isArray(x)) return x.length ? imageUrl(x[0]) : '';
  return typeof x.url === 'string' ? x.url : typeof x.contentUrl === 'string' ? x.contentUrl : '';
}

var ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

function cleanText(s) {
  if (s === undefined || s === null) return '';
  return String(s)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\*\*([^*]+)\*\*/g, '$1') // 「**2**」のような 太字の しるし
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+|#39);/gi, function (all, e) {
      if (e.charAt(0) === '#') {
        var n = e.charAt(1).toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
      }
      return Object.prototype.hasOwnProperty.call(ENTITIES, e.toLowerCase()) ? ENTITIES[e.toLowerCase()] : all;
    })
    .replace(/[\s\u3000]+/g, ' ')
    .trim();
}

function cleanIngredient(s) {
  return cleanText(s)
    .replace(/^[・･●○◆◇■□]\s*/, '')
    .replace(/\s*[…‥]+\s*/g, ' ')
    .slice(0, 200);
}

function cleanStep(s) {
  return cleanText(s)
    .replace(/^(\(|（)?[0-9０-９]{1,2}(\)|）|\.|．|、|:|：)\s*/, '')
    .replace(/^[①-⑳]\s*/, '')
    .slice(0, 1000);
}

function cleanYield(y) {
  var cand = list(y).map(function (v) { return cleanText(v); }).filter(Boolean);
  if (!cand.length) return '';
  // 「1」と「1人前」が ならぶときは、ことばの ついたほうを とる
  cand.sort(function (a, b) { return Number(/^\d+$/.test(a)) - Number(/^\d+$/.test(b)) || b.length - a.length; });
  var t = cand[0].replace(/\s*\(servings?\)|\s*servings?/i, '人分');
  if (/^\d+$/.test(t)) t += '人分';
  return t.slice(0, 30);
}
