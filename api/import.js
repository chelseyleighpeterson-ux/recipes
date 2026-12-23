// Reads a recipe from a TikTok / Instagram / Facebook / recipe-site link.
// Runs on Vercel. Only signed-in users of your Supabase project can use it.
const SB_URL = process.env.SUPABASE_URL || 'https://rkvjrnvntcsipeergadc.supabase.co';
const SB_KEY = process.env.SUPABASE_ANON_KEY || 'sb_publishable_BHtdc0wfc7dE9ymVqWK0SA_n4apcg2D';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const CATS = ['breakfast', 'lunch', 'snack', 'dessert', 'dinner'];

const decode = s => String(s || '')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

function safeUrl(u) {
  try {
    const x = new URL(u);
    if (x.protocol !== 'https:') return null;
    const h = x.hostname.toLowerCase();
    if (!h.includes('.') || h === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(':') || h.endsWith('.local') || h.endsWith('.internal')) return null;
    return x.href;
  } catch (e) { return null; }
}
async function get(url, ms = 9000, accept = 'text/html,application/json;q=0.9,*/*;q=0.8') {
  return fetch(url, { headers: { 'user-agent': UA, accept, 'accept-language': 'en-US,en;q=0.9' }, redirect: 'follow', signal: AbortSignal.timeout(ms) });
}
const getText = async (url, ms) => { try { const r = await get(url, ms); return r.ok ? await r.text() : ''; } catch (e) { return ''; } };

function meta(html, key) {
  const a = new RegExp('<meta[^>]+(?:property|name)=["\']' + key + '["\'][^>]*content=["\']([^"\']*)["\']', 'i').exec(html);
  if (a) return decode(a[1]);
  const b = new RegExp('<meta[^>]+content=["\']([^"\']*)["\'][^>]*(?:property|name)=["\']' + key + '["\']', 'i').exec(html);
  return b ? decode(b[1]) : '';
}
function findRecipeNode(n) {
  if (!n || typeof n !== 'object') return null;
  if (Array.isArray(n)) { for (const x of n) { const r = findRecipeNode(x); if (r) return r; } return null; }
  const t = n['@type'];
  if (t === 'Recipe' || (Array.isArray(t) && t.includes('Recipe'))) return n;
  if (n['@graph']) return findRecipeNode(n['@graph']);
  return null;
}
function stepsFrom(x) {
  if (!x) return [];
  if (typeof x === 'string') return x.split(/\r?\n/).map(s => decode(s).trim()).filter(Boolean);
  if (Array.isArray(x)) return x.flatMap(stepsFrom);
  if (x.itemListElement) return stepsFrom(x.itemListElement);
  return x.text ? [decode(x.text).trim()] : x.name ? [decode(x.name).trim()] : [];
}
function fromLdJson(html) {
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    try {
      const r = findRecipeNode(JSON.parse(m[1].trim()));
      if (!r) continue;
      let img = r.image; if (Array.isArray(img)) img = img[0]; if (img && typeof img === 'object') img = img.url;
      const y = Array.isArray(r.recipeYield) ? r.recipeYield[0] : r.recipeYield;
      return {
        title: decode(r.name || ''), servings: y ? String(y).replace(/\s*servings?/i, '').trim() : '',
        ingredients: (r.recipeIngredient || []).map(s => decode(s).trim()).filter(Boolean),
        steps: stepsFrom(r.recipeInstructions), image: typeof img === 'string' ? img : '',
        category: String(Array.isArray(r.recipeCategory) ? r.recipeCategory[0] : r.recipeCategory || '')
      };
    } catch (e) { /* next block */ }
  }
  return null;
}

