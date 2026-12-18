'use strict';
// Grant Deadline Risk Dashboard: a region-over-time risk table built from the
// live GrantScout dataset. Per region (GCC, EU, Nordics) it shows:
//
//   • calls closing within 7 / 14 / 30 days
//   • how many grants publish no closing date (missing/invalid/rolling)
//   • the busiest single deadline week (Monday-start week with most deadlines)
//
// Data source: the live GrantScout feed
// (https://dulabx-company.github.io/grantscout/grants.json) is fetched first
// so this page never drifts from GrantScout. The bundled grants.js snapshot
// is only a fallback, used if the fetch fails. No numbers are invented:
// every figure is measured from the live (or bundled) dataset at load time
// and labeled with the measurement window.
//
// Rendering is textContent-only (never innerHTML). Only absolute https://
// URLs become links — URLs with embedded credentials (userinfo) are rejected
// too, because the host a reader sees is not the host the link opens.
// Print shows only the risk table sheet (same rows, same links).
//
// Shareable URL-hash state (#region=) mirrors the wall-calendar / grant-alerts
// pattern so a copied link restores exactly the view on screen. Early-access/
// feedback CTA footer matches the PR96 pattern.

var FEED_URL = 'https://dulabx-company.github.io/grantscout/grants.json';
var WINDOW_DAYS = 30;              // risk window for 7/14/30-day columns
var WEEKLY_HORIZON_DAYS = 365;     // weekly histogram scans 1 year ahead

