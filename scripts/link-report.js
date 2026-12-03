#!/usr/bin/env node
/*
 * Link report: how many times each link to the RSVP page was opened, by how many visitors, and how far
 * they got. One row per link: the plain link, each agent's ?ref= link, each partner's ?partner= link.
 *
 *   node scripts/link-report.js                 everything since counting began (3 Dec 2026)
 *   node scripts/link-report.js 2026-12-08      from that day on
 *   node scripts/link-report.js 2026-12-08 2026-12-09      those two days only
 *
 * Days are Dubai days. The numbers come from the lines api/track.js and api/rsvp.js write to the function
 * log, read through the Vercel command line tool (you need to be signed in: "vercel login").
 *
 *   Opens        times the link was opened (a person opening it twice counts twice)
 *   Visitors     different visitors per day (the same person on two days counts twice)
 *   RSVP taps    visitors who tapped an RSVP button
 *   Form started visitors who typed something into the form
 *   Sent         visitors who pressed "Confirm my invitation" with a complete form
 *   Registered   new guests stored in the CRM (a phone already registered is listed as "Repeat")
 */

const { spawnSync } = require('child_process');

const SCOPE = 'blackoak-projects';
const FIRST_DAY = '2026-12-03';
const DUBAI = 4 * 3600 * 1000;
const MAX = 10000;

const dayStart = (d) => new Date(Date.parse(d + 'T00:00:00Z') - DUBAI);
const from = dayStart(process.argv[2] || FIRST_DAY);
const to = process.argv[3] ? new Date(dayStart(process.argv[3]).getTime() + 86400000) : new Date();
if (isNaN(from) || isNaN(to) || from >= to) { console.error('Dates look wrong. Use YYYY-MM-DD.'); process.exit(1); }

function fetch(a, b) {
  const r = spawnSync('npx', ['-y', 'vercel@latest', 'logs', '--scope', SCOPE, '--environment', 'production',
    '--since', a.toISOString(), '--until', b.toISOString(), '--limit', String(MAX), '--json'],
    { encoding: 'utf8', maxBuffer: 1 << 28, timeout: 240000 });
  const lines = (r.stdout || '').split('\n').filter((l) => l.startsWith('{'));
  const rows = [];
  for (const l of lines) {
    let j; try { j = JSON.parse(l); } catch (e) { continue; }
    if (j.status === 'error') { console.error('Could not read the log: ' + (j.message || j.reason)); process.exit(1); }
    if (j.type === 'log' && j.data && j.data.message) rows.push(j.data);
  }
  if (!lines.length && r.status !== 0 && r.status !== null) {
    console.error('Could not read the log. Are you signed in (vercel login)?\n' + String(r.stderr || '').split('\n').slice(-3).join('\n'));
    process.exit(1);
  }
  /* A full page means there may be more: read the two halves of the window instead. */
  if (rows.length >= MAX && b - a > 60000) {
    const mid = new Date((a.getTime() + b.getTime()) / 2);
    return fetch(a, mid).concat(fetch(mid, b));
  }
  return rows;
}

/* One day at a time keeps every request small. */
let rows = [];
for (let a = from; a < to; a = new Date(a.getTime() + 86400000)) {
  const b = new Date(Math.min(a.getTime() + 86400000, to.getTime()));
  process.stderr.write('Reading ' + new Date(a.getTime() + DUBAI).toISOString().slice(0, 10) + '...\n');
  rows = rows.concat(fetch(a, b));
}
const seen = new Set();
rows = rows.filter((r) => { const k = r.requestId + '|' + r.timestamp + '|' + r.message; if (seen.has(k)) return false; seen.add(k); return true; });

const links = new Map();
function link(partner, ref) {
  const p = partner && partner !== '-' ? partner : '', r = ref && ref !== '-' ? ref : '';
  const key = p + '|' + r;
  if (!links.has(key)) {
    links.set(key, {
      label: !p && !r ? 'Plain link (no code)' : [p && '?partner=' + p, r && (p ? '&' : '?') + 'ref=' + r].filter(Boolean).join(''),
      order: !p && !r ? 0 : p ? 1 : 2,
      opens: 0, visitors: new Set(), taps: new Set(), started: new Set(), sent: new Set(), registered: 0, repeat: 0
    });
  }
  return links.get(key);
}

let firstAt = null, lastAt = null;
for (const r of rows) {
  const f = {}; r.message.replace(/(\w+)=(\S+)/g, (m, k, v) => { f[k] = v; return m; });
  if (r.message.indexOf('[funnel]') === 0) {
    if (f.id === 'deploychk' || f.src === 'deploy-check') continue; /* my own checks after a deployment */
    const t = Date.parse(r.timestamp); firstAt = Math.min(firstAt || t, t); lastAt = Math.max(lastAt || t, t);
    const L = link(f.partner, f.ref);
    /* Lines written before the visitor number existed fall back to the page view's own number. */
    const who = (f.v || f.id) + '@' + new Date(t + DUBAI).toISOString().slice(0, 10);
    if (f.step === 'view') { L.opens++; L.visitors.add(who); }
    if (f.step === 'rsvp_click') L.taps.add(who);
    if (f.step === 'form_start') L.started.add(who);
    if (f.step === 'done') L.sent.add(who);
  } else if (r.message.indexOf('[rsvp]') === 0) {
    if (f.outcome === 'registered') link(f.partner, f.ref).registered++;
    if (f.outcome === 'repeat') link(f.partner, f.ref).repeat++;
  }
}

const cols = [['Link', 'label'], ['Opens', 'opens'], ['Visitors', 'visitors'], ['RSVP taps', 'taps'], ['Form started', 'started'], ['Sent', 'sent'], ['Registered', 'registered'], ['Repeat', 'repeat']];
const val = (L, k) => (L[k] instanceof Set ? L[k].size : L[k]);
const list = [...links.values()].sort((a, b) => a.order - b.order || b.opens - a.opens || a.label.localeCompare(b.label));
const total = { label: 'All links' };
cols.slice(1).forEach(([, k]) => { total[k] = list.reduce((n, L) => n + val(L, k), 0); });
const table = list.map((L) => cols.map(([, k]) => String(val(L, k)))).concat([cols.map(([, k]) => String(total[k]))]);
const width = cols.map(([h], i) => Math.max(h.length, ...table.map((row) => row[i].length)));
const line = (cells) => cells.map((c, i) => (i === 0 ? c.padEnd(width[i]) : c.padStart(width[i]))).join('   ');
const when = (t) => new Date(t + DUBAI).toISOString().slice(0, 16).replace('T', ' ');

console.log('\nAldar open house: link report' + (firstAt ? ', ' + when(firstAt) + ' to ' + when(lastAt) + ' (Dubai time)' : ''));
if (!list.length) { console.log('No visits recorded in this period.\n'); process.exit(0); }
console.log('\n' + line(cols.map(([h]) => h)));
console.log(width.map((w) => '-'.repeat(w)).join('   '));
table.slice(0, -1).forEach((row) => console.log(line(row)));
console.log(width.map((w) => '-'.repeat(w)).join('   '));
console.log(line(table[table.length - 1]) + '\n');
