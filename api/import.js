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

async function aiParse({ text, images, url }) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const content = [];
  for (const d of images) {
    const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/.exec(d || '');
    if (m) content.push({ type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } });
  }
  content.push({ type: 'text', text: [
    'You are reading a recipe that someone saved from social media or a website.',
    text ? 'Text found with the post (caption, title or page text):\n"""\n' + text.slice(0, 15000) + '\n"""' : 'No text was found.',
    content.length ? 'Photos or screenshots are attached. Read any recipe text in them.' : '',
    url ? 'Link (context only): ' + url : '',
    '',
    'Reply with only one JSON object in exactly this shape:',
    '{"title": string, "category": "breakfast"|"lunch"|"snack"|"dessert"|"dinner", "servings": string, "ingredients": [string], "steps": [string], "notes": string}',
    'Rules: use only what is shown and never invent amounts. Keep the original units. One ingredient per item, with its amount.',
    'When ingredients are grouped (for example the dough and the icing) add a heading item that ends with a colon, such as "For the dough:".',
    'Steps are in order, one per item, without numbers. Put tips or extra info in notes. If there is no recipe, return empty arrays and an empty title.',
    'Pick the category that fits best.'
  ].filter(Boolean).join('\n') });
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5', max_tokens: 2500, messages: [{ role: 'user', content }] }),
    signal: AbortSignal.timeout(40000)
  });
  if (!r.ok) throw new Error('ai ' + r.status);
  const j = await r.json();
  const t = (j.content || []).map(c => c.text || '').join('');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < 0) throw new Error('ai json');
  return JSON.parse(t.slice(a, b + 1));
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
  const out = { platform: '', text: '', image: '', ld: null };
  let host = '';
  try { host = new URL(url).hostname.replace(/^www\./, ''); } catch (e) { /* ignore */ }
  if (/(^|\.)tiktok\.com$/.test(host)) {
    out.platform = 'TikTok';
    try {
      const r = await get('https://www.tiktok.com/oembed?url=' + encodeURIComponent(url), 9000, 'application/json');
      if (r.ok) { const j = await r.json(); out.text = decode(j.title || ''); out.image = j.thumbnail_url || ''; }
    } catch (e) { /* fall through */ }
  } else if (/(^|\.)instagram\.com$/.test(host)) out.platform = 'Instagram';
  else if (/(^|\.)(facebook\.com|fb\.watch|fb\.com)$/.test(host)) out.platform = 'Facebook';
  else out.platform = host;

  if (!out.text || out.platform !== 'TikTok') {
    const html = await getText(url, 10000);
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
  if (!url && !caption && !images.length) return res.status(400).json({ error: 'nothing' });

  const g = url ? await gather(url) : { platform: '', text: '', image: '', ld: null };
  const text = [caption, g.text].filter(Boolean).join('\n').trim();
  let r = null, usedAi = false;

  if (g.ld && g.ld.ingredients.length && g.ld.steps.length) {
    r = { title: g.ld.title, servings: g.ld.servings, ingredients: g.ld.ingredients, steps: g.ld.steps, category: CATS.includes(g.ld.category.toLowerCase()) ? g.ld.category.toLowerCase() : guessCategory(g.ld.title), notes: '' };
  } else if (process.env.ANTHROPIC_API_KEY && (text || images.length)) {
    try { r = await aiParse({ text, images, url }); usedAi = true; } catch (e) { r = null; }
  }
  if (!r) r = { ...heuristic(text), notes: '' };

  const arr = v => (Array.isArray(v) ? v.map(x => String(x).trim()).filter(Boolean) : []);
  const out = {
    title: String(r.title || '').trim(), category: CATS.includes(r.category) ? r.category : guessCategory(text),
    servings: r.servings == null ? '' : String(r.servings).trim(), ingredients: arr(r.ingredients), steps: arr(r.steps),
    notes: String(r.notes || '').trim(), platform: g.platform, caption: text,
    cover: await coverFrom((g.ld && g.ld.image) || g.image),
    got: { text: !!text, recipe: arr(r.ingredients).length > 0 || arr(r.steps).length > 0, ai: usedAi, aiAvailable: !!process.env.ANTHROPIC_API_KEY }
  };
  return res.status(200).json(out);
};
module.exports.heuristic = heuristic;
module.exports.fromLdJson = fromLdJson;