// Only absolute https:// URLs may become links. Whitespace, quotes or
// angle brackets are rejected outright, as is any authority containing
// '@' (embedded credentials).
function safeHref(v) {
  var s = String(v == null ? '' : v).trim();
  var m = /^([A-Za-z][A-Za-z0-9+.-]*):(?=\/\/)/.exec(s);
  if (!m || m[1].toLowerCase() !== 'https') return null;
  if (/[\s\u0000-\u0020\u007f<>\\"]/.test(s)) return null;
  var authority = s.slice(s.indexOf('://') + 3).split(/[/?#]/, 1)[0];
  if (!authority || authority.indexOf('@') !== -1) return null;
  return s;
}

function isISODate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function isRealDate(s) {
  if (!isISODate(s)) return false;
  var d = new Date(s + 'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function addDays(dateStr, days) {
  var d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// UTC weekday for an ISO date: 0 = Sunday ... 6 = Saturday.
function weekdayOf(dateStr) {
  return new Date(dateStr + 'T00:00:00Z').getUTCDay();
}

// Monday-start week key for a date: ISO string of the week's Monday.
function weekMonday(dateStr) {
  var wd = weekdayOf(dateStr);      // 0 Sun .. 6 Sat
  var offset = (wd + 6) % 7;        // Monday = 0
  return addDays(dateStr, -offset);
}

function sortGrants(items) {
  return (items || []).slice().sort(function (a, b) {
    if (a.deadline !== b.deadline) return a.deadline < b.deadline ? -1 : 1;
    var t = String(a.title).localeCompare(String(b.title));
    return t !== 0 ? t : String(a.id).localeCompare(String(b.id));
  });
}

// Analyse a raw payload into { grants, noDate, skipped }.
// Every input row is accounted for exactly once:
//   kept (valid ISO deadline in window),
//   noDate (missing/invalid/rolling deadline),
//   skipped (past / outside window / duplicate / incomplete).
function analyzeItems(raw) {
  var list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.grants) ? raw.grants : null);
  if (!list) return null;
  var today = todayStr();
  var horizon = addDays(today, WINDOW_DAYS);
  var counts = { total: list.length, kept: 0, noDate: 0, incomplete: 0, past: 0, outside: 0, duplicate: 0 };
  var seenIds = {};
  var out = [];
  var noDateList = [];
  list.forEach(function (g) {
    if (!g || typeof g !== 'object' || !g.id || !g.title || !g.funder || !g.region) {
      counts.incomplete++;
      return;
    }
    var deadline = String(g.deadline == null ? '' : g.deadline).trim();
    if (!isRealDate(deadline)) {
      counts.noDate++;
      noDateList.push({
        id: String(g.id),
        title: String(g.title),
        funder: String(g.funder),
        region: String(g.region),
        deadline: deadline,
        url: g.url == null ? '' : String(g.url)
      });
      return;
    }
    if (deadline < today) { counts.past++; return; }
    if (deadline > horizon) { counts.outside++; return; }
    var id = String(g.id);
    if (seenIds[id]) { counts.duplicate++; return; }
    seenIds[id] = true;
    out.push({
      id: id,
      title: String(g.title),
      funder: String(g.funder),
      region: String(g.region),
      deadline: deadline,
      url: g.url == null ? '' : String(g.url)
    });
  });
  counts.kept = out.length;
  return {
    grants: sortGrants(out),
    noDate: noDateList,
    skipped: counts,
    today: today,
    horizon: horizon
  };
}

// Region buckets mirroring grant-calendar/calendar.js and grant-alerts.
var GULF_REGIONS = {
  'GCC': true, 'Saudi Arabia': true, 'UAE': true, 'Qatar': true,
  'Oman': true, 'Kuwait': true, 'Bahrain': true
};
var NORDICS_REGIONS = {
  'Nordics': true, 'Nordic': true, 'Denmark': true, 'Norway': true,
  'Finland': true, 'Sweden': true, 'Iceland': true
};
var GULF_REGIONS_LOWER = {
  'gcc': true, 'saudi arabia': true, 'uae': true, 'qatar': true,
  'oman': true, 'kuwait': true, 'bahrain': true
};
var NORDICS_REGIONS_LOWER = {
  'nordics': true, 'nordic': true, 'denmark': true, 'norway': true,
  'finland': true, 'sweden': true, 'iceland': true
};

function isGulfRegion(region) { return Object.prototype.hasOwnProperty.call(GULF_REGIONS, String(region)); }
function isNordicRegion(region) { return Object.prototype.hasOwnProperty.call(NORDICS_REGIONS, String(region)); }
function isGulfRegionLower(region) { return Object.prototype.hasOwnProperty.call(GULF_REGIONS_LOWER, String(region).trim().toLowerCase()); }
function isNordicRegionLower(region) { return Object.prototype.hasOwnProperty.call(NORDICS_REGIONS_LOWER, String(region).trim().toLowerCase()); }

var REGION_BUCKETS = [
  { value: '', label: 'All regions' },
  { value: 'Gulf', label: 'GCC' },
  { value: 'EU', label: 'EU' },
  { value: 'Nordics', label: 'Nordics' },
];

function distinctRegions(items) {
  var seen = {};
  var out = [];
  (items || []).forEach(function (g) {
    if (g && g.region && !seen[g.region]) { seen[g.region] = true; out.push(g.region); }
  });
  out.sort(function (a, b) { return a.localeCompare(b); });
  return out;
}

function regionBuckets(items) {
  var present = distinctRegions(items);
  var buckets = REGION_BUCKETS.slice().filter(function (b) {
    if (b.value === 'Gulf') return present.some(isGulfRegion);
    if (b.value === 'EU') return present.indexOf('EU') !== -1;
    if (b.value === 'Nordics') return present.some(isNordicRegion);
    return true;
  });
  present.forEach(function (r) {
    if (isGulfRegion(r) || isNordicRegion(r) || r === 'EU') return;
    buckets.push({ value: r, label: r });
  });
  return buckets;
}

function grantsForRegion(items, value) {
  if (!value) return (items || []).slice();
  if (value === 'Gulf') return (items || []).filter(function (g) { return isGulfRegion(g.region); });
  if (value === 'Nordics') return (items || []).filter(function (g) { return isNordicRegion(g.region); });
  return (items || []).filter(function (g) { return g.region === value; });
}

function noDateForRegion(items, value) {
  if (!value) return (items || []).slice();
  if (value === 'Gulf') return (items || []).filter(function (g) { return isGulfRegion(g.region); });
  if (value === 'Nordics') return (items || []).filter(function (g) { return isNordicRegion(g.region); });
  return (items || []).filter(function (g) { return g.region === value; });
}

function regionFromURL(search) {
  var s = typeof search === 'string' ? search : '';
  if (s.charAt(0) === '?') s = s.slice(1);
  var parts = s.split('&');
  for (var i = 0; i < parts.length; i++) {
    var kv = parts[i].split('=');
    if (kv[0] !== 'region') continue;
    var raw = '';
    try { raw = decodeURIComponent(kv.slice(1).join('=')); } catch (e) { return null; }
    var value = raw.trim();
    if (value === '') return '';
    var lower = value.toLowerCase();
    for (var j = 0; j < REGION_BUCKETS.length; j++) {
      if (REGION_BUCKETS[j].value.toLowerCase() === lower) return REGION_BUCKETS[j].value;
    }
    if (lower === 'all') return '';
    if (lower === 'eu') return 'EU';
    if (lower === 'gcc') return 'Gulf';
    if (isGulfRegionLower(value)) return 'Gulf';
    if (isNordicRegionLower(value)) return 'Nordics';
    return value;
  }
  return null;
}

// Fail-closed: a pending region the current data does not offer is invalid.
function invalidRegionFor(items, pending) {
  if (typeof pending !== 'string' || pending === '') return null;
  var values = regionBuckets(items).map(function (b) { return b.value; });
  return values.indexOf(pending) === -1 ? pending : null;
}

// --- URL hash state (#region=, parity with sibling labs tools) -----------
var BAD_HASH_VALUE = '\u0001';
var pendingRegion;
try {
  pendingRegion = mergedRegion(
    (typeof location !== 'undefined' && location && location.search) || '',
    locHash());
} catch (e) { pendingRegion = null; }

function locHash() {
  try {
    if (typeof location !== 'undefined' && location && typeof location.hash === 'string') return location.hash;
    if (typeof window !== 'undefined' && window.location && typeof window.location.hash === 'string') return window.location.hash;
  } catch (e) { /* fall through */ }
  return '';
}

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
    try { raw = decodeURIComponent(kv.slice(1).join('=')); } catch (e) { return BAD_HASH_VALUE; }
    var cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim();
    return cleaned.length <= 80 ? cleaned : BAD_HASH_VALUE;
  }
  return null;
}

function canonicalRegion(value) {
  if (value === BAD_HASH_VALUE) return BAD_HASH_VALUE;
  return regionFromURL('?region=' + encodeURIComponent(value));
}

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

function shareQuery(region) {
  return '?region=' + encodeURIComponent(typeof region === 'string' ? region : '');
}

function setHashState(region) {
  var hash = encodeHashState(region);
  var query = shareQuery(typeof region === 'string' && region !== BAD_HASH_VALUE ? region : '');
  try {
    var win = typeof window !== 'undefined' ? window : null;
    var hist = win && win.history ? win.history : null;
    var loc = (typeof location !== 'undefined' && location) || (win && win.location) || null;
    if (hist && hist.replaceState && loc) {
      var path = typeof loc.pathname === 'string' && loc.pathname ? loc.pathname : '/labs/grant-deadline-risk/';
      hist.replaceState(hist.state || null, '', path + query + hash);
      return true;
    }
  } catch (e) { /* fall through */ }
  try { if (typeof location !== 'undefined' && location) location.hash = hash; } catch (e) { /* fall through */ }
  return false;
}

// --- Risk computation ------------------------------------------------------

// Count grants closing within N days (inclusive) for a region bucket.
function countWithin(grants, regionValue, days) {
  var today = todayStr();
  var horizon = addDays(today, days);
  return grantsForRegion(grants, regionValue).filter(function (g) {
    return g.deadline >= today && g.deadline <= horizon;
  }).length;
}

// Build weekly deadline histogram for a region bucket across WEEKLY_HORIZON_DAYS.
// Returns { busiestWeek: { monday, count }, weeks: [{ monday, count }, ...] }.
function weeklyHistogram(grants, regionValue) {
  var today = todayStr();
  var horizon = addDays(today, WEEKLY_HORIZON_DAYS);
  var regionGrants = grantsForRegion(grants, regionValue);
  var weekCounts = {};
  regionGrants.forEach(function (g) {
    if (g.deadline < today || g.deadline > horizon) return;
    var mon = weekMonday(g.deadline);
    weekCounts[mon] = (weekCounts[mon] || 0) + 1;
  });
  var weeks = Object.keys(weekCounts).sort().map(function (mon) {
    return { monday: mon, count: weekCounts[mon] };
  });
  var busiest = weeks.reduce(function (best, w) {
    if (!best || w.count > best.count) return w;
    return best;
  }, null);
  return { busiestWeek: busiest, weeks: weeks };
}

// Compute risk metrics for all region buckets.
function computeRiskMetrics(analyzed) {
  var grants = analyzed.grants;
  var today = analyzed.today;
  var horizon = analyzed.horizon;
  var buckets = regionBuckets(grants);
  var metrics = [];
  buckets.forEach(function (b) {
    var bucketValue = b.value;
    var bucketGrants = grantsForRegion(grants, bucketValue);
    var noDateBucket = noDateForRegion(analyzed.noDate, bucketValue);
    var within7 = countWithin(grants, bucketValue, 7);
    var within14 = countWithin(grants, bucketValue, 14);
    var within30 = countWithin(grants, bucketValue, 30);
    var noDateCount = noDateBucket.length;
    var weekly = weeklyHistogram(grants, bucketValue);
    metrics.push({
      region: b.label,
      value: bucketValue,
      within7: within7,
      within14: within14,
      within30: within30,
      noDateCount: noDateCount,
      busiestWeek: weekly.busiestWeek,
      totalInWindow: bucketGrants.length
    });
  });
  return { metrics: metrics, today: today, horizon: horizon };
}

// --- Rendering -------------------------------------------------------------

var regionSelect = document.getElementById('region');
var tableBody = document.getElementById('risk-body');
var countEl = document.getElementById('count');
var skippedEl = document.getElementById('skipped');
var hintEl = document.getElementById('hint');
var printBtn = document.getElementById('print-summary');
var printArea = document.getElementById('print-area');
var shareBtn = document.getElementById('copy-link');
var shareNote = document.getElementById('share-note');
var earlyAccessEl = document.getElementById('early-access');

var bundled = analyzeItems(bundledItems());
var DATA = bundled ? bundled.grants : [];
var NO_DATE_DATA = bundled ? bundled.noDate : [];
var SKIPPED = bundled ? bundled.skipped : null;
var WINDOW = bundled ? { today: bundled.today, horizon: bundled.horizon } : { today: todayStr(), horizon: addDays(todayStr(), WINDOW_DAYS) };
var RISK = bundled ? computeRiskMetrics(bundled) : { metrics: [], today: todayStr(), horizon: addDays(todayStr(), WINDOW_DAYS) };

function currentHashRegion() {
  var bad = invalidRegionFor(DATA, pendingRegion);
  return bad ? pendingRegion : regionSelect.value;
}

function syncHashState() { return setHashState(currentHashRegion()); }

function shareUrlFor(region) {
  var hash = encodeHashState(typeof region === 'string' ? region : currentHashRegion());
  var here = '';
  try {
    var wl = (typeof window !== 'undefined' && window.location) || (typeof location !== 'undefined' ? location : null);
    if (wl && typeof wl.href === 'string' && wl.href) here = wl.href.split('#')[0];
  } catch (e) { /* fall through */ }
  return (here || 'https://dulabx-company.github.io/labs/grant-deadline-risk/') + hash;
}

function copyShareLink() {
  var url = shareUrlFor();
  syncHashState();
  var note = shareNote;
  function done(method) { if (note) note.textContent = 'Share link copied (' + method + ').'; return { ok: true, url: url }; }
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
    if (note) note.textContent = 'Copy the share link from the prompt.';
    return { ok: false, url: url };
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(url).then(function () { return done('clipboard'); }, fallback);
    }
  } catch (e) { /* fall through to the textarea fallback */ }
  return Promise.resolve(fallback());
}

