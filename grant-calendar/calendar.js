'use strict';
// Renders the grant deadlines and builds per-region ICS files (RFC 5545,
// all-day events). The region select offers All / Gulf / EU / Nordics
// (plus any other region the feed carries); the table and the download
// always cover exactly the grants in the selected bucket, and the
// downloaded file is named grant-deadlines-<region>.ics. A ?region=
// deep link (read by `regionFromURL`) pre-selects the matching bucket;
// an unknown region value is rejected ("fail-closed") so a typo'd or
// hostile link can never silently filter, or leak, a different bucket.
//
// Data source: the live GrantScout feed
// (https://dulabx-company.github.io/grantscout/grants.json, ~740 grants) is
// fetched first so this calendar never drifts from GrantScout. The bundled
// grants.js / grants-gcc.js arrays are only a fallback, used if the fetch
// fails or returns nothing usable. Entries with a real ISO deadline in the
// past are dropped; "rolling" entries (no closing date) stay visible in the
// list but cannot become ICS events, so they are left out of downloads.
// Only absolute https links become links — anything else (javascript:,
// data:, protocol-relative, scheme-less) renders as plain text.

var FEED_URL = 'https://dulabx-company.github.io/grantscout/grants.json';
var ROLLING = 'rolling';

function combineGrants(a, b) {
  var seen = {};
  var out = [];
  (a || []).concat(b || []).forEach(function (g) {
    if (!seen[g.id]) {
      seen[g.id] = true;
      out.push(g);
    }
  });
  return out;
}

function bundledData() {
  return combineGrants(window.DEADLINE_GRANTS, window.GCC_DEADLINE_GRANTS);
}

var DATA = normalizeItems(bundledData()) || bundledData();
var regionSelect = document.getElementById('region');
var rowsBody = document.getElementById('rows');
var count = document.getElementById('count');
var empty = document.getElementById('empty');
var download = document.getElementById('download');
var hint = document.getElementById('hint');
var shareLink = document.getElementById('sharelink');
var shareNote = document.getElementById('share-note');
var printArea = document.getElementById('print-area');

