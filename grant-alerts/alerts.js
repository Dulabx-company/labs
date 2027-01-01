'use strict';
// Grant-alerts digest: grants closing in the next 30 days, soonest first.
// A per-region selector filters the digest using the same buckets as the
// grant-calendar (All regions / Gulf / EU / Nordics, plus any other region
// the feed carries); the choice is shareable as ?region=<bucket> and, as the
// live link, #region=<bucket> in the URL hash (parity with the sibling
// grant-proposal-outline / EU Partner Finder / shortlists: the hash wins per
// field over the legacy query param, and both keep syncing, so every
// published link keeps working; the hash is never sent to a server). Unknown
// or empty regions fail closed: the digest shows nothing (never another
// region's grants) until the reader picks a valid region, so a typo'd or
// hostile deep link cannot silently show the wrong bucket.
//
// Data source: the live GrantScout feed
// (https://dulabx-company.github.io/grantscout/grants.json) is fetched first
// so this page never drifts from GrantScout. The bundled grants.js snapshot
// is only a fallback, used when the fetch fails or returns an unusable
// shape. A reachable feed whose 30-day window is simply empty is NOT a
// failure: the digest then shows its honest empty state, never the stale
// bundled snapshot (yesterday's grants must not masquerade as today's).
// Only grants with an ISO deadline between today and today+30 are listed;
// "rolling" and past entries never appear in a 30-day alert digest, and the
// list is deduped by grant id (the feed is append-merged upstream, so the
// same id can arrive twice). Each
// row links the official programme page, and the page links the selected
// region's view in the Grant Deadline Calendar (?region= deep link).
//
// Rendering is textContent-only (never innerHTML). Only absolute https://
// URLs become links — URLs with embedded credentials (userinfo) are rejected
// too, because the host a reader sees is not the host the link opens.
//
// Browser-local email subscription: registering stores the address in
// localStorage only (key SUBSCRIBE_KEY) together with the region selected
// at registration (key SUBSCRIBE_REGION_KEY), so we can show it back, offer
// a remove action, and prove no backend exists yet. Nothing is ever sent;
// the page copy says reminders are not being sent until early access opens.
// The address is rendered via textContent only.
//
// Per-region watchlist: localStorage also holds the first-visit date
// (FIRST_VISIT_KEY) and the visible grant set of the last live visit
// (WATCH_KEY: {at, regions, ids}). The watchlist lists the selected
// region's grants new since that visit (everything when nothing is
// recorded yet), stays empty with an honest message while the live feed
// is unavailable, and exports to .ics through the same ICS pipeline as
// the digest and the builder.

var FEED_URL = 'https://dulabx-company.github.io/grantscout/grants.json';
var CALENDAR_BASE = 'https://dulabx-company.github.io/labs/grant-calendar/';
var WINDOW_DAYS = 30;
var WINDOW_OPTIONS = [7, 30];
var SUBSCRIBE_KEY = 'grant-alerts-email';
var SUBSCRIBE_REGION_KEY = 'grant-alerts-region';
var FIRST_VISIT_KEY = 'grant-alerts-first-visit';
var WATCH_KEY = 'grant-alerts-watch';