function fmtDay(iso) {
  var p = iso.split('-');
  return p[2] + ' ' + ['January','February','March','April','May','June','July','August','September','October','November','December'][Number(p[1]) - 1];
}

function renderRiskRow(m) {
  var tr = document.createElement('tr');
  // Region
  var tdRegion = document.createElement('td');
  tdRegion.className = 'region';
  tdRegion.textContent = m.region;
  tr.appendChild(tdRegion);
  // Within 7 days
  var td7 = document.createElement('td');
  td7.className = 'num';
  td7.textContent = m.within7;
  tr.appendChild(td7);
  // Within 14 days
  var td14 = document.createElement('td');
  td14.className = 'num';
  td14.textContent = m.within14;
  tr.appendChild(td14);
  // Within 30 days
  var td30 = document.createElement('td');
  td30.className = 'num';
  td30.textContent = m.within30;
  tr.appendChild(td30);
  // No closing date
  var tdNoDate = document.createElement('td');
  tdNoDate.className = 'num';
  tdNoDate.textContent = m.noDateCount;
  tr.appendChild(tdNoDate);
  // Busiest deadline week
  var tdBusy = document.createElement('td');
  tdBusy.className = 'busy';
  if (m.busiestWeek) {
    tdBusy.textContent = fmtDay(m.busiestWeek.monday) + ' week (' + m.busiestWeek.count + ' deadlines)';
  } else {
    tdBusy.textContent = '—';
  }
  tr.appendChild(tdBusy);
  // Total in window
  var tdTotal = document.createElement('td');
  tdTotal.className = 'num';
  tdTotal.textContent = m.totalInWindow;
  tr.appendChild(tdTotal);
  return tr;
}

