/*
 * Step counter: the page tells this function which step a visitor reached (opened the page, went in, started
 * the form, sent it), and it writes one line to the function log. Nothing else is stored, and nothing a guest
 * types is ever sent here. Reading the numbers back:
 *
 *   vercel logs --scope blackoak-projects --environment production --since 24h -n 2000 -j
 *
 * and count the "[funnel]" lines by step. Each line looks like:
 *
 *   [funnel] step=view detail=opening id=k3j2x9qa ref=- partner=nawy src=instagram app=instagram device=phone
 *
 *   step     view, enter, rsvp_click, door, form_start, submit, invalid, done, error
 *   id       a random number for one page view, so the steps of one visit can be counted together
 *   ref      the inviting agent's code from the page address (?ref=...)
 *   partner  the marketing partner's name from the page address (?partner=nawy)
 *   src      utm_source from the address, else the site the visitor came from, else "direct"
 *   app      the app the page was opened inside, when it says so (instagram, facebook, linkedin, ...)
 */

const { allowedOrigin } = require('../lib/origin');

const STEPS = ['view', 'enter', 'rsvp_click', 'door', 'form_start', 'submit', 'invalid', 'done', 'error'];

/* Only plain words reach the log, whatever was sent. */
function clean(v, max) {
  const t = String(v == null ? '' : v).toLowerCase().replace(/[^a-z0-9.,_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, max);
  return t || '-';
}

function appOf(ua) {
  if (/Instagram/i.test(ua)) return 'instagram';
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return 'facebook';
  if (/LinkedInApp/i.test(ua)) return 'linkedin';
  if (/musical_ly|Bytedance|TikTok/i.test(ua)) return 'tiktok';
  if (/Snapchat/i.test(ua)) return 'snapchat';
  if (/WhatsApp/i.test(ua)) return 'whatsapp';
  if (/Twitter/i.test(ua)) return 'x';
  return 'browser';
}

const hits = new Map();
function rateLimited(req) {
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > 60;
}

module.exports = function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).end();
  }
  if (!allowedOrigin(req) || rateLimited(req)) return res.status(204).end();

  /* The page sends a small piece of JSON as plain text. */
  let body = req.body;
  if (Buffer.isBuffer(body)) body = body.toString('utf8');
  if (typeof body === 'string') {
    try { body = JSON.parse(body.slice(0, 2000)); } catch (e) { body = null; }
  }
  const b = body && typeof body === 'object' ? body : {};
  if (STEPS.indexOf(b.s) < 0) return res.status(204).end();

  const ua = String(req.headers['user-agent'] || '');
  console.log('[funnel] step=' + b.s +
    ' detail=' + clean(b.d, 60) +
    ' id=' + clean(b.id, 12) +
    ' ref=' + clean(b.ref, 60) +
    ' partner=' + clean(b.p, 40) +
    ' src=' + clean(b.src, 60) +
    ' app=' + appOf(ua) +
    ' device=' + (/Mobi|Android|iPhone/i.test(ua) ? 'phone' : 'computer'));
  return res.status(204).end();
};

/* For tests. */
module.exports.clean = clean;
module.exports.appOf = appOf;
