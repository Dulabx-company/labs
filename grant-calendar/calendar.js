'use strict';
// Renders the grant deadlines and builds per-region ICS files (RFC 5545,
// all-day events). The region select offers All / Gulf / EU / Nordics
// (plus any other region the feed carries); the table and the download
// always cover exactly the grants in the selected bucket, and the
// downloaded file is named grant-deadlines-<region>.ics. A ?region=
// deep link (read by `regionFromURL`) pre-selects the matching bucket;
// an unknown region value is rejected ("fail-closed") so a typo'd or
// hostile link can never silently filter, or leak, a different bucket.
// Shareable URL-hash state (#region=, parity with the other labs tools):
// the current region rides live in the hash, so copying the address bar
// at any moment shares exactly what is on screen, and a pasted link (or
// back/forward) re-applies it. The legacy ?region= query still reads
// (hash wins) and keeps syncing, so every published link keeps working;
// the hash is never sent to a server. A printable one-page summary
// mirrors the visible rows (https-only, fail-closed on an unknown
// region like the page itself).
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
var shareBtn = document.getElementById('copy-link');
var shareNote = document.getElementById('share-note');
var printBtn = document.getElementById('print-summary');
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

// ?region= deep link, read once. pendingRegion is the raw bucket value it
// names (or null when there is no usable parameter); it is cleared as soon
// as the reader picks a region in the select, so the deep link only ever
// steers the first paint. The #region= hash is merged under the same rule
// (hash wins per field), so a hash link and the legacy query link share
// one fail-closed path; the hash is never sent to a server.
var BAD_HASH_VALUE = '\u0001';
var pendingRegion;
try {
  pendingRegion = mergedRegion(
    (typeof location !== 'undefined' && location && location.search) || '',
    locHash());
} catch (e) {
  pendingRegion = null;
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

// Raw region value from a '?'/'#' string (null when the key is absent).
// Malformed encodings yield the BAD_HASH_VALUE sentinel so callers stay
// fail-closed instead of widening to every region; control characters
// are stripped and over-long values fail closed too.
function rawRegion(s) {
  if (typeof s !== 'string') return null;
  var str = s;
  if (str.charAt(0) === '?' || str.charAt(0) === '#') str = str.slice(1);
  if (!str) return null;
  var parts = str.split('&');
  for (var i = 0; i < parts.length; i++) {
    var kv = parts[i].split('=');
    if (kv[0] !== 'region') continue;
    var raw = '';
    try {
      raw = decodeURIComponent(kv.slice(1).join('='));
    } catch (e) {
      return BAD_HASH_VALUE;
    }
    var cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim();
    return cleaned.length <= 80 ? cleaned : BAD_HASH_VALUE;
  }
  return null;
}

function canonicalRegion(value) {
  if (value === BAD_HASH_VALUE) return BAD_HASH_VALUE;
  // Reuse regionFromURL so hash and query share one canonicalisation
  // (buckets case-insensitively, country -> Gulf/Nordics, EU, all -> '').
  return regionFromURL('?region=' + encodeURIComponent(value));
}

// Merge query + hash (hash wins). Returns the legacy-style value: null
// when neither carries a region, '' for all regions, or the bucket /
// raw value to validate fail-closed.
function mergedRegion(query, hash) {
  var h = rawRegion(typeof hash === 'string' ? hash : locHash());
  if (h !== null) return canonicalRegion(h);
  var q = rawRegion(typeof query === 'string' ? query : '');
  return q === null ? null : canonicalRegion(q);
}

function encodeHashState(region) {
  if (typeof region !== 'string' || region === BAD_HASH_VALUE) return '';
  var cleaned = region.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (cleaned.length > 80) return '';
  return '#region=' + encodeURIComponent(cleaned);
}

function currentHashRegion() {
  var bad = invalidRegionFor(DATA, pendingRegion);
  return bad ? pendingRegion : regionSelect.value;
}

function shareQuery(region) {
  return '?region=' + encodeURIComponent(typeof region === 'string' ? region : '');
}

function setHashState(region) {
  var hash = encodeHashState(region);
  var query = shareQuery(typeof region === 'string' && region !== BAD_HASH_VALUE ? region : '');
  try {
    var win = typeof window !== 'undefined' ? window : null;
    var hist = win && win.history ? win.history : null;
    var loc = (typeof location !== 'undefined' && location) ||
      (win && win.location) || null;
    if (hist && hist.replaceState && loc) {
      var path = typeof loc.pathname === 'string' && loc.pathname
        ? loc.pathname : '/labs/grant-calendar/';
      hist.replaceState(hist.state || null, '', path + query + hash);
      return true;
    }
  } catch (e) { /* fall through */ }
  try {
    if (typeof location !== 'undefined' && location) location.hash = hash;
  } catch (e) { /* fall through */ }
  return false;
}

function syncHashState() {
  return setHashState(currentHashRegion());
}

function shareUrlFor(region) {
  var hash = encodeHashState(typeof region === 'string' ? region : currentHashRegion());
  var here = '';
  try {
    var wl = (typeof window !== 'undefined' && window.location) ||
      (typeof location !== 'undefined' ? location : null);
    if (wl && typeof wl.href === 'string' && wl.href) here = wl.href.split('#')[0];
  } catch (e) { /* fall through */ }
  return (here || 'https://dulabx-company.github.io/labs/grant-calendar/') + hash;
}

function copyShareLink() {
  var url = shareUrlFor();
  syncHashState();
  function done(method) {
    if (shareNote) shareNote.textContent = 'Share link copied (' + method + ').';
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
    if (shareNote) shareNote.textContent = 'Copy the share link from the prompt.';
    return { ok: false, url: url };
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(url).then(function () { return done('clipboard'); }, fallback);
    }
  } catch (e) { /* fall through to the textarea fallback */ }
  return Promise.resolve(fallback());
}