function render() {
  var v = validReason();
  tableBody.textContent = '';
  if (v.bad) {
    countEl.textContent = 'Unknown region "' + v.bad + '" — pick a region below.';
    skippedEl.textContent = '';
    if (hintEl) hintEl.textContent = '';
    renderPrintSummary();
    return;
  }
  var metrics = RISK.metrics;
  var selected = metrics.find(function (m) { return m.value === v.region; });
  if (selected) {
    metrics.forEach(function (m) { tableBody.appendChild(renderRiskRow(m)); });
    countEl.textContent = 'Measured from live GrantScout dataset at ' + new Date().toISOString().slice(0, 19) + 'Z. Window ' + RISK.today + ' to ' + RISK.horizon + ' (' + (WINDOW_DAYS + 1) + ' days).';
  } else {
    countEl.textContent = 'No data for region "' + v.region + '".';
  }
  if (SKIPPED) skippedEl.textContent = skippedText(SKIPPED, RISK.today, RISK.horizon);
  if (hintEl) hintEl.textContent = '';
  renderPrintSummary();
}

function validReason() {
  var bad = invalidRegionFor(DATA, pendingRegion);
  return bad ? { bad: bad, region: regionSelect.value, metrics: [] } : { bad: null, region: regionSelect.value, metrics: RISK.metrics };
}

