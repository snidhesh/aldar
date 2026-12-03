/*
 * Which sites may post to this site's functions: the site's own address, blackoak-re.com (which serves this
 * site at /aldar-openhouse) and localhost, plus anything listed in ALLOWED_ORIGINS (comma-separated).
 */

const MAIN_SITE_HOSTS = ['blackoak-re.com', 'www.blackoak-re.com'];

function hostOf(u) {
  try { return new URL(u).host.toLowerCase(); } catch (e) { return ''; }
}

function allowedOrigin(req) {
  const from = hostOf(req.headers.origin || '') || hostOf(req.headers.referer || '');
  if (!from) return false;
  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(from)) return true;
  const own = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
  if (from === own || MAIN_SITE_HOSTS.indexOf(from) >= 0) return true;
  return String(process.env.ALLOWED_ORIGINS || '').split(',').some((o) => hostOf(o.trim()) === from);
}

module.exports = { allowedOrigin: allowedOrigin, hostOf: hostOf };