function guessCategory(text) {
  const t = text.toLowerCase();
  const has = re => re.test(t);
  if (has(/\b(cake|cookie|cookies|brownie|brownies|cupcake|ice cream|dessert|pudding|cheesecake|pie|tart|truffle|fudge|mousse|cinnamon roll|donut|doughnut|chocolate chip)\b/)) return 'dessert';
  if (has(/\b(pancake|pancakes|waffle|waffles|oats|oatmeal|granola|omelette|omelet|french toast|breakfast|smoothie bowl|porridge)\b/)) return 'breakfast';
  if (has(/\b(snack|dip|energy balls|bites|popcorn|chips|hummus|muffin|muffins)\b/)) return 'snack';
  if (has(/\b(sandwich|wrap|salad|lunch|soup|toastie|burrito bowl)\b/)) return 'lunch';
  if (has(/\b(dinner|pasta|curry|chicken|beef|steak|lasagne|lasagna|stew|rice|salmon|roast|pizza|tacos|stir fry|casserole)\b/)) return 'dinner';
  return '';
}
function heuristic(raw) {
  let text = String(raw || '').replace(/\r/g, '');
  text = text.replace(/#[\p{L}\p{N}_]+/gu, ' ');
  text = text.replace(/\b(ingredients?|you(?:'|’)ll need|what you(?:'|’)ll need|you will need|method|instructions?|directions?|steps?|preparation|how to make(?: it)?)\s*[:\-–—]/gi, '\n$1:\n');
  const lines = text.split('\n').map(s => s.replace(/^[\s\u2022*\-–—•▪️✔️✅]+/, '').trim()).filter(Boolean);
  const ING = /^(ingredients?|you(?:'|’)ll need|what you(?:'|’)ll need|you will need)\s*:?$/i;
  const STP = /^(method|instructions?|directions?|steps?|preparation|how to make(?: it)?)\s*:?$/i;
  let mode = 'head', head = [], ing = [], stp = [];
  for (const l of lines) {
    if (ING.test(l)) { mode = 'ing'; continue; }
    if (STP.test(l)) { mode = 'stp'; continue; }
    (mode === 'ing' ? ing : mode === 'stp' ? stp : head).push(l);
  }
  if (ing.length === 1 && (ing[0].match(/,/g) || []).length >= 2) ing = ing[0].split(/\s*,\s*/).filter(Boolean);
  if (stp.length === 1) stp = stp[0].split(/(?<=[.!?])\s+(?=[A-Z0-9])/).map(s => s.trim()).filter(Boolean);
  const first = (head[0] || '').replace(/\s+/g, ' ');
  const title = first.split(/[.!|\n]/)[0].replace(/\s*serves?\s*\d.*$/i, '').slice(0, 70).trim();
  const sv = /serv(?:es|ing|ings)\s*[:\-]?\s*(\d+(?:\s*[-–]\s*\d+)?)/i.exec(raw) || /makes\s+(\d+)/i.exec(raw);
  return { title, servings: sv ? sv[1].replace(/\s+/g, '') : '', ingredients: ing, steps: stp, category: guessCategory(raw || '') };
}

const hasAi = () => !!(process.env.GEMINI_API_KEY || process.env.ANTHROPIC_API_KEY);

function buildPrompt({ text, url, hasMedia, hasVideo }) {
  return [
    'You are reading a recipe that someone saved from social media or a website.',
    text ? 'Text found with the post (caption, title or page text):\n"""\n' + text.slice(0, 15000) + '\n"""' : 'No text was found.',
    hasMedia ? 'Photos or screenshots are attached. Read any recipe text in them.' : '',
    hasVideo ? 'A video is attached. Listen to what is said and read any text shown on screen, and use both to write down the recipe.' : '',
    url ? 'Link (context only): ' + url : '',
    '',
    'Reply with only one JSON object in exactly this shape:',
    '{"title": string, "category": "breakfast"|"lunch"|"snack"|"dessert"|"dinner", "servings": string, "ingredients": [string], "steps": [string], "notes": string}',
    'Rules: use only what is shown or said and never invent amounts. Keep the original units. One ingredient per item, with its amount.',
    'When ingredients are grouped (for example the dough and the icing) add a heading item that ends with a colon, such as "For the dough:".',
    'Steps are in order, one per item, without numbers. Put tips or extra info in notes. If there is no recipe, return empty arrays and an empty title.',
    'Pick the category that fits best.'
  ].filter(Boolean).join('\n');
}
function parseJsonLoose(t) {
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < 0) throw new Error('ai json');
  return JSON.parse(t.slice(a, b + 1));
}
async function aiParse({ text, images, pdfs, video, url }) {
  const parsedImgs = [];
  for (const d of images) {
    const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/.exec(d || '');
    if (m) parsedImgs.push({ mime: m[1], data: m[2] });
  }
  const parsedPdfs = (pdfs || []).map(d => /^data:application\/pdf;base64,(.+)$/.exec(d || '')).filter(Boolean).map(m => m[1]);
  const prompt = buildPrompt({ text, url, hasMedia: parsedImgs.length > 0 || parsedPdfs.length > 0, hasVideo: !!video });

  if (process.env.GEMINI_API_KEY) {
    const parts = [{ text: prompt }];
    for (const i of parsedImgs) parts.push({ inline_data: { mime_type: i.mime, data: i.data } });
    for (const p of parsedPdfs) parts.push({ inline_data: { mime_type: 'application/pdf', data: p } });
    if (video) parts.push({ inline_data: { mime_type: 'video/mp4', data: video } });
    const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
      method: 'POST',
      headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json', temperature: 0.1 } }),
      signal: AbortSignal.timeout(90000)
    });
    if (!r.ok) throw new Error('gemini ' + r.status);
    const j = await r.json();
    const t = ((j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || []).map(p => p.text || '').join('');
    return parseJsonLoose(t);
  }

  const content = parsedImgs.map(i => ({ type: 'image', source: { type: 'base64', media_type: i.mime, data: i.data } }));
  for (const p of parsedPdfs) content.unshift({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: p } });
  content.push({ type: 'text', text: prompt });
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5', max_tokens: 2500, messages: [{ role: 'user', content }] }),
    signal: AbortSignal.timeout(60000)
  });
  if (!r.ok) throw new Error('claude ' + r.status);
  const j = await r.json();
  return parseJsonLoose((j.content || []).map(c => c.text || '').join(''));
}