function skippedText(skipped, today, horizon) {
  if (!skipped) return '';
  var parts = [];
  if (skipped.incomplete) parts.push(skipped.incomplete + ' incomplete');
  if (skipped.noDate) parts.push(skipped.noDate + ' no closing date');
  if (skipped.past) parts.push(skipped.past + ' past');
  if (skipped.outside) parts.push(skipped.outside + ' outside the ' + WINDOW_DAYS + '-day window');
  if (skipped.duplicate) parts.push(skipped.duplicate + ' duplicate');
  return 'Checked ' + skipped.total + ' grants (' + today + ' to ' + horizon + '): ' +
    skipped.kept + ' in window; skipped ' + parts.join(', ') + '.';
}

function renderPrintSummary() {
  if (!printArea) return;
  printArea.textContent = '';
  var h = document.createElement('h2');
  h.textContent = 'Grant Deadline Risk Dashboard';
  printArea.appendChild(h);
  var v = validReason();
  var meta = document.createElement('p');
  meta.className = 'stats';
  if (v.bad) {
    meta.textContent = 'Unknown region "' + v.bad + '" — pick a region on the page.';
    printArea.appendChild(meta);
    return;
  }
  var metrics = RISK.metrics;
  var selected = metrics.find(function (m) { return m.value === v.region; });
  if (selected) {
    meta.textContent = 'Measured from live GrantScout dataset at ' + new Date().toISOString().slice(0, 19) + 'Z. ' +
      'Window ' + RISK.today + ' to ' + RISK.horizon + ' (' + (WINDOW_DAYS + 1) + ' days). ' +
      (SKIPPED ? skippedText(SKIPPED, RISK.today, RISK.horizon) : '');
    printArea.appendChild(meta);
    var table = document.createElement('table');
    table.className = 'risk';
    var thead = document.createElement('thead');
    var headRow = document.createElement('tr');
    ['Region', 'Within 7 days', 'Within 14 days', 'Within 30 days', 'No closing date', 'Busiest deadline week', 'Total in window'].forEach(function (label) {
      var th = document.createElement('th');
      th.textContent = label;
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);
    var tbody = document.createElement('tbody');
    metrics.forEach(function (m) { tbody.appendChild(renderRiskRow(m)); });
    table.appendChild(tbody);
    printArea.appendChild(table);
    var foot = document.createElement('p');
    foot.className = 'stats';
    foot.textContent = 'Generated at dulabx-company.github.io/labs/grant-deadline-risk/. ' +
      'Deadlines come from the GrantScout public dataset; confirm every date with the funder before you apply. ' +
      'All figures measured live at load time.';
    printArea.appendChild(foot);
  }
}

function printSummary() {
  renderPrintSummary();
  var note = shareNote;
  if (note) note.textContent = 'Opening the print view for your risk dashboard summary.';
  try {
    var win = typeof window !== 'undefined' ? window : null;
    if (win && typeof win.print === 'function') win.print();
  } catch (e) { /* print is best-effort */ }
  return { ok: true };
}

function populateRegions(items) {
  var previous = regionSelect.value;
  var buckets = regionBuckets(items);
  if (regionSelect.replaceChildren) regionSelect.replaceChildren();
  else regionSelect.textContent = '';
  buckets.forEach(function (b) {
    var o = document.createElement('option');
    o.value = b.value;
    o.textContent = b.label + ' (' + grantsForRegion(items, b.value).length + ')';
    regionSelect.append(o);
  });
  var values = buckets.map(function (b) { return b.value; });
  if (values.indexOf(previous) !== -1) regionSelect.value = previous;
  if (typeof pendingRegion === 'string' && values.indexOf(pendingRegion) !== -1) regionSelect.value = pendingRegion;
  syncHashState();
}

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

function bundledItems() {
  var raw = (typeof window !== 'undefined' && window.RISK_GRANTS) || [];
  return Array.isArray(raw) ? raw : [];
}

// Fetch the live GrantScout feed. Any failure (network, HTTP, unusable
// shape, or nothing left after filtering) keeps the bundled copy.
function loadLive() {
  if (typeof fetch !== 'function') return Promise.resolve(DATA);
  return fetch(FEED_URL)
    .then(function (res) {
      if (!res.ok) throw new Error('grant feed HTTP ' + res.status);
      return res.json();
    })
    .then(function (raw) {
      var analyzed = analyzeItems(raw);
      if (!analyzed || analyzed.grants.length === 0) throw new Error('grant feed returned no usable deadlines');
      DATA = analyzed.grants;
      NO_DATE_DATA = analyzed.noDate;
      SKIPPED = analyzed.skipped;
      WINDOW = { today: analyzed.today, horizon: analyzed.horizon };
      RISK = computeRiskMetrics(analyzed);
      populateRegions(DATA);
      render();
      return DATA;
    })
    .catch(function (err) {
      if (window.console && console.warn) {
        console.warn('Live GrantScout feed unavailable, keeping bundled deadlines:', err && err.message);
      }
      if (hintEl) hintEl.textContent = 'Live GrantScout feed unavailable — showing the bundled copy.';
      return DATA;
    });
}

if (regionSelect && typeof regionSelect.addEventListener === 'function') regionSelect.addEventListener('change', function () {
  pendingRegion = null;
  render();
  syncHashState();
});
if (printBtn) printBtn.addEventListener('click', function () { printSummary(); });
if (shareBtn) shareBtn.addEventListener('click', function () { copyShareLink(); });
try {
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('hashchange', function () { applyHashState(); });
  }
} catch (e) { /* hashchange is best-effort */ }