// Only absolute https:// URLs may become links. Whitespace, quotes or angle
// brackets are rejected outright, as is any authority containing '@'
// (embedded credentials): the host a reader sees would not be the host the
// link opens.
function safeHref(v) {
  var s = String(v == null ? '' : v).trim();
  var m = /^([A-Za-z][A-Za-z0-9+.-]*):(?=\/\/)/.exec(s);
  if (!m || m[1].toLowerCase() !== 'https') return null;
  if (/[\s\u0000-\u0020\u007f<>\"]/.test(s)) return null;
  var authority = s.slice(s.indexOf('://') + 3).split(/[/?#]/, 1)[0];
  if (!authority || authority.indexOf('@') !== -1) return null;
  return s;
}

function isISODate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function addDays(dateStr, days) {
  var d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Keep only entries the digest can honestly show, closing within the window
// [today, today + WINDOW_DAYS] (both ends inclusive, string-compared ISO).
// Returns null when the payload is not a grant list at all.
function digestItems(raw) {
  var list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.grants) ? raw.grants : null);
  if (!list) return null;
  var today = todayStr();
  var horizon = addDays(today, WINDOW_DAYS);
  var out = [];
  var seenIds = {};
  list.forEach(function (g) {
    if (!g || typeof g !== 'object') return;
    var deadline = String(g.deadline == null ? '' : g.deadline).trim();
    if (!isISODate(deadline)) return;
    if (deadline < today || deadline > horizon) return;
    if (!g.id || !g.title || !g.funder || !g.region) return;
    var id = String(g.id);
    if (seenIds[id]) return;
    seenIds[id] = true;
    out.push({
      id: String(g.id),
      title: String(g.title),
      funder: String(g.funder),
      region: String(g.region),
      deadline: deadline,
      url: g.url == null ? '' : String(g.url),
    });
  });
  out.sort(function (a, b) {
    if (a.deadline !== b.deadline) return a.deadline < b.deadline ? -1 : 1;
    return a.title.localeCompare(b.title);
  });
  return out;
}

function daysUntil(dateStr) {
  var ms = Date.parse(dateStr + 'T00:00:00Z') - Date.parse(todayStr() + 'T00:00:00Z');
  return Math.round(ms / 86400000);
}

// --- ICS builder: dated grants inside [today, today + window] -------------
// The digest above keeps only the next 30 days. The calendar builder needs
// the full dated grant list, so rawItems applies the same honesty rules
// (ISO deadline, id/title/funder/region present, deduped by id, soonest
// first) without the 30-day cut; windowItems then applies any window
// 7-365 days. Past and rolling/dated-less entries never become events.
function rawItems(raw) {
  var list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.grants) ? raw.grants : null);
  if (!list) return null;
  var out = [];
  var seenIds = {};
  list.forEach(function (g) {
    if (!g || typeof g !== 'object') return;
    var deadline = String(g.deadline == null ? '' : g.deadline).trim();
    if (!isISODate(deadline)) return;
    if (!g.id || !g.title || !g.funder || !g.region) return;
    var id = String(g.id);
    if (seenIds[id]) return;
    seenIds[id] = true;
    out.push({
      id: String(g.id),
      title: String(g.title),
      funder: String(g.funder),
      region: String(g.region),
      deadline: deadline,
      url: g.url == null ? '' : String(g.url),
    });
  });
  out.sort(function (a, b) {
    if (a.deadline !== b.deadline) return a.deadline < b.deadline ? -1 : 1;
    return a.title.localeCompare(b.title);
  });
  return out;
}

var ICS_WINDOW_MIN = 7;
var ICS_WINDOW_MAX = 365;
var ICS_WINDOW_DEFAULT = 30;

function clampWindowDays(value) {
  var n = Math.round(Number(value));
  if (!isFinite(n)) return ICS_WINDOW_DEFAULT;
  if (n < ICS_WINDOW_MIN) return ICS_WINDOW_MIN;
  if (n > ICS_WINDOW_MAX) return ICS_WINDOW_MAX;
  return n;
}

// Dated items closing between today and today+days (both ends inclusive).
function windowItems(items, days) {
  var windowDays = clampWindowDays(days);
  var today = todayStr();
  var horizon = addDays(today, windowDays);
  return (items || []).filter(function (g) {
    return g.deadline >= today && g.deadline <= horizon;
  });
}

// --- Region filter (shareable as ?region=<bucket>) ---
// Buckets mirror grant-calendar/calendar.js: All regions (''), Gulf (every
// GCC member plus the regional GCC label), EU, Nordics (plus any other
// region the feed carries, matched exactly). The calendar understands the
// same values in its ?region= deep link, so the link we emit always lands
// on the calendar view for exactly this bucket.

function distinctRegions(items) {
  var seen = {};
  var out = [];
  (items || []).forEach(function (g) {
    if (g && g.region && !seen[g.region]) { seen[g.region] = true; out.push(g.region); }
  });
  out.sort(function (a, b) { return a.localeCompare(b); });
  return out;
}

var GULF_REGIONS = {
  'GCC': true,
  'Saudi Arabia': true,
  'UAE': true,
  'Qatar': true,
  'Oman': true,
  'Kuwait': true,
  'Bahrain': true,
};

function isGulfRegion(region) {
  return Object.prototype.hasOwnProperty.call(GULF_REGIONS, String(region));
}

var NORDICS_REGIONS = {
  'Nordics': true,
  'Nordic': true,
  'Denmark': true,
  'Norway': true,
  'Finland': true,
  'Sweden': true,
  'Iceland': true,
};

function isNordicRegion(region) {
  return Object.prototype.hasOwnProperty.call(NORDICS_REGIONS, String(region));
}

// Lowercased lookups so a shared ?region=<country> link resolves to its
// bucket regardless of the case the sender used (SaudiArabia, DENMARK...),
// mirroring grant-calendar/calendar.js.
var GULF_REGIONS_LOWER = {
  'gcc': true,
  'saudi arabia': true,
  'uae': true,
  'qatar': true,
  'oman': true,
  'kuwait': true,
  'bahrain': true,
};

function isGulfRegionLower(region) {
  return Object.prototype.hasOwnProperty.call(GULF_REGIONS_LOWER, String(region).trim().toLowerCase());
}

var NORDICS_REGIONS_LOWER = {
  'nordics': true,
  'nordic': true,
  'denmark': true,
  'norway': true,
  'finland': true,
  'sweden': true,
  'iceland': true,
};

function isNordicRegionLower(region) {
  return Object.prototype.hasOwnProperty.call(NORDICS_REGIONS_LOWER, String(region).trim().toLowerCase());
}

// Canonical buckets offered whenever the data carries that bucket.
var REGION_BUCKETS = [
  { value: '', label: 'All regions' },
  { value: 'Gulf', label: 'Gulf' },
  { value: 'EU', label: 'EU' },
  { value: 'Nordics', label: 'Nordics' },
];

function regionBuckets(items) {
  var present = distinctRegions(items);
  var buckets = REGION_BUCKETS.slice();
  var hasGulf = present.some(function (r) { return isGulfRegion(r); });
  var hasEU = present.indexOf('EU') !== -1;
  var hasNordics = present.some(function (r) { return isNordicRegion(r); });
  buckets = buckets.filter(function (b) {
    if (b.value === 'Gulf') return hasGulf;
    if (b.value === 'EU') return hasEU;
    if (b.value === 'Nordics') return hasNordics;
    return true;
  });
  present.forEach(function (r) {
    if (isGulfRegion(r) || isNordicRegion(r) || r === 'EU') return;
    buckets.push({ value: r, label: r });
  });
  return buckets;
}

function grantsForRegion(items, value) {
  if (value === '') return (items || []).slice();
  if (value === 'Gulf') {
    return (items || []).filter(function (g) { return isGulfRegion(g.region); });
  }
  if (value === 'Nordics') {
    return (items || []).filter(function (g) { return isNordicRegion(g.region); });
  }
  return (items || []).filter(function (g) { return g.region === value; });
}

// Resolve a region param/selection against the buckets actually offered.
// '' (All regions) always resolves. A per-country value resolves to its
// canonical bucket (Gulf / Nordics) when that bucket is offered, mirroring
// grant-calendar. A non-empty value that is unknown — or that names a
// bucket with no grants in this digest — resolves to null, which the
// caller fails closed on (empty digest, never another bucket).
function resolveRegionParam(value, regions) {
  var buckets = regionBucketsFromRegions(regions);
  if (value == null || String(value).trim() === '') return '';
  var want = String(value).trim().toLowerCase();
  for (var i = 0; i < buckets.length; i++) {
    if (String(buckets[i].value).toLowerCase() === want) return buckets[i].value;
  }
  if (want === 'all') return '';
  if (want === 'eu') {
    return buckets.some(function (b) { return b.value === 'EU'; }) ? 'EU' : null;
  }
  if (isGulfRegionLower(value)) {
    return buckets.some(function (b) { return b.value === 'Gulf'; }) ? 'Gulf' : null;
  }
  if (isNordicRegionLower(value)) {
    return buckets.some(function (b) { return b.value === 'Nordics'; }) ? 'Nordics' : null;
  }
  return null;
}

function regionBucketsFromRegions(regions) {
  var items = (regions || []).map(function (r) { return { region: r }; });
  return regionBuckets(items);
}

function filterByRegion(items, region) {
  if (region == null) return [];
  return grantsForRegion(items, region);
}

function regionFromUrl() {
  // Hash wins per field over the legacy ?region= query param, so a link
  // written by either shape restores the same digest. A hash carrying no
  // region key leaves the query value in place.
  var fromHash = hashState();
  if (fromHash && fromHash.region) return fromHash.region;
  try {
    if (typeof window !== 'undefined' && window.location && window.location.search) {
      var v = new URLSearchParams(window.location.search).get('region');
      if (v !== null && v !== undefined) return String(v);
    }
  } catch (e) { /* malformed search string: treat as no region */ }
  return '';
}

function windowFromUrl() {
  // Hash wins per field over the legacy ?window= query param.
  var fromHash = hashState();
  if (fromHash && fromHash.window) return fromHash.window;
  try {
    if (typeof window !== 'undefined' && window.location && window.location.search) {
      var v = new URLSearchParams(window.location.search).get('window');
      if (v !== null && v !== undefined) return String(v);
    }
  } catch (e) { /* malformed search string: treat as no window */ }
  return '30';
}

function cleanHashWindow(v) {
  var s = String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  var n = parseInt(s, 10);
  return (WINDOW_OPTIONS.indexOf(n) !== -1) ? String(n) : '30';
}

// --- Shareable URL-hash state (#region=<bucket>) ---------------------------
// Parity with grant-proposal-outline (labs PR80-83) and eu-partner-shortlist:
// the current setup rides live in the hash, so copying the address bar at
// any moment shares exactly what is on screen, and a pasted link (or
// back/forward) re-applies it. The hash is never sent to a server. The
// legacy ?region= query param still reads (hash wins per field) and keeps
// syncing, so every published link keeps working. Malformed encodings are
// ignored safely — a crafted hash can only ever set this page's own region
// selector, never markup.

function currentHash() {
  try {
    if (typeof window !== 'undefined' && window.location && typeof window.location.hash === 'string') {
      return window.location.hash;
    }
  } catch (e) { /* fall through */ }
  return '';
}

// Hash params (without the leading '#'), or null when the hash carries none
// of this tool's keys — callers then leave state untouched (a plain anchor).
function hashState(hash) {
  var s = typeof hash === 'string' ? hash.replace(/^#/, '') : currentHash().replace(/^#/, '');
  if (!s) return null;
  if (typeof URLSearchParams === 'undefined') return null;
  var p;
  try {
    p = new URLSearchParams(s);
  } catch (e) {
    return null;
  }
  if (!p.has('region') && !p.has('window')) return null;
  var state = { region: p.get('region') || '' };
  var window = p.get('window');
  if (window && window !== '30') state.window = window; // only include non-default window
  return state;
}

// Bounds for the hash value: a region name is short text. Trimmed, control
// chars stripped, capped — the same hygiene eu-partner-shortlist applies to
// its shared ticks. Anything longer is dropped, never it travelling in a link.
function cleanHashRegion(v) {
  var s = String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return s.length <= 80 ? s : '';
}

function encodeHashState(state) {
  var st = state || {};
  var region = cleanHashRegion(st.region);
  var window = cleanHashWindow(st.window);
  var params = {};
  if (region) params.region = region;
  if (window && window !== '30') params.window = window; // 30 is default, omit for cleaner URLs
  if (!region && !params.window) return '';
  try {
    return '#' + new URLSearchParams(params).toString();
  } catch (e) {
    return '';
  }
}

function currentHashState() {
  return { region: cleanHashRegion(DESIRED_REGION), window: cleanHashWindow(DESIRED_WINDOW) };
}

function setHashState(state) {
  var hash = encodeHashState(state);
  try {
    if (typeof window !== 'undefined' && window.history && window.history.replaceState &&
        typeof window.location !== 'undefined') {
      var loc = window.location;
      var path = typeof loc.pathname === 'string' && loc.pathname
        ? loc.pathname
        : '/labs/grant-alerts/';
      // Both shapes ride live (hash is the shareable link; the legacy
      // ?region= and ?window= queries keep syncing too, so published links keep working).
      var queryParts = [];
      if (DESIRED_REGION) queryParts.push('region=' + encodeURIComponent(DESIRED_REGION));
      if (DESIRED_WINDOW && DESIRED_WINDOW !== '30') queryParts.push('window=' + encodeURIComponent(DESIRED_WINDOW));
      var query = queryParts.length ? '?' + queryParts.join('&') : '';
      window.history.replaceState(window.history.state || null, '', path + query + hash);
      return true;
    }
  } catch (e) { /* fall through */ }
  try {
    if (typeof window !== 'undefined' && window.location) window.location.hash = hash;
  } catch (e) { /* fall through */ }
  return false;
}

// Keep the hash (and the legacy ?region= query) carrying the current setup
// live, so copying the address bar at any moment shares exactly what is on
// screen. A pending-but-invalid region travels too, so the fail-closed
// state itself is shareable.
function syncHashState() {
  return setHashState(currentHashState());
}

function shareUrlFor(state) {
  var hash = encodeHashState(state || currentHashState());
  var here = '';
  try {
    if (typeof window !== 'undefined' && window.location && typeof window.location.href === 'string' && window.location.href) {
      here = window.location.href.split('#', 1)[0];
    }
  } catch (e) { /* fall through */ }
  return (here || 'https://dulabx-company.github.io/labs/grant-alerts/') + hash;
}

// Copy the share link: clipboard API first, a hidden textarea +
// execCommand('copy') fallback, then a prompt showing the link — the reader
// is never left without a way to share. Returns a promise resolving to
// {ok, url}.
var shareBtn = null;
var shareNote = null;
var printBtn = null;
var printArea = null;
function copyShareLink() {
  var status = shareNote;
  var url = shareUrlFor();
  syncHashState();
  function done(method) {
    if (status) status.textContent = 'Share link copied (' + method + ').';
    return { ok: true, url: url };
  }
  function fallback() {
    var ok = false;
    try {
      var ta = document.createElement('textarea');
      ta.value = url;
      if (ta.setAttribute) ta.setAttribute('readonly', '');
      if (ta.style) { ta.style.position = 'fixed'; ta.style.opacity = '0'; }
      if (document.body && document.body.appendChild) document.body.appendChild(ta);
      if (ta.select) ta.select();
      try { ok = !!(document.execCommand && document.execCommand('copy')); } catch (e) { ok = false; }
      if (ta.remove) ta.remove();
      else if (document.body && document.body.removeChild) document.body.removeChild(ta);
    } catch (e) { ok = false; }
    if (ok) return done('clipboard');
    if (typeof window !== 'undefined' && typeof window.prompt === 'function') {
      window.prompt('Copy your share link:', url);
    }
    if (status) status.textContent = 'Copy the share link from the prompt.';
    return { ok: false, url: url };
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(url).then(function () { return done('clipboard'); }, fallback);
    }
  } catch (e) { /* fall through to the textarea fallback */ }
  return Promise.resolve(fallback());
}

// Apply shared hash state. Returns false when the hash carries none of this
// tool's keys (plain anchor / no hash) so the page keeps its current state.
// A pasted link (or back/forward) re-applies the region and re-renders; the
// hash then re-syncs so the address bar carries exactly what is on screen.
function applyHashState(hash) {
  var st = hashState(hash);
  if (!st) return false;
  DESIRED_REGION = st.region;
  render();
  syncHashState();
  return true;
}

// Official calendar deep link for a bucket (calendar's ?region= format).
// '' for All regions; null for an invalid region (fail closed, no link).
function calendarHref(region) {
  if (region === '') return CALENDAR_BASE;
  if (region == null) return null;
  return CALENDAR_BASE + '?region=' + encodeURIComponent(region);
}

// --- ICS export (per-region, next-30-days digest) --------------------------
// Same writer shape as grant-calendar-ics (labs PR68): RFC 5545 escaping
// and 75-octet folding on octet boundaries only, https-only URL lines, and
// rolling/dated-less grants never become events (the digest is dated-only
// already, so every item here qualifies).

function icsEscape(text) {
  return String(text == null ? '' : text)
    .replace(/\\/g, '\\\\')
    .replace(/([;,])/g, '\\$1')
    .replace(/\r\n|\r|\n/g, '\\n');
}

function fold(line) {
  // RFC 5545: 75-octet physical lines, cut on octet boundaries only.
  function charWidth(cp) { return cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4; }
  function octetLen(s) {
    var n = 0;
    for (var i = 0; i < s.length;) {
      var cp = s.codePointAt(i);
      n += charWidth(cp);
      i += cp < 0x10000 ? 1 : 2;
    }
    return n;
  }
  var out = '';
  var rest = String(line);
  var limit = 75;
  while (octetLen(rest) > limit) {
    var take = 0, octets = 0;
    while (take < rest.length) {
      var width = charWidth(rest.codePointAt(take));
      if (octets + width > limit) break;
      octets += width;
      take += rest.codePointAt(take) < 0x10000 ? 1 : 2;
    }
    out += rest.slice(0, take) + '\r\n ';
    rest = rest.slice(take);
    limit = 74;
  }
  return out + rest;
}

function regionSlug(value) {
  if (value === 'Gulf') return 'gulf';
  if (value === 'Nordics') return 'nordics';
  return value ? String(value).toLowerCase().replace(/[^a-z0-9-]/g, '-') : 'all';
}

function feedSlug(region, days) {
  return regionSlug(region) + '-' + clampWindowDays(days) + 'd';
}

// stamp: DTSTAMP override (e.g. in tests) as 'YYYYMMDDTHHMMSSZ'; defaults
// to now. Non-ISO deadlines are skipped: no date, no event.
function toICS(grants, stamp) {
  var dtstamp = stamp || new Date().toISOString().replace(/[-:.]/g, '').slice(0, 15) + 'Z';
  var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dulabx Labs//Grant Alerts//EN',
    'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  (grants || []).filter(function (g) { return isISODate(g.deadline); }).forEach(function (g) {
    var href = safeHref(g.url);
    lines.push('BEGIN:VEVENT',
      'UID:' + icsEscape(g.id) + '@dulabx-labs',
      'DTSTAMP:' + dtstamp,
      'DTSTART;VALUE=DATE:' + g.deadline.replace(/-/g, ''),
      'DTEND;VALUE=DATE:' + addDays(g.deadline, 1).replace(/-/g, ''),
      'SUMMARY:' + icsEscape(g.title + ' — deadline'),
      'DESCRIPTION:' + icsEscape(g.funder + '\n' + (href || '') + '\nSource dataset: GrantScout (Dulabx)'));
    if (href) lines.push('URL:' + href);
    lines.push('END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n');
}

// Download the currently selected region's digest as grant-alerts-<slug>-30d.ics.
// Fail-closed: an unknown region (resolvedRegion() === null) downloads
// nothing — never another region's calendar. Returns true on download.
function downloadICS() {
  var resolved = resolvedRegion();
  if (resolved === null) return false;
  if (typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return false;
  var items = filterByRegion(DATA, resolved);
  var blob = new Blob([toICS(items)], { type: 'text/calendar;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'grant-alerts-' + feedSlug(resolved) + '.ics';
  if (document.body && document.body.append) document.body.append(a);
  a.click();
  if (a.remove) a.remove();
  if (URL.revokeObjectURL) URL.revokeObjectURL(a.href);
  return true;
}

// --- Per-region calendar builder (region + window) -------------------------
// The builder keeps its own region/window state, separate from the digest
// selector above, but resolves its region with the very same bucket rules
// (resolveRegionParam) against the full dated dataset — so "Gulf" here means
// exactly the Gulf bucket the digest and the calendar use, and an unknown
// region still fails closed (no file, never another region's calendar).
// The .ics is generated client-side from the ALREADY LOADED dataset: no
// server fetch of grant or calendar URLs, no tracking.
var BUILDER_DEFAULT_WINDOW = 30;
var builderRegion = '';
var builderWindow = BUILDER_DEFAULT_WINDOW;

function setBuilderRegion(v) { builderRegion = v == null ? '' : String(v); }
function getBuilderRegion() { return builderRegion; }
function setBuilderWindow(v) { builderWindow = clampWindowDays(v); }
function getBuilderWindow() { return builderWindow; }

// Pure generation: resolve region against the dataset's regions, fail
// closed (null) on an unknown region, then take that bucket's grants
// closing inside the window. Returns { region, days, items, ics }.
function buildICS(items, region, days, stamp) {
  var resolved = resolveRegionParam(region, distinctRegions(items));
  if (resolved === null) return null;
  var windowDays = clampWindowDays(days);
  var picked = windowItems(filterByRegion(items, resolved), windowDays);
  return { region: resolved, days: windowDays, items: picked, ics: toICS(picked, stamp) };
}

// Download the builder's current region + window as
// grant-alerts-builder-<region>-<days>d.ics. Returns true on download.
function downloadBuilderICS() {
  if (typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return false;
  var built = buildICS(FULL_DATA, builderRegion, builderWindow);
  if (!built) return false;
  var blob = new Blob([built.ics], { type: 'text/calendar;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'grant-alerts-builder-' + feedSlug(built.region, built.days) + '.ics';
  if (document.body && document.body.append) document.body.append(a);
  a.click();
  if (a.remove) a.remove();
  if (URL.revokeObjectURL) URL.revokeObjectURL(a.href);
  return true;
}

// --- Per-region watchlist (new since the last live visit) ------------------
// Client-side only: localStorage holds the first-visit date (key
// FIRST_VISIT_KEY, ISO date, write-once) and the visible grant set of the
// last live visit (key WATCH_KEY: JSON {at, regions, ids} — the visible
// region set and the grant ids that were on screen, plus the visit date).
// The watchlist lists the selected region's grants whose ids were NOT
// visible on the last recorded live visit; with no recorded visit yet,
// everything visible is new (the first visit is the baseline). Only a
// visit where the LIVE feed loaded records a set — the bundled fallback is
// not live data, and comparing against it would be dishonest, so while the
// feed is unavailable the watchlist shows that honestly instead of a fake
// empty state (the digest's own #104 empty-state behaviour is untouched).
// The ICS export reuses the digest/builder ICS pipeline (toICS + folding);
// rows render via textContent only, and only safeHref-passing https urls
// become links (rel=noopener), exactly like the digest.

function watchStorage() {
  try {
    return (typeof localStorage !== 'undefined' && localStorage) || null;
  } catch (e) {
    return null;
  }
}

// Guarded read: absent/malformed storage or JSON yields null ("nothing
// recorded yet"), never a crash and never a half-trusted shape.
function readWatchState() {
  var store = watchStorage();
  if (!store) return null;
  var v;
  try {
    v = store.getItem(WATCH_KEY);
  } catch (e) {
    return null;
  }
  if (typeof v !== 'string' || !v) return null;
  var s;
  try {
    s = JSON.parse(v);
  } catch (e) {
    return null;
  }
  if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
  var ids = {};
  if (Array.isArray(s.ids)) s.ids.forEach(function (id) { ids[String(id)] = true; });
  var regions = Array.isArray(s.regions) ? s.regions.map(String) : [];
  return { at: typeof s.at === 'string' ? s.at : '', regions: regions, ids: ids };
}

function writeWatchState(state) {
  var store = watchStorage();
  if (!store || !state) return false;
  try {
    store.setItem(WATCH_KEY, JSON.stringify(state));
    return true;
  } catch (e) {
    return false;
  }
}

// Record this visit's visible set (grant ids + the region set the dataset
// carries) for the NEXT visit's comparison.
function recordWatchVisit(items, regions) {
  return writeWatchState({
    at: todayStr(),
    regions: (regions || []).map(String),
    ids: (items || []).map(function (g) { return g.id; }),
  });
}

// First-visit baseline: the stored ISO date, or today (persisted once).
// Read-only storage or no storage degrades to today without persisting.
function firstVisitDate() {
  var store = watchStorage();
  var v = '';
  if (store) {
    try { v = store.getItem(FIRST_VISIT_KEY) || ''; } catch (e) { v = ''; }
  }
  if (typeof v !== 'string' || !isISODate(v)) {
    v = todayStr();
    if (store) { try { store.setItem(FIRST_VISIT_KEY, v); } catch (e) { /* ignore */ } }
  }
  return v;
}

// Pure: the region's grants whose ids are absent from the last recorded
// visit's visible set (lastSeen null = nothing recorded, all are new).
function watchlistItems(items, region, lastSeen) {
  var picked = filterByRegion(items || [], region);
  if (!lastSeen) return picked.slice();
  return picked.filter(function (g) { return !lastSeen.ids[g.id]; });
}

function watchlistSlug(region) {
  return 'watchlist-' + regionSlug(region);
}

function getWatchlistItems() {
  var resolved = resolvedRegion();
  if (resolved === null) return null;
  return watchlistItems(DATA, resolved, watchSeen);
}

function watchlistFileName(region) {
  return 'grant-alerts-' + watchlistSlug(region) + '.ics';
}

// Download the selected region's watchlist, reusing the digest/builder ICS
// pipeline (toICS + folding, https-only URL lines). Fail-closed: an
// unknown region, or a not-yet-loaded live feed, downloads nothing.
function downloadWatchlistICS() {
  var resolved = resolvedRegion();
  if (resolved === null || !liveFeedOk) return false;
  if (typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return false;
  var items = watchlistItems(DATA, resolved, watchSeen);
  var blob = new Blob([toICS(items)], { type: 'text/calendar;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = watchlistFileName(resolved);
  if (document.body && document.body.append) document.body.append(a);
  a.click();
  if (a.remove) a.remove();
  if (URL.revokeObjectURL) URL.revokeObjectURL(a.href);
  return true;
}

var watchSeen = readWatchState(); // last recorded live visit; fixed for this load
var liveFeedOk = false;           // true only once the live feed has loaded
var watchRows = document.getElementById('watchlist-rows');
var watchCount = document.getElementById('watchlist-count');
var watchEmpty = document.getElementById('watchlist-empty');
var watchHint = document.getElementById('watchlist-hint');
var watchDownload = document.getElementById('watchlist-download');
var watchNote = document.getElementById('watchlist-note');

function clearWatchRows() {
  if (watchRows && watchRows.textContent !== undefined) watchRows.textContent = '';
}

function hideWatchDownload() {
  if (watchDownload) watchDownload.hidden = true;
}

// Render the watchlist area for the current data + selected region.
// Three honest states: unknown region (fail-closed, no rows), live feed not
// loaded yet (waiting — never a fake empty state, and never the bundled
// snapshot masquerading as live), and live (zero new grants is the honest
// empty state, exactly like the digest's #104 zero-window state).
function renderWatchlist() {
  if (!watchCount && !watchRows && !watchDownload && !watchEmpty) return;
  if (watchNote) {
    watchNote.textContent = 'Compared against the grants visible on your last live visit ' +
      '(first visit ' + firstVisitDate() + ', stored in this browser only — nothing leaves the page).';
  }
  var resolved = resolvedRegion();
  if (resolved === null) {
    clearWatchRows();
    hideWatchDownload();
    if (watchCount) watchCount.textContent = 'Unknown region "' + String(DESIRED_REGION) + '" — pick a region above.';
    if (watchEmpty) {
      watchEmpty.hidden = false;
      watchEmpty.textContent = 'No watchlist for an unknown region.';
    }
    if (watchHint) watchHint.textContent = '';
    return;
  }
  if (!liveFeedOk) {
    clearWatchRows();
    hideWatchDownload();
    if (watchCount) watchCount.textContent = 'Watchlist waiting for the live feed.';
    if (watchEmpty) {
      watchEmpty.hidden = false;
      watchEmpty.textContent = 'The live feed is unavailable right now, so the watchlist shows nothing (it compares live data only).';
    }
    if (watchHint) watchHint.textContent = '';
    return;
  }
  var items = watchlistItems(DATA, resolved, watchSeen);
  clearWatchRows();
  items.forEach(function (g) {
    var tr = document.createElement('tr');
    var td1 = document.createElement('td');
    td1.className = 'date';
    td1.textContent = g.deadline;
    var td2 = document.createElement('td');
    var href = safeHref(g.url);
    if (href) {
      var a = document.createElement('a');
      a.href = href;
      a.textContent = g.title;
      a.rel = 'noopener';
      td2.append(a);
    } else {
      td2.textContent = g.title;
    }
    var td3 = document.createElement('td');
    td3.textContent = g.funder;
    var td4 = document.createElement('td');
    td4.textContent = g.region;
    tr.append(td1, td2, td3, td4);
    watchRows.append(tr);
  });
  if (watchCount) {
    watchCount.textContent = items.length + ' new grant' + (items.length === 1 ? '' : 's') +
      ' since your last visit' + (resolved ? ' in ' + resolved : '') + '.';
  }
  if (watchEmpty) {
    watchEmpty.hidden = items.length > 0;
    if (items.length === 0) {
      watchEmpty.textContent = 'No new grants since your last visit' +
        (resolved ? ' in ' + resolved : '') + '.';
    }
  }
  if (watchDownload) {
    if (items.length === 0) {
      watchDownload.hidden = true;
      if (watchHint) watchHint.textContent = 'Nothing new to add to a calendar yet.';
    } else {
      watchDownload.hidden = false;
      watchDownload.textContent = 'Download watchlist (.ics)';
      if (watchHint) {
        watchHint.textContent = items.length + ' grant' + (items.length === 1 ? '' : 's') +
          ' — file ' + watchlistFileName(resolved) + '.';
      }
    }
  }
}

if (watchDownload && watchDownload.addEventListener) {
  watchDownload.addEventListener('click', downloadWatchlistICS);
}

function bundledData() {
  return window.ALERT_GRANTS || [];
}

// --- Browser-local subscription (no backend, nothing sent) ---

function isEmailLike(s) {
  return typeof s === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());
}

// Storage may be absent (private mode, tests). Every access is guarded.
function emailStorage() {
  try {
    return (typeof localStorage !== 'undefined' && localStorage) || null;
  } catch (e) {
    return null;
  }
}

function storedEmail() {
  var store = emailStorage();
  if (!store) return '';
  try {
    var v = store.getItem(SUBSCRIBE_KEY);
    return typeof v === 'string' ? v : '';
  } catch (e) {
    return '';
  }
}

function storeEmail(email, region) {
  var store = emailStorage();
  if (!store) return false;
  try {
    store.setItem(SUBSCRIBE_KEY, email);
    if (region) store.setItem(SUBSCRIBE_REGION_KEY, region);
    else store.removeItem(SUBSCRIBE_REGION_KEY);
    return true;
  } catch (e) {
    return false;
  }
}

function storedRegion() {
  var store = emailStorage();
  if (!store) return '';
  try {
    var v = store.getItem(SUBSCRIBE_REGION_KEY);
    return typeof v === 'string' ? v : '';
  } catch (e) {
    return '';
  }
}

function clearStoredEmail() {
  var store = emailStorage();
  if (!store) return;
  try {
    store.removeItem(SUBSCRIBE_KEY);
    store.removeItem(SUBSCRIBE_REGION_KEY);
  } catch (e) {
    // Nothing to remove if storage is blocked.
  }
}

var subForm = document.getElementById('subscribe-form');
var subInput = document.getElementById('subscribe-email');
var subStatus = document.getElementById('subscribe-status');
var subRemove = document.getElementById('subscribe-remove');

function refreshSubscribeUI() {
  var saved = storedEmail();
  if (subRemove) subRemove.hidden = !saved;
  if (subInput && saved) subInput.value = saved;
  if (subStatus) {
    var region = storedRegion();
    var scopeText = region ? ' for ' + region : ' (all regions)';
    subStatus.textContent = saved
      ? 'Registered for the launch heads-up' + scopeText + ': ' + saved +
        ' (saved in this browser only — no email is sent until early access opens).'
      : '';
  }
}

function handleSubscribeSubmit(e) {
  if (e && e.preventDefault) e.preventDefault();
  var email = subInput ? String(subInput.value || '').trim() : '';
  if (!isEmailLike(email)) {
    if (subStatus) {
      subStatus.textContent = 'Please enter a valid email address (nothing was saved).';
    }
    return { ok: false };
  }
  var active = (typeof activeRegion === 'string') ? activeRegion : '';
  if (!storeEmail(email, active)) {
    if (subStatus) {
      subStatus.textContent = 'This browser will not save the address — nothing was sent.';
    }
    return { ok: false };
  }
  refreshSubscribeUI();
  return { ok: true, email: email };
}

function handleSubscribeRemove() {
  clearStoredEmail();
  if (subInput) subInput.value = '';
  refreshSubscribeUI();
  if (subStatus) subStatus.textContent = 'Your saved email was removed from this browser.';
  return { ok: true };
}

if (subForm && subForm.addEventListener) {
  subForm.addEventListener('submit', handleSubscribeSubmit);
}
if (subRemove && subRemove.addEventListener) {
  subRemove.addEventListener('click', handleSubscribeRemove);
}

// --- Printable one-page summary (parity with grant-proposal-outline) ------
// Plain-text snapshot of the current digest for the printable sheet, and
// the sheet behind the print stylesheet. Everything renders via
// textContent; the official link appears only when it passes safeHref.
// Fail-closed like the digest: an unknown region prints the honest empty
// state, never another region's grants.

function printSummaryText() {
  var resolved = resolvedRegion();
  var lines = ['Grant Alerts — closing in the next ' + WINDOW_DAYS + ' days', ''];
  if (resolved === null) {
    lines.push('Unknown region "' + String(DESIRED_REGION) + '" — pick a region on the page.');
    return lines.join('\n');
  }
  var items = visibleItems();
  lines.push(items.length + ' grant' + (items.length === 1 ? '' : 's') +
    ' closing between ' + todayStr() + ' and ' + addDays(todayStr(), WINDOW_DAYS) +
    (resolved ? ' in ' + resolved : '') + ', soonest first.', '');
  if (!items.length) {
    lines.push(resolved
      ? 'No grants in ' + resolved + ' close in the next ' + WINDOW_DAYS + ' days.'
      : 'No grants close in the next ' + WINDOW_DAYS + ' days.');
    return lines.join('\n');
  }
  items.forEach(function (g, i) {
    var n = daysUntil(g.deadline);
    var when = n <= 0 ? 'closes today' : 'in ' + n + ' day' + (n === 1 ? '' : 's');
    lines.push((i + 1) + '. ' + g.deadline + ' (' + when + ') — ' + g.title + ' — ' + g.funder + ' — ' + g.region);
    var href = safeHref(g.url);
    if (href) lines.push('   Official page: ' + href);
  });
  return lines.join('\n');
}

function renderPrintSummary() {
  var area = printArea;
  if (!area) return;
  area.textContent = '';
  var h = document.createElement('h2');
  h.textContent = 'Grant Alerts';
  area.appendChild(h);
  var resolved = resolvedRegion();
  var meta = document.createElement('p');
  meta.className = 'stats';
  if (resolved === null) {
    meta.textContent = 'Unknown region "' + String(DESIRED_REGION) + '" — pick a region on the page.';
    area.appendChild(meta);
    return;
  }
  var items = visibleItems();
  meta.textContent = items.length + ' grant' + (items.length === 1 ? '' : 's') +
    ' closing between ' + todayStr() + ' and ' + addDays(todayStr(), WINDOW_DAYS) +
    (resolved ? ' in ' + resolved : '') + ', soonest first.';
  area.appendChild(meta);
  if (!items.length) {
    var emptyP = document.createElement('p');
    emptyP.textContent = resolved
      ? 'No grants in ' + resolved + ' close in the next ' + WINDOW_DAYS + ' days.'
      : 'No grants close in the next ' + WINDOW_DAYS + ' days.';
    area.appendChild(emptyP);
    return;
  }
  var table = document.createElement('table');
  var thead = document.createElement('thead');
  var headRow = document.createElement('tr');
  ['Deadline', 'Closes', 'Grant', 'Funder', 'Region'].forEach(function (label) {
    var th = document.createElement('th');
    th.textContent = label;
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  table.appendChild(thead);
  var tbody = document.createElement('tbody');
  items.forEach(function (g) {
    var tr = document.createElement('tr');
    var td1 = document.createElement('td');
    td1.textContent = g.deadline;
    var td2 = document.createElement('td');
    var n = daysUntil(g.deadline);
    td2.textContent = n <= 0 ? 'closes today' : 'in ' + n + ' day' + (n === 1 ? '' : 's');
    var td3 = document.createElement('td');
    var href = safeHref(g.url);
    if (href) {
      var a = document.createElement('a');
      a.href = href;
      a.textContent = g.title;
      a.rel = 'noopener';
      td3.appendChild(a);
    } else {
      td3.textContent = g.title;
    }
    var td4 = document.createElement('td');
    td4.textContent = g.funder;
    var td5 = document.createElement('td');
    td5.textContent = g.region;
    tr.append(td1, td2, td3, td4, td5);
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  area.appendChild(table);
  var foot = document.createElement('p');
  foot.className = 'stats';
  foot.textContent = 'Generated at dulabx-company.github.io/labs/grant-alerts/. ' +
    'Confirm every date with the funder before you apply.';
  area.appendChild(foot);
}

// Regenerate the sheet from the current screen, then print. The sheet
// always reflects the visible digest (even when it is empty), so a print
// never silently shows another region's grants.
function printSummary() {
  renderPrintSummary();
  var status = shareNote;
  if (status) status.textContent = 'Opening the print view for your one-page alerts summary.';
  if (typeof window !== 'undefined' && window.print) window.print();
  return { ok: true };
}

var DATA = digestItems(bundledData()) || [];
var FULL_DATA = rawItems(bundledData()) || [];
var rowsBody = document.getElementById('rows');
var count = document.getElementById('count');
var empty = document.getElementById('empty');
var hint = document.getElementById('hint');
var scope = document.getElementById('scope');
var regionSelect = document.getElementById('region');
var windowSelect = document.getElementById('window');
var calendarLink = document.getElementById('calendar-link');
var icsDownload = document.getElementById('ics-download');
var icsHint = document.getElementById('ics-hint');
var DESIRED_REGION = regionFromUrl();
var DESIRED_WINDOW = windowFromUrl();
var activeRegion = '';
var builderRegionSelect = document.getElementById('ics-builder-region');
var builderWindowInput = document.getElementById('ics-builder-window');
var builderDownload = document.getElementById('ics-builder-download');
var builderHint = document.getElementById('ics-builder-hint');

function resolvedRegion() {
  return resolveRegionParam(DESIRED_REGION, distinctRegions(DATA));
}

function resolvedWindow() {
  var n = parseInt(DESIRED_WINDOW, 10);
  return (WINDOW_OPTIONS.indexOf(n) !== -1) ? n : 30;
}

function visibleItems() {
  var resolved = resolvedRegion();
  activeRegion = resolved;
  if (resolved === null) return [];
  return filterByRegion(DATA, resolved);
}

function syncRegionOptions() {
  if (!regionSelect) return;
  var buckets = regionBuckets(DATA);
  var current = resolvedRegion();
  activeRegion = current;
  // Invalid (fail-closed) selections reset the <select> to All regions for
  // display only; DESIRED_REGION still holds the bad value so the digest
  // stays empty until the reader picks a valid region.
  var shown = current === null ? '' : current;
  // Rebuild options with textContent only (never innerHTML).
  if (regionSelect.replaceChildren) regionSelect.replaceChildren();
  else regionSelect.textContent = '';
  buckets.forEach(function (b) {
    var opt = document.createElement('option');
    opt.value = b.value;
    opt.textContent = b.label;
    regionSelect.append(opt);
  });
  regionSelect.value = shown;
  if (regionSelect._listenersAttached !== true && regionSelect.addEventListener) {
    regionSelect.addEventListener('change', function () {
      DESIRED_REGION = regionSelect.value || '';
      try {
        syncHashState();
      } catch (e) { /* URL sync is best-effort */ }
      render();
    });
    regionSelect._listenersAttached = true;
  }
}

function syncWindowOptions() {
  if (!windowSelect) return;
  var current = resolvedWindow();
  // Rebuild options with textContent only (never innerHTML).
  if (windowSelect.replaceChildren) windowSelect.replaceChildren();
  else windowSelect.textContent = '';
  WINDOW_OPTIONS.forEach(function (w) {
    var opt = document.createElement('option');
    opt.value = String(w);
    opt.textContent = w + ' days';
    windowSelect.append(opt);
  });
  windowSelect.value = String(current);
  if (windowSelect._listenersAttached !== true && windowSelect.addEventListener) {
    windowSelect.addEventListener('change', function () {
      DESIRED_WINDOW = windowSelect.value || '30';
      WINDOW_DAYS = resolvedWindow(); // update the global used by digestItems
      try {
        syncHashState();
      } catch (e) { /* URL sync is best-effort */ }
      // Re-filter DATA for the new window from FULL_DATA
      DATA = digestItems(FULL_DATA) || [];
      render();
    });
    windowSelect._listenersAttached = true;
  }
}

// Rebuild the builder's region options from the full dated dataset
// (Gulf/EU/Nordics buckets plus any other region present) and refresh the
// hint with the exact count the chosen region + window will hold.
// Fail-closed: an unknown builder region disables the download instead of
// silently exporting another region.
function syncBuilderOptions() {
  if (!builderRegionSelect || !builderDownload) return;
  var buckets = regionBuckets(FULL_DATA);
  var resolved = resolveRegionParam(builderRegion, distinctRegions(FULL_DATA));
  if (builderRegionSelect.replaceChildren) builderRegionSelect.replaceChildren();
  else builderRegionSelect.textContent = '';
  buckets.forEach(function (b) {
    var opt = document.createElement('option');
    opt.value = b.value;
    opt.textContent = b.label;
    builderRegionSelect.append(opt);
  });
  builderRegionSelect.value = resolved === null ? '' : resolved;
  if (builderWindowInput) builderWindowInput.value = String(clampWindowDays(builderWindow));
  if (builderRegionSelect._listenersAttached !== true && builderRegionSelect.addEventListener) {
    builderRegionSelect.addEventListener('change', function () {
      setBuilderRegion(builderRegionSelect.value || '');
      syncBuilderOptions();
    });
    builderRegionSelect._listenersAttached = true;
  }
  if (builderWindowInput && builderWindowInput._listenersAttached !== true && builderWindowInput.addEventListener) {
    builderWindowInput.addEventListener('change', function () {
      setBuilderWindow(builderWindowInput.value);
      syncBuilderOptions();
    });
    builderWindowInput._listenersAttached = true;
  }
  if (resolved === null) {
    builderDownload.hidden = true;
    if (builderHint) builderHint.textContent = 'Pick a valid region to build its calendar.';
    return;
  }
  var picked = windowItems(filterByRegion(FULL_DATA, resolved), builderWindow);
  builderDownload.hidden = false;
  builderDownload.textContent = 'Download ' + (resolved || 'all regions') + ' calendar (' +
    builderWindow + ' days, .ics)';
  if (builderHint) {
    builderHint.textContent = picked.length + ' grant deadline' + (picked.length === 1 ? '' : 's') +
      ' closing in the next ' + builderWindow + ' days' + (resolved ? ' in ' + resolved : '') +
      ' — file grant-alerts-builder-' + feedSlug(resolved, builderWindow) + '.ics.';
  }
}

function render() {
  var items = visibleItems();
  syncRegionOptions();
  syncWindowOptions();
  syncBuilderOptions();
  var regionNow = resolvedRegion();
  var windowNow = resolvedWindow();
  activeRegion = regionNow;
  var invalid = regionNow === null;
  // Update the scope text for the current window
  if (scope) {
    scope.textContent = 'Grants closing between ' + todayStr() + ' and ' + addDays(todayStr(), windowNow) + ', soonest first.';
  }
  rowsBody.textContent = '';
  items.forEach(function (g) {
    var tr = document.createElement('tr');
    var td1 = document.createElement('td');
    td1.className = 'date';
    td1.textContent = g.deadline;
    var td2 = document.createElement('td');
    td2.className = 'in';
    var n = daysUntil(g.deadline);
    td2.textContent = n <= 0 ? 'closes today' : 'in ' + n + ' day' + (n === 1 ? '' : 's');
    if (n <= 7) {
      var soon = document.createElement('span');
      soon.className = 'badge';
      soon.textContent = 'closing soon';
      td2.append(document.createTextNode(' '));
      td2.append(soon);
    }
    var td3 = document.createElement('td');
    var href = safeHref(g.url);
    if (href) {
      var a = document.createElement('a');
      a.href = href;
      a.textContent = g.title;
      a.rel = 'noopener';
      td3.append(a);
    } else {
      td3.textContent = g.title;
    }
    var td4 = document.createElement('td');
    td4.textContent = g.funder;
    var td5 = document.createElement('td');
    td5.textContent = g.region;
    tr.append(td1, td2, td3, td4, td5);
    rowsBody.append(tr);
  });
  if (invalid) {
    count.textContent = 'Unknown region "' + String(DESIRED_REGION) + '" — pick a region below.';
  } else {
    count.textContent = items.length + ' grant' + (items.length === 1 ? '' : 's') +
      ' closing in the next ' + windowNow + ' days' +
      (regionNow ? ' in ' + regionNow : '');
  }
  empty.hidden = items.length > 0;
  if (empty.textContent) {
    if (invalid) {
      empty.textContent = 'No grants in the selected region close in the next ' + windowNow + ' days.';
    } else {
      empty.textContent = regionNow
        ? 'No grants in ' + regionNow + ' close in the next ' + windowNow + ' days.'
        : 'No grants close in the next ' + windowNow + ' days.';
    }
  }
  if (calendarLink) {
    var calHref = invalid ? null : calendarHref(regionNow);
    if (calHref) {
      calendarLink.href = calHref;
      calendarLink.textContent = regionNow
        ? 'Open ' + regionNow + ' in Grant Deadline Calendar'
        : 'Open in Grant Deadline Calendar (all regions)';
      calendarLink.hidden = false;
    } else {
      calendarLink.href = '';
      calendarLink.hidden = true;
    }
  }
  if (icsDownload) {
    if (invalid) {
      icsDownload.hidden = true;
      if (icsHint) icsHint.textContent = 'Pick a valid region to download its calendar.';
    } else {
      icsDownload.hidden = false;
      icsDownload.textContent = 'Download ' + (regionNow || 'all regions') + ' calendar (.ics)';
      if (icsHint) {
        icsHint.textContent = items.length + ' grant deadline' + (items.length === 1 ? '' : 's') +
          ' closing in the next ' + windowNow + ' days' + (regionNow ? ' in ' + regionNow : '') +
          ' — file grant-alerts-' + feedSlug(regionNow) + '.ics.';
      }
    }
  }
  renderWatchlist();
}

// Fetch the live GrantScout feed. A failed fetch, an unusable shape or a
// bad HTTP status keeps the bundled snapshot (yesterday's truth is better
// than nothing). A reachable feed whose window holds zero grants is not a
// failure: it wins over the bundled snapshot and the digest shows the
// honest empty state, signposted to the reader.
function loadLive() {
  if (typeof fetch !== 'function') return Promise.resolve(DATA);
  return fetch(FEED_URL)
    .then(function (res) {
      if (!res.ok) throw new Error('grant feed HTTP ' + res.status);
      return res.json();
    })
    .then(function (raw) {
      var items = digestItems(raw);
      if (items === null) throw new Error('grant feed is not a grant list');
      var full = rawItems(raw);
      if (full && full.length) FULL_DATA = full;
      DATA = items;
      // Live visit: record this visit's visible set (grant ids + the region
      // set the dataset carries) for the next visit's watchlist
      // comparison. The watchlist UI keeps comparing against the previous
      // visit (watchSeen), so the record lands after the render decision.
      liveFeedOk = true;
      recordWatchVisit(DATA, distinctRegions(DATA));
      render();
      if (items.length === 0) {
        // Honest zero state: the live feed is reachable, the next
        // WINDOW_DAYS days simply hold no dated grant deadline. The
        // wider-window calendar builder below still works on the live
        // full list, so point the reader there instead of the stale
        // bundled snapshot.
        if (hint) hint.textContent = 'The live feed is reachable, but no grants close in the next ' +
          WINDOW_DAYS + ' days. Widen the window in the calendar builder below.';
      } else {
        if (hint) hint.textContent = '';
      }
      return DATA;
    })
    .catch(function (err) {
      if (window.console && console.warn) {
        console.warn('Live GrantScout feed unavailable, keeping bundled snapshot:', err && err.message);
      }
      if (hint) hint.textContent = 'Live GrantScout feed unavailable — showing the bundled snapshot.';
      // The bundled snapshot is not live data: re-render so the watchlist
      // area stays in its honest "waiting for the live feed" state.
      liveFeedOk = false;
      render();
      return DATA;
    });
}
refreshSubscribeUI();
if (icsDownload && icsDownload.addEventListener) {
  icsDownload.addEventListener('click', downloadICS);
}
if (builderDownload && builderDownload.addEventListener) {
  builderDownload.addEventListener('click', downloadBuilderICS);
}

// Share row + printable summary (parity with grant-proposal-outline):
// capture the handles, wire the buttons, and re-apply a pasted/back/
// forward hash exactly like the initial load.
shareBtn = document.getElementById('copy-link');
shareNote = document.getElementById('share-note');
printBtn = document.getElementById('print-summary');
printArea = document.getElementById('print-area');
if (shareBtn && shareBtn.addEventListener) {
  shareBtn.addEventListener('click', function () { copyShareLink(); });
}
if (printBtn && printBtn.addEventListener) {
  printBtn.addEventListener('click', printSummary);
}
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('hashchange', function () { applyHashState(); });
}
render();
var livePromise = loadLive();

// Exposed for the regression tests (tests/alerts.test.js).
window.GrantAlerts = {
  FEED_URL: FEED_URL,
  WINDOW_DAYS: WINDOW_DAYS,
  SUBSCRIBE_KEY: SUBSCRIBE_KEY,
  SUBSCRIBE_REGION_KEY: SUBSCRIBE_REGION_KEY,
  FIRST_VISIT_KEY: FIRST_VISIT_KEY,
  WATCH_KEY: WATCH_KEY,
  CALENDAR_BASE: CALENDAR_BASE,
  isEmailLike: isEmailLike,
  storedEmail: storedEmail,
  storedRegion: storedRegion,
  storeEmail: storeEmail,
  clearStoredEmail: clearStoredEmail,
  handleSubscribeSubmit: handleSubscribeSubmit,
  handleSubscribeRemove: handleSubscribeRemove,
  refreshSubscribeUI: refreshSubscribeUI,
  readWatchState: readWatchState,
  writeWatchState: writeWatchState,
  recordWatchVisit: recordWatchVisit,
  firstVisitDate: firstVisitDate,
  watchlistItems: watchlistItems,
  watchlistSlug: watchlistSlug,
  getWatchlistItems: getWatchlistItems,
  watchlistFileName: watchlistFileName,
  downloadWatchlistICS: downloadWatchlistICS,
  renderWatchlist: renderWatchlist,
  isLiveFeedOk: function () { return liveFeedOk; },
  safeHref: safeHref,
  isISODate: isISODate,
  digestItems: digestItems,
  daysUntil: daysUntil,
  addDays: addDays,
  distinctRegions: distinctRegions,
  isGulfRegion: isGulfRegion,
  isNordicRegion: isNordicRegion,
  regionBuckets: regionBuckets,
  grantsForRegion: grantsForRegion,
  resolveRegionParam: resolveRegionParam,
  filterByRegion: filterByRegion,
  calendarHref: calendarHref,
  regionFromUrl: regionFromUrl,
  icsEscape: icsEscape,
  fold: fold,
  regionSlug: regionSlug,
  feedSlug: feedSlug,
  toICS: toICS,
  downloadICS: downloadICS,
  rawItems: rawItems,
  clampWindowDays: clampWindowDays,
  windowItems: windowItems,
  ICS_WINDOW_MIN: ICS_WINDOW_MIN,
  ICS_WINDOW_MAX: ICS_WINDOW_MAX,
  ICS_WINDOW_DEFAULT: ICS_WINDOW_DEFAULT,
  setBuilderRegion: setBuilderRegion,
  getBuilderRegion: getBuilderRegion,
  setBuilderWindow: setBuilderWindow,
  getBuilderWindow: getBuilderWindow,
  buildICS: buildICS,
  downloadBuilderICS: downloadBuilderICS,
  syncBuilderOptions: syncBuilderOptions,
  visibleItems: visibleItems,
  setRegion: function (v) { DESIRED_REGION = v || ''; render(); },
  getRegion: function () { return resolveRegionParam(DESIRED_REGION, distinctRegions(DATA)); },
  syncRegionOptions: syncRegionOptions,
  render: render,
  hashState: hashState,
  encodeHashState: encodeHashState,
  cleanHashRegion: cleanHashRegion,
  currentHashState: currentHashState,
  syncHashState: syncHashState,
  shareUrlFor: shareUrlFor,
  copyShareLink: copyShareLink,
  applyHashState: applyHashState,
  printSummary: printSummary,
  printSummaryText: printSummaryText,
  renderPrintSummary: renderPrintSummary,
  getData: function () { return DATA; },
  getFullData: function () { return FULL_DATA; },
  ready: livePromise,
};