// Best effort: fetch the video file so the AI can watch and listen (TikTok only, short videos only)
async function getVideo(canon, tries) {
  try {
    const r = await get('https://www.tikwm.com/api/?url=' + encodeURIComponent(canon), 12000, 'application/json');
    tries.push('video info ' + r.status);
    if (!r.ok) return null;
    const j = await r.json();
    const d = j && j.data;
    const link = d && (d.play || d.wmplay || d.hdplay);
    if (!link) return null;
    const v = await get(safeUrl(link) || '', 30000, 'video/*');
    tries.push('video file ' + v.status);
    if (!v.ok) return null;
    const len = Number(v.headers.get('content-length') || 0);
    if (len > 18_000_000) { tries.push('video too big'); return null; }
    const buf = Buffer.from(await v.arrayBuffer());
    if (buf.length > 18_000_000) { tries.push('video too big'); return null; }
    return buf.toString('base64');
  } catch (e) { tries.push('video failed'); return null; }
}

async function coverFrom(url) {
  const u = safeUrl(url);
  if (!u) return '';
  try {
    const r = await get(u, 9000, 'image/*');
    if (!r.ok) return '';
    const type = (r.headers.get('content-type') || '').split(';')[0];
    if (!/^image\/(jpeg|png|webp)$/.test(type)) return '';
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 2_500_000) return '';
    return 'data:' + type + ';base64,' + buf.toString('base64');
  } catch (e) { return ''; }
}