// Only absolute https:// URLs may become links (or ICS URL lines). The value
// is assigned via the href property / escaped ICS text, never innerHTML, and
// whitespace, quotes or angle brackets are rejected outright. URLs with
// embedded credentials (https://user:pass@host/...) are rejected too: the
// host a reader sees is not the host the link opens.
function safeHref(v) {
  var s = String(v == null ? '' : v).trim();
  var m = /^([A-Za-z][A-Za-z0-9+.-]*):(?=\/\/)/.exec(s);
  if (!m || m[1].toLowerCase() !== 'https') return null;
  if (/[\s\u0000-\u0020\u007f<>"]/.test(s)) return null;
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

// Keep only entries the calendar can honestly show: an id, title, funder and
// region, plus either a future/today ISO deadline or an explicit "rolling".
// Returns null when the payload is not a grant list at all.
function normalizeItems(raw) {
  var list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.grants) ? raw.grants : null);
  if (!list) return null;
  var today = todayStr();
  var out = [];
  list.forEach(function (g) {
    if (!g || typeof g !== 'object') return;
    var deadline = String(g.deadline == null ? '' : g.deadline).trim();
    if (deadline !== ROLLING && !isISODate(deadline)) return;
    if (isISODate(deadline) && deadline < today) return;
    if (!g.id || !g.title || !g.funder || !g.region) return;
    out.push({
      id: String(g.id),
      title: String(g.title),
      funder: String(g.funder),
      region: String(g.region),
      deadline: deadline,
      url: g.url == null ? '' : String(g.url),
    });
  });
  return out;
}

function regions(data) {
  var seen = {};
  data.forEach(function (g) { seen[g.region] = true; });
  return Object.keys(seen).sort();
}

// Per-region ICS grouping from the live feed. The feed carries one row per
// country (EU, Saudi Arabia, UAE, Qatar, Oman, Kuwait, Bahrain, GCC,
// Denmark, Norway, Finland), but a calendar user wants three buckets:
// "Gulf" (every GCC member state plus the regional "GCC" label), "Nordics"
// (the five Nordic countries plus the regional "Nordics"/"Nordic" labels),
// and "EU". Anything else falls back to its own entry so a future region
// is never silently dropped from the downloads.
// Returns [{ value: '', label: 'All regions' }, { value: 'Gulf', label: 'Gulf' }, ...]
// where value '' means every grant, 'Gulf'/'Nordics'/'EU' means that bucket,
// and any other value is the exact region string it matches.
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
// bucket regardless of the case the sender used (SaudiArabia, DENMARK...).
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

// Canonical per-region buckets, in select order. `value` is what the
// region select, the ?region= deep link, and the download filename all
// share, so the table and the ICS download can never disagree. Values are
// matched case-insensitively by regionFromURL (EU, eu, Eu all work).
var REGION_BUCKETS = [
  { value: '', label: 'All regions' },
  { value: 'Gulf', label: 'Gulf' },
  { value: 'Nordics', label: 'Nordics' },
  { value: 'closing-soon', label: 'Closing soon (next 90 days)' },
];

function isClosingSoon(deadline) {
  // Keep only ISO-date deadlines that are today or in the future
  // and within the next 90 days (inclusive), excluding "rolling".
  if (deadline === ROLLING || !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) return false;
  var today = todayStr();
  // deadlines < today are already dropped by normalizeItems, but guard anyway
  if (deadline < today) return false;
  var soon = new Date();
  soon.setUTCDate(soon.getUTCDate() + 90);
  var soonStr = soon.toISOString().slice(0, 10);
  return deadline <= soonStr;
}

function regionBuckets(data) {
  var present = regions(data);
  var buckets = REGION_BUCKETS.slice();
  var gulfCount = data.filter(function (g) { return isGulfRegion(g.region); }).length;
  if (gulfCount === 0) {
    buckets = buckets.filter(function (b) { return b.value !== 'Gulf'; });
  }
  var nordicsCount = data.filter(function (g) { return isNordicRegion(g.region); }).length;
  if (nordicsCount === 0) {
    buckets = buckets.filter(function (b) { return b.value !== 'Nordics'; });
  }
  present.forEach(function (r) {
    if (isGulfRegion(r) || isNordicRegion(r)) return;
    buckets.push({ value: r, label: r });
  });
  return buckets;
}

function grantsForRegion(data, value) {
  if (!value) return data.slice();
  if (value === 'Gulf') {
    return data.filter(function (g) { return isGulfRegion(g.region); });
  }
  if (value === 'Nordics') {
    return data.filter(function (g) { return isNordicRegion(g.region); });
  }
  if (value === 'closing-soon') {
    return data.filter(function (g) { return isClosingSoon(g.deadline); });
  }
  return data.filter(function (g) { return g.region === value; });
}

function regionSlug(value) {
  if (value === 'Gulf') return 'gulf';
  if (value === 'Nordics') return 'nordics';
  if (value === 'closing-soon') return 'closing-soon';
  return value ? String(value).toLowerCase().replace(/[^a-z0-9-]/g, '-') : 'all';
}

// Read ?region= (deep link). Bucket values are matched case-insensitively
// and trimmed; a per-country value (Saudi Arabia, UAE, Denmark...) resolves
// to its canonical bucket (Gulf / Nordics) so a shared country link lands
// on the same view the select offers, and the table and ICS agree.
// Anything unknown returns null so the caller can reject it instead of
// guessing (fail-closed).
function regionFromURL(search) {
  var s = typeof search === 'string' ? search : '';
  if (s.charAt(0) === '?') s = s.slice(1);
  var parts = s.split('&');
  for (var i = 0; i < parts.length; i++) {
    var kv = parts[i].split('=');
    if (kv[0] !== 'region') continue;
    var raw = '';
    try {
      raw = decodeURIComponent(kv.slice(1).join('='));
    } catch (e) {
      return null;
    }
    var value = raw.trim();
    if (value === '') return '';
    var lower = value.toLowerCase();
    for (var j = 0; j < REGION_BUCKETS.length; j++) {
      if (REGION_BUCKETS[j].value.toLowerCase() === lower) {
        return REGION_BUCKETS[j].value;
      }
    }
    if (lower === 'all') return '';
    // EU is not in REGION_BUCKETS (it falls through as a feed region), so
    // canonicalise its case by hand.
    if (lower === 'eu') return 'EU';
    // Country values resolve to their canonical bucket (case-insensitive).
    if (isGulfRegionLower(value)) return 'Gulf';
    if (isNordicRegionLower(value)) return 'Nordics';
    return value;
  }
  return null;
}

function sorted(data) {
  return data.slice().sort(function (a, b) {
    var aDated = isISODate(a.deadline);
    var bDated = isISODate(b.deadline);
    if (aDated && bDated) {
      return a.deadline < b.deadline ? -1 : a.deadline > b.deadline ? 1 : a.title.localeCompare(b.title);
    }
    if (aDated) return -1;
    if (bDated) return 1;
    return a.title.localeCompare(b.title);
  });
}

// --- URL-hash share state (#region=, parity with labs PRs 81-87) ----------
// The region selection rides live in the hash, so copying the address bar at
// any moment shares exactly the view on screen, and a pasted link (or
// back/forward) re-applies it. The legacy ?region= deep link keeps reading
// (the hash wins) and keeps syncing, so every published link still works;
// the hash is never sent to a server. Only this page's own region value may
// ever appear in it; a malformed or unknown region fails closed, exactly
// like an unknown ?region= deep link.

// Raw key/value pairs from a '?'/ '#' string (no leading sigil assumed).
// Decoded once; malformed encodings yield the sentinel '\u0001' so a
// crafted value can only ever set this page's own fail-closed notice.
function rawParams(s) {
  var out = {};
  var str = typeof s === 'string' ? s : '';
  if (str.charAt(0) === '?' || str.charAt(0) === '#') str = str.slice(1);
  if (!str) return out;
  str.split('&').forEach(function (part) {
    var kv = part.split('=');
    var raw = '';
    try { raw = decodeURIComponent(kv.slice(1).join('=')); } catch (e) { raw = '\u0001'; }
    if (kv[0]) out[kv[0]] = raw;
  });
  return out;
}

// Hash values are reader-pasted, so strip control characters and cap the
// length; a decode-failure sentinel or an oversized value stays the
// sentinel instead of being stripped into a silently widening region.
function cleanHashRegion(v) {
  var s = String(v == null ? '' : v).trim();
  if (s === '\u0001') return s;
  s = s.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return s.length <= 80 ? s : '\u0001';
}

// Canonicalise a pasted region against the same allowlist as the legacy
// deep link: the named buckets case-insensitively, 'all' to no region,
// 'eu' to EU, and every Gulf/Nordic country to its canonical bucket.
// Anything else passes through and is rejected by invalidRegionFor.
function normalizeHashRegion(v) {
  var s = cleanHashRegion(v);
  if (s === '\u0001') return s;
  if (s === '') return '';
  var lower = s.toLowerCase();
  for (var i = 0; i < REGION_BUCKETS.length; i++) {
    if (REGION_BUCKETS[i].value.toLowerCase() === lower) return REGION_BUCKETS[i].value;
  }
  if (lower === 'all') return '';
  if (lower === 'eu') return 'EU';
  if (isGulfRegionLower(s)) return 'Gulf';
  if (isNordicRegionLower(s)) return 'Nordics';
  return s;
}

function hashStateFrom(params) {
  if (!params || !Object.prototype.hasOwnProperty.call(params, 'region')) return null;
  return { region: normalizeHashRegion(params.region) };
}

function hashState(hash) {
  return hashStateFrom(rawParams(typeof hash === 'string' ? hash : locHash()));
}

// Merge the legacy query and the hash per field (the hash wins). Neither
// carries the region key: null, and the page keeps its current state.
function mergedShare(queryStr, hashStr) {
  var q = regionFromURL(typeof queryStr === 'string' ? queryStr : '');
  var h = hashStateFrom(rawParams(typeof hashStr === 'string' ? hashStr : ''));
  if (h) return { region: h.region };
  return q === null ? null : { region: q };
}

function locHash() {
  try {
    if (typeof location !== 'undefined' && location && typeof location.hash === 'string') {
      return location.hash;
    }
    if (typeof window !== 'undefined' && window.location && typeof window.location.hash === 'string') {
      return window.location.hash;
    }
  } catch (e) { /* fall through */ }
  return '';
}

function encodeHashState(state) {
  var region = state && state.region != null ? cleanHashRegion(state.region) : null;
  if (region === '\u0001') region = null;
  if (region == null) return '';
  return '#region=' + encodeURIComponent(region);
}

function currentHashState() {
  // An invalid pending region is shared verbatim so the link reproduces the
  // page's fail-closed notice, never a guessed default.
  var bad = invalidRegionFor(DATA, pendingRegion);
  return { region: bad ? pendingRegion : (regionSelect ? regionSelect.value : '') };
}

function setHashState(state) {
  var hash = encodeHashState(state);
  var region = state && state.region != null && state.region !== '\u0001' ? state.region : '';
  var query = '?region=' + encodeURIComponent(region);
  try {
    var win = typeof window !== 'undefined' ? window : null;
    var loc = (typeof location !== 'undefined' && location) || (win && win.location) || null;
    if (win && win.history && win.history.replaceState && loc) {
      var path = typeof loc.pathname === 'string' && loc.pathname ? loc.pathname : '/labs/grant-calendar/';
      win.history.replaceState(win.history.state || null, '', path + query + hash);
      return true;
    }
  } catch (e) { /* fall through */ }
  try {
    if (typeof location !== 'undefined' && location) location.hash = hash;
  } catch (e) { /* fall through */ }
  return false;
}

function syncHashState() {
  return setHashState(currentHashState());
}

function shareUrlFor() {
  var hash = encodeHashState(currentHashState());
  var here = '';
  try {
    var wl = (typeof window !== 'undefined' && window.location) ||
      (typeof location !== 'undefined' ? location : null);
    if (wl && typeof wl.href === 'string' && wl.href) here = wl.href.split('#')[0];
  } catch (e) { /* fall through */ }
  return (here || 'https://dulabx-company.github.io/labs/grant-calendar/') + hash;
}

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
    var win = typeof window !== 'undefined' ? window : null;
    if (win && typeof win.prompt === 'function') win.prompt('Copy your share link:', url);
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

// Re-apply a pasted (or back/forward) hash. When the hash names a region it
// wins over the legacy query; otherwise the query's value stands. A plain
// anchor hash (no region key) leaves the current state untouched.
function applyHashState(hashStr) {
  var h = hashStateFrom(rawParams(typeof hashStr === 'string' ? hashStr : locHash()));
  if (h && h.region != null) {
    pendingRegion = h.region;
  } else {
    pendingRegion = regionFromURL((typeof location !== 'undefined' && location && location.search) || '');
  }
  if (regionSelect && typeof pendingRegion === 'string' &&
      regionBuckets(DATA).map(function (b) { return b.value; }).indexOf(pendingRegion) !== -1) {
    regionSelect.value = pendingRegion;
  }
  syncHashState();
  render();
}

// ?region= deep link, read once on load. The URL-hash share state wins per
// field; the legacy query still keeps working. pendingRegion holds the raw
// bucket value (null when neither URL names a region); it is cleared as
// soon as the reader picks a region in the select.
var pendingRegion;
try {
  pendingRegion = mergedShare(
    (typeof location !== 'undefined' && location && location.search) || '',
    (typeof location !== 'undefined' && location && location.hash) || '').region;
} catch (e) {
  pendingRegion = null;
}

// Fail-closed: a pending region the current data does not offer is invalid.
// Recomputed against the current buckets on every render, so a region that
// only exists in the live feed is not rejected against the bundled copy.
function invalidRegionFor(data, pending) {
  if (typeof pending !== 'string' || pending === '') return null;
  var values = regionBuckets(data).map(function (b) { return b.value; });
  return values.indexOf(pending) === -1 ? pending : null;
}

function render() {
  var badRegion = invalidRegionFor(DATA, pendingRegion);
  var region = badRegion ? null : regionSelect.value;
  var rows = badRegion ? [] : sorted(grantsForRegion(DATA, region));
  rowsBody.textContent = '';
  rows.forEach(function (g) {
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
    tr.append(td1, td2, td3);
    rowsBody.append(tr);
  });
  // Dated events only: rolling rows stay listed above but never reach the
  // ICS, so the count names that split instead of implying every row
  // downloads. The bucket value itself is unchanged (grantsForRegion owns it).
  var datedCount = rows.filter(function (g) { return isISODate(g.deadline); }).length;
  var rollingCount = rows.length - datedCount;
  if (badRegion) {
    count.textContent = 'Unknown region "' + badRegion + '" — pick a region below.';
  } else {
    count.textContent = rows.length + ' open deadline' + (rows.length === 1 ? '' : 's') +
      (region === 'closing-soon' ? ' closing in the next 90 days' : region ? ' in ' + region : ' across all regions') +
      ' (' + datedCount + ' dated' + (rollingCount ? ', ' + rollingCount + ' rolling (list only)' : '') + ')';
  }
  empty.hidden = rows.length > 0 || !!badRegion;
  if (shareLink) {
    // Sync the hash first so the link href and the address bar always agree.
    syncHashState();
    shareLink.href = shareUrlFor();
  }
}

// "All regions" is the first option so the select defaults to showing every
// region instead of silently picking the alphabetically-first one. After
// that come the per-region ICS buckets: Gulf (all GCC states grouped), EU,
// then any other region the feed carries, in sorted order. The select
// value is the bucket key grantsForRegion understands, so the table and
// the ICS download always cover exactly the same grants.
function populateRegions(data) {
  var previous = regionSelect.value;
  var buckets = regionBuckets(data);
  regionSelect.textContent = '';
  regionSelect.children.length = 0;
  buckets.forEach(function (b) {
    var o = document.createElement('option');
    o.value = b.value;
    var n = grantsForRegion(data, b.value).length;
    o.textContent = b.label + ' (' + n + ')';
    regionSelect.append(o);
  });
  var values = buckets.map(function (b) { return b.value; });
  if (values.indexOf(previous) !== -1) regionSelect.value = previous;
  if (typeof pendingRegion === 'string' && values.indexOf(pendingRegion) !== -1) {
    regionSelect.value = pendingRegion;
  }
  syncHashState();
}

// --- Printable one-page summary (parity with grant-calendar-ics) ---------
// A one-page sheet of the current view: the visible rows only (https-only
// links, safe DOM), and the fail-closed notice when the region is unknown.
// The sheet mirrors the table on screen, so a print never shows another
// region's grants.

function visibleRows() {
  var bad = invalidRegionFor(DATA, pendingRegion);
  if (bad) return { bad: bad, rows: [], region: pendingRegion };
  var region = regionSelect ? regionSelect.value : '';
  return { bad: null, rows: sorted(grantsForRegion(DATA, region)), region: region };
}

function printSummaryText() {
  var v = visibleRows();
  var lines = ['Grant Deadline Calendar — ' +
    (v.region ? 'region ' + v.region : 'all regions')];
  if (v.bad) {
    lines.push('Unknown region "' + v.bad + '" — pick a region on the page.');
    return lines.join('\n');
  }
  var dated = v.rows.filter(function (g) { return isISODate(g.deadline); }).length;
  var rolling = v.rows.length - dated;
  lines.push(dated + ' open deadline' + (dated === 1 ? '' : 's') +
    (v.region ? ' in ' + v.region : ' across all regions') +
    (rolling ? ', ' + rolling + ' rolling (list only)' : '') + '.');
  if (!v.rows.length) lines.push('No open deadlines yet.');
  v.rows.forEach(function (g, i) {
    lines.push((i + 1) + '. ' + g.deadline + ' — ' + g.title + ' — ' + g.funder +
      (g.deadline === ROLLING ? ' (rolling)' : ''));
    var href = safeHref(g.url);
    if (href) lines.push('   Official page: ' + href);
  });
  return lines.join('\n');
}

function renderPrintSummary() {
  if (!printArea) return;
  printArea.textContent = '';
  var v = visibleRows();
  var h2 = document.createElement('h2');
  h2.textContent = 'Grant Deadline Calendar' + (v.region ? ' — ' + v.region : ' — all regions');
  printArea.appendChild(h2);
  var meta = document.createElement('p');
  meta.className = 'stats';
  if (v.bad) {
    meta.textContent = 'Unknown region "' + v.bad + '" — pick a region on the page.';
    printArea.appendChild(meta);
    return;
  }
  var dated = v.rows.filter(function (g) { return isISODate(g.deadline); }).length;
  var rolling = v.rows.length - dated;
  meta.textContent = dated + ' open deadline' + (dated === 1 ? '' : 's') +
    (v.region ? ' in ' + v.region : ' across all regions') +
    (rolling ? ', ' + rolling + ' rolling (list only)' : '') + ', soonest first.';
  printArea.appendChild(meta);
  if (!v.rows.length) {
    var p = document.createElement('p');
    p.textContent = 'No open deadlines ' + (v.region ? 'in ' + v.region : 'yet') + '.';
    printArea.appendChild(p);
  } else {
    var table = document.createElement('table');
    var thead = document.createElement('thead');
    var headRow = document.createElement('tr');
    ['Deadline', 'Grant', 'Funder', 'Region'].forEach(function (label) {
      var th = document.createElement('th');
      th.textContent = label;
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);
    var tbody = document.createElement('tbody');
    v.rows.forEach(function (g) {
      var tr = document.createElement('tr');
      var td1 = document.createElement('td');
      td1.textContent = g.deadline;
      var td2 = document.createElement('td');
      var href = safeHref(g.url);
      if (href) {
        var a = document.createElement('a');
        a.href = href;
        a.textContent = g.title;
        a.rel = 'noopener';
        td2.appendChild(a);
      } else {
        td2.textContent = g.title;
      }
      var td3 = document.createElement('td');
      td3.textContent = g.funder;
      var td4 = document.createElement('td');
      td4.textContent = g.region + (g.deadline === ROLLING ? ' (rolling)' : '');
      tr.appendChild(td1);
      tr.appendChild(td2);
      tr.appendChild(td3);
      tr.appendChild(td4);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    printArea.appendChild(table);
  }
  var foot = document.createElement('p');
  foot.className = 'stats';
  foot.textContent = 'Generated at dulabx-company.github.io/labs/grant-calendar/. ' +
    'Deadlines come from the GrantScout public dataset; confirm every date with the funder before you apply.';
  printArea.appendChild(foot);
}

function printSummary() {
  renderPrintSummary();
  if (shareNote) shareNote.textContent = 'Opening the print view for your one-page calendar summary.';
  var win = typeof window !== 'undefined' ? window : null;
  if (win && typeof win.print === 'function') win.print();
  return { ok: true };
}

// --- ICS -------------------------------------------------------------------
function icsEscape(text) {
  return String(text == null ? '' : text)
    .replace(/\\/g, '\\\\')
    .replace(/([;,])/g, '\\$1')
    .replace(/\r\n|\r|\n/g, '\\n');
}

function fold(line) {
  // RFC 5545: physical lines stay within 75 octets; continuation lines
  // start with a space that counts toward the width. Cutting by JS
  // characters is not enough — multibyte characters (em dashes, accents)
  // would push a 75-character line past 75 octets — so cut on octet
  // boundaries, never inside a character.
  function charWidth(cp) {
    return cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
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
    var take = 0;
    var octets = 0;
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

function nextDay(dateStr) {
  var d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

function toICS(grants) {
  var stamp = new Date().toISOString().replace(/[-:.]/g, '').slice(0, 15) + 'Z';
  var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dulabx Labs//Grant Deadline Calendar//EN',
    'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  // Rolling grants have no closing date, so they cannot be all-day events.
  grants.filter(function (g) { return isISODate(g.deadline); }).forEach(function (g) {
    var href = safeHref(g.url);
    lines.push('BEGIN:VEVENT',
      'UID:' + icsEscape(g.id) + '@dulabx-labs',
      'DTSTAMP:' + stamp,
      'DTSTART;VALUE=DATE:' + g.deadline.replace(/-/g, ''),
      'DTEND;VALUE=DATE:' + nextDay(g.deadline),
      'SUMMARY:' + icsEscape(g.title + ' — deadline'),
      'DESCRIPTION:' + icsEscape(g.funder + '\n' + (href || '') + '\nSource dataset: GrantScout (Dulabx)'));
    if (href) lines.push('URL:' + href);
    lines.push('END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n');
}

function downloadICS() {
  // Fail-closed: an unknown ?region= must not produce an ICS at all.
  if (invalidRegionFor(DATA, pendingRegion)) return;
  var region = regionSelect.value;
  var grants = grantsForRegion(DATA, region);
  var blob = new Blob([toICS(sorted(grants))], { type: 'text/calendar;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'grant-deadlines-' + regionSlug(region) + '.ics';
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(a.href);
}

// Fetch the live GrantScout feed. Any failure (network, HTTP, unusable
// shape, or nothing left after filtering) keeps the bundled copy on screen.
function loadLive() {
  if (typeof fetch !== 'function') return Promise.resolve(DATA);
  return fetch(FEED_URL)
    .then(function (res) {
      if (!res.ok) throw new Error('grant feed HTTP ' + res.status);
      return res.json();
    })
    .then(function (raw) {
      var items = normalizeItems(raw);
      if (!items || items.length === 0) throw new Error('grant feed returned no usable deadlines');
      DATA = combineGrants(items, []);
      populateRegions(DATA);
      render();
      return DATA;
    })
    .catch(function (err) {
      if (window.console && console.warn) {
        console.warn('Live GrantScout feed unavailable, keeping bundled deadlines:', err && err.message);
      }
      if (hint) hint.textContent = 'Live GrantScout feed unavailable — showing the bundled copy.';
      return DATA;
    });
}

populateRegions(DATA);
regionSelect.addEventListener('change', function () {
  // A manual pick supersedes any ?region= deep link or #region= hash.
  pendingRegion = null;
  syncHashState();
  render();
});
download.addEventListener('click', downloadICS);
var copyBtn = document.getElementById('copy-link');
if (copyBtn) copyBtn.addEventListener('click', function () { copyShareLink(); });
var printBtn = document.getElementById('print-summary');
if (printBtn) printBtn.addEventListener('click', function () { printSummary(); });
if (typeof window !== 'undefined' && window.addEventListener) {
  // Back/forward or a pasted address re-applies the shared view.
  window.addEventListener('hashchange', function () { applyHashState(); });
}
render();
var livePromise = loadLive();

// Exposed for the regression tests (tests/calendar.test.js).
window.GrantCalendar = {
  FEED_URL: FEED_URL,
  safeHref: safeHref,
  isISODate: isISODate,
  normalizeItems: normalizeItems,
  sorted: sorted,
  toICS: toICS,
  icsEscape: icsEscape,
  regions: regions,
  isGulfRegion: isGulfRegion,
  isNordicRegion: isNordicRegion,
  regionFromURL: regionFromURL,
  invalidRegionFor: invalidRegionFor,
  pendingRegion: function () { return pendingRegion; },
  isClosingSoon: isClosingSoon,
  regionBuckets: regionBuckets,
  grantsForRegion: grantsForRegion,
  regionSlug: regionSlug,
  getData: function () { return DATA; },
  ready: livePromise,
  // URL-hash share state and the printable one-page summary.
  hashState: hashState,
  encodeHashState: encodeHashState,
  rawParams: rawParams,
  cleanHashRegion: cleanHashRegion,
  normalizeHashRegion: normalizeHashRegion,
  currentHashState: currentHashState,
  setHashState: setHashState,
  syncHashState: syncHashState,
  mergedShare: mergedShare,
  applyHashState: applyHashState,
  shareUrlFor: shareUrlFor,
  copyShareLink: copyShareLink,
  visibleRows: visibleRows,
  printSummaryText: printSummaryText,
  renderPrintSummary: renderPrintSummary,
  printSummary: printSummary,
};