// Apply a new hash (pasted link / back-forward): hash wins, and the
// legacy query keeps syncing. Returns false for a plain anchor (no
// region key) so the page keeps its current state.
function applyHashState(hash) {
  var raw = rawRegion(typeof hash === 'string' ? hash : locHash());
  if (raw === null) return false;
  pendingRegion = canonicalRegion(raw);
  if (regionSelect && typeof pendingRegion === 'string') {
    var values = regionBuckets(DATA).map(function (b) { return b.value; });
    if (values.indexOf(pendingRegion) !== -1) regionSelect.value = pendingRegion;
  }
  render();
  return true;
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
  renderPrintSummary();
}

// --- Printable one-page summary -------------------------------------------
// Plain-text snapshot of the current view, and the sheet behind the print
// stylesheet. Everything renders via textContent; the official link
// appears only when it passes safeHref. Fail-closed like the page: an
// unknown region prints the honest empty state, never another region's
// grants. Rolling rows are listed as rolling (list only, never dated).

function visibleRows() {
  var bad = invalidRegionFor(DATA, pendingRegion);
  if (bad) return { bad: bad, rows: [] };
  return { bad: null, rows: sorted(grantsForRegion(DATA, regionSelect.value)) };
}

function printSummaryText() {
  var v = visibleRows();
  var region = regionSelect.value;
  var lines = ['Grant Deadline Calendar', ''];
  if (v.bad) {
    lines.push('Unknown region "' + v.bad + '" — pick a region on the page.');
    return lines.join('\n');
  }
  var dated = v.rows.filter(function (g) { return isISODate(g.deadline); }).length;
  lines.push(dated + ' dated deadline' + (dated === 1 ? '' : 's') +
    (region === 'closing-soon' ? ' closing in the next 90 days'
      : region ? ' in ' + region : ' across all regions') +
    (v.rows.length > dated ? ' (+' + (v.rows.length - dated) + ' rolling, listed only)' : '') + '.');
  if (!v.rows.length) {
    lines.push('');
    lines.push(region
      ? 'No open deadlines in ' + region + ' yet.'
      : 'No open deadlines yet.');
    return lines.join('\n');
  }
  lines.push('');
  v.rows.forEach(function (g, i) {
    lines.push((i + 1) + '. ' + g.deadline + ' — ' + g.title + ' — ' + g.funder +
      (g.deadline === ROLLING ? ' (rolling)' : ''));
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
  h.textContent = 'Grant Deadline Calendar';
  area.appendChild(h);
  var v = visibleRows();
  var region = regionSelect.value;
  var meta = document.createElement('p');
  meta.className = 'stats';
  if (v.bad) {
    meta.textContent = 'Unknown region "' + v.bad + '" — pick a region on the page.';
    area.appendChild(meta);
    return;
  }
  var dated = v.rows.filter(function (g) { return isISODate(g.deadline); }).length;
  meta.textContent = dated + ' dated deadline' + (dated === 1 ? '' : 's') +
    (region === 'closing-soon' ? ' closing in the next 90 days'
      : region ? ' in ' + region : ' across all regions') +
    (v.rows.length > dated ? ' (+' + (v.rows.length - dated) + ' rolling, listed only)' : '') +
    ', soonest first.';
  area.appendChild(meta);
  if (!v.rows.length) {
    var emptyP = document.createElement('p');
    emptyP.textContent = region
      ? 'No open deadlines in ' + region + ' yet.'
      : 'No open deadlines yet.';
    area.appendChild(emptyP);
    return;
  }
  var table = document.createElement('table');
  var thead = document.createElement('thead');
  var headRow = document.createElement('tr');
  ['Deadline', 'Grant', 'Funder'].forEach(function (label) {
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
    td1.className = 'date';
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
    tr.appendChild(td1);
    tr.appendChild(td2);
    tr.appendChild(td3);
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  area.appendChild(table);
  var foot = document.createElement('p');
  foot.className = 'stats';
  foot.textContent = 'Generated at dulabx-company.github.io/labs/grant-calendar/. ' +
    'Deadlines come from the GrantScout public dataset; confirm every date with the funder before you apply.';
  area.appendChild(foot);
}

// Regenerate the sheet from the current screen, then print. The sheet
// always reflects the visible rows (even when empty), so a print never
// silently shows another region's grants.
function printSummary() {
  renderPrintSummary();
  if (shareNote) shareNote.textContent = 'Opening the print view for your one-page calendar summary.';
  try {
    var win = typeof window !== 'undefined' ? window : null;
    if (win && typeof win.print === 'function') win.print();
  } catch (e) { /* print is best-effort */ }
  return { ok: true };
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
  // A manual pick supersedes any ?region= deep link.
  pendingRegion = null;
  render();
  syncHashState();
});
download.addEventListener('click', downloadICS);
if (shareBtn) shareBtn.addEventListener('click', function () { copyShareLink(); });
if (printBtn) printBtn.addEventListener('click', function () { printSummary(); });
try {
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('hashchange', function () { applyHashState(); });
  }
} catch (e) { /* hashchange is best-effort */ }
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
  BAD_HASH_VALUE: BAD_HASH_VALUE,
  locHash: locHash,
  rawRegion: rawRegion,
  mergedRegion: mergedRegion,
  encodeHashState: encodeHashState,
  shareQuery: shareQuery,
  currentHashRegion: currentHashRegion,
  setHashState: setHashState,
  syncHashState: syncHashState,
  shareUrlFor: shareUrlFor,
  copyShareLink: copyShareLink,
  applyHashState: applyHashState,
  visibleRows: visibleRows,
  printSummaryText: printSummaryText,
  renderPrintSummary: renderPrintSummary,
  printSummary: printSummary,
};