async function whoIs(token) {
  try {
    const r = await fetch(SB_URL + '/auth/v1/user', { headers: { apikey: SB_KEY, authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(8000) });
    return r.ok;
  } catch (e) { return false; }
}

async function gather(url) {
  const out = { platform: '', text: '', image: '', ld: null, tries: [] };
  let host = '';
  try { host = new URL(url).hostname.replace(/^www\./, ''); } catch (e) { /* ignore */ }
  if (/(^|\.)tiktok\.com$/.test(host)) {
    out.platform = 'TikTok';
    let canon = url;
    try {
      // short links (vm.tiktok.com/...) must be turned into the full video address first
      if (!/\/video\/\d+/.test(url)) {
        const r0 = await get(url, 9000);
        out.tries.push('open link ' + r0.status);
        if (/\/video\/\d+/.test(r0.url)) canon = r0.url;
      }
      const cu = new URL(canon); cu.search = ''; canon = cu.href;
    } catch (e) { out.tries.push('open link failed'); }
    out.canon = canon;
    try {
      const r = await get('https://www.tiktok.com/oembed?url=' + encodeURIComponent(canon), 9000, 'application/json');
      out.tries.push('oembed ' + r.status);
      if (r.ok) { const j = await r.json(); out.text = decode(j.title || ''); out.image = j.thumbnail_url || ''; }
    } catch (e) { out.tries.push('oembed failed'); }
    if (!out.text) {
      try {
        const r = await get(canon, 10000);
        out.tries.push('page ' + r.status);
        const html = r.ok ? await r.text() : '';
        const m = /<script[^>]+id=["']__UNIVERSAL_DATA_FOR_REHYDRATION__["'][^>]*>([\s\S]*?)<\/script>/.exec(html);
        if (m) {
          try {
            const it = JSON.parse(m[1])['__DEFAULT_SCOPE__']['webapp.video-detail'].itemInfo.itemStruct;
            out.text = decode(it.desc || '');
            out.image = out.image || (it.video && (it.video.originCover || it.video.cover)) || '';
          } catch (e) {
            const d = /"desc":"((?:[^"\\]|\\.)*)"/.exec(m[1]);
            if (d) { try { out.text = JSON.parse('"' + d[1] + '"'); } catch (e2) { /* ignore */ } }
          }
        }
        if (!out.text && html) { out.text = meta(html, 'og:description') || meta(html, 'description'); out.image = out.image || meta(html, 'og:image'); }
      } catch (e) { out.tries.push('page failed'); }
    }
    if (!out.text) {
      try {
        const r = await get('https://www.tikwm.com/api/?url=' + encodeURIComponent(canon), 12000, 'application/json');
        out.tries.push('backup ' + r.status);
        if (r.ok) { const j = await r.json(); const d = j && j.data; if (d) { out.text = decode(d.title || ''); out.image = out.image || d.cover || d.origin_cover || ''; } }
      } catch (e) { out.tries.push('backup failed'); }
    }
  } else if (/(^|\.)instagram\.com$/.test(host)) out.platform = 'Instagram';
  else if (/(^|\.)(facebook\.com|fb\.watch|fb\.com)$/.test(host)) out.platform = 'Facebook';
  else out.platform = host;

  if (out.platform !== 'TikTok') {
    const html = await getText(url, 10000);
    out.tries.push(html ? 'page ok' : 'page blocked');
    if (html) {
      out.ld = fromLdJson(html);
      let d = meta(html, 'og:description') || meta(html, 'description');
      const m = /:\s*["“]([\s\S]*)["”]\.?\s*$/.exec(d);
      if (/instagram/i.test(out.platform) && m) d = m[1];
      const t = meta(html, 'og:title');
      if (!out.text) out.text = [d, d && t && d.includes(t) ? '' : t].filter(Boolean).join('\n');
      if (!out.image) out.image = meta(html, 'og:image');
    }
  }
  return out;
}

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'post_only' });
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token || !(await whoIs(token))) return res.status(401).json({ error: 'sign_in' });
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const url = body.url ? safeUrl(body.url) : '';
  if (body.url && !url) return res.status(400).json({ error: 'bad_link' });
  const caption = String(body.caption || '').slice(0, 20000);
  const images = Array.isArray(body.images) ? body.images.slice(0, 3) : [];
  const pdfs = Array.isArray(body.pdfs) ? body.pdfs.slice(0, 1) : [];
  if (!url && !caption && !images.length && !pdfs.length) return res.status(400).json({ error: 'nothing' });

  const g = url ? await gather(url) : { platform: '', text: '', image: '', ld: null, tries: [] };
  const text = [caption, g.text].filter(Boolean).join('\n').trim();
  let r = null, usedAi = false, usedVideo = false;
  const enough = x => x && Array.isArray(x.ingredients) && x.ingredients.length > 0 && Array.isArray(x.steps) && x.steps.length > 0;

  if (g.ld && g.ld.ingredients.length && g.ld.steps.length) {
    r = { title: g.ld.title, servings: g.ld.servings, ingredients: g.ld.ingredients, steps: g.ld.steps, category: CATS.includes(g.ld.category.toLowerCase()) ? g.ld.category.toLowerCase() : guessCategory(g.ld.title), notes: '' };
  } else {
    const fromText = text ? heuristic(text) : null;
    if (enough(fromText) && !images.length && !pdfs.length) {
      r = { ...fromText, notes: '' };
    } else if (hasAi() && (text || images.length || pdfs.length || g.canon)) {
      let video = null;
      if (process.env.GEMINI_API_KEY && g.platform === 'TikTok' && g.canon && !images.length && !pdfs.length) video = await getVideo(g.canon, g.tries);
      try { r = await aiParse({ text, images, pdfs, video, url }); usedAi = true; usedVideo = !!video; }
      catch (e) { g.tries.push(String(e && e.message || 'ai failed').slice(0, 40)); r = null; }
    }
  }
  if (!r) r = { ...heuristic(text), notes: '' };

  const arr = v => (Array.isArray(v) ? v.map(x => String(x).trim()).filter(Boolean) : []);
  const out = {
    title: String(r.title || '').trim(), category: CATS.includes(r.category) ? r.category : guessCategory(text),
    servings: r.servings == null ? '' : String(r.servings).trim(), ingredients: arr(r.ingredients), steps: arr(r.steps),
    notes: String(r.notes || '').trim(), platform: g.platform, caption: text, debug: g.tries.join(', '),
    cover: await coverFrom((g.ld && g.ld.image) || g.image),
    got: { text: !!text, recipe: arr(r.ingredients).length > 0 || arr(r.steps).length > 0, ai: usedAi, video: usedVideo, aiAvailable: hasAi() }
  };
  return res.status(200).json(out);
};
module.exports.heuristic = heuristic;
module.exports.fromLdJson = fromLdJson;