populateRegions(DATA);
render();
var livePromise = loadLive();

// Exposed for the regression tests.
window.RiskDashboard = {
  FEED_URL: FEED_URL,
  WINDOW_DAYS: WINDOW_DAYS,
  WEEKLY_HORIZON_DAYS: WEEKLY_HORIZON_DAYS,
  safeHref: safeHref,
  isISODate: isISODate,
  isRealDate: isRealDate,
  todayStr: todayStr,
  addDays: addDays,
  weekdayOf: weekdayOf,
  weekMonday: weekMonday,
  sortGrants: sortGrants,
  analyzeItems: analyzeItems,
  skippedText: skippedText,
  distinctRegions: distinctRegions,
  isGulfRegion: isGulfRegion,
  isNordicRegion: isNordicRegion,
  regionBuckets: regionBuckets,
  grantsForRegion: grantsForRegion,
  noDateForRegion: noDateForRegion,
  regionFromURL: regionFromURL,
  invalidRegionFor: invalidRegionFor,
  countWithin: countWithin,
  weeklyHistogram: weeklyHistogram,
  computeRiskMetrics: computeRiskMetrics,
  BAD_HASH_VALUE: BAD_HASH_VALUE,
  locHash: locHash,
  rawRegion: rawRegion,
  canonicalRegion: canonicalRegion,
  mergedRegion: mergedRegion,
  encodeHashState: encodeHashState,
  shareQuery: shareQuery,
  currentHashRegion: currentHashRegion,
  setHashState: setHashState,
  syncHashState: syncHashState,
  shareUrlFor: shareUrlFor,
  copyShareLink: copyShareLink,
  applyHashState: applyHashState,
  validReason: validReason,
  render: render,
  renderPrintSummary: renderPrintSummary,
  printSummary: printSummary,
  getData: function () { return DATA; },
  getNoDateData: function () { return NO_DATE_DATA; },
  getSkipped: function () { return SKIPPED; },
  getWindow: function () { return WINDOW; },
  getRisk: function () { return RISK; },
  pendingRegion: function () { return pendingRegion; },
  ready: livePromise,
};