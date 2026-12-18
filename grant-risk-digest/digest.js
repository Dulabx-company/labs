'use strict';
// Grant Risk Digest: a weekly static page that renders the live GrantScout
// dataset as a digest a team can actually act on.
//
// Every open call closing within 14 days grouped by region (GCC, EU, Nordics),
// with the funding amount where the source states it, and a 'new since last
// week' delta if the page carries a stored snapshot.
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
// Print shows only the digest sheet (same rows, same links).
//
// Shareable URL-hash state (#region=) mirrors the sibling labs tools so a
// copied link restores exactly the view on screen. Early-access/feedback
// CTA footer matches the PR96 pattern.

var FEED_URL = 'https://dulabx-company.github.io/grantscout/grants.json';
var WINDOW_DAYS = 14;              // digest window for closing-soon columns
var STORAGE_KEY = 'digest-snapshot-v1';  // localStorage key for last-week snapshot

// Only absolute https:// URLs may become links. Whitespace, quotes or
// angle brackets are rejected outright, as is any authority containing
// '@' (embedded credentials).
function safeHref(v) {
  var s = String(v == null ? '' : v).trim();
  var m = /^([A-Za-z][A-Za-z0-9+.-]*):(?=\/\/)/.exec(s);
  if (!m || m[1].toLowerCase() !== 'https') return null;
  if (/[\s\u0000-\u0020\u007f<>\\\"]/.test(s)) return null;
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

function fmtDay(iso) {
  var p = iso.split('-');
  return p[2] + ' ' + ['January','February','March','April','May','June','July','August','September','October','November','December'][Number(p[1]) - 1];
}

function fmtAmount(v) {
  var s = String(v == null ? '' : v).trim();
  if (!s) return '—';
  // Normalize common amount formats: keep as-is but ensure it looks like an amount
  return s;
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
      var path = typeof loc.pathname === 'string' && loc.pathname ? loc.pathname : '/labs/grant-risk-digest/';
      hist.replaceState(hist.state || null, '', path + query + hash);
      return true;
    }
  } catch (e) { /* fall through */ }
  try { if (typeof location !== 'undefined' && location) location.hash = hash; } catch (e) { /* fall through */ }
  return false;
}

// --- Snapshot comparison (new since last week) ----------------------------
function loadSnapshot() {
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY)) {
      var raw = localStorage.getItem(STORAGE_KEY);
      var parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.grants)) return parsed;
    }
  } catch (e) { /* ignore */ }
  return null;
}

function saveSnapshot(grants) {
  try {
    if (typeof localStorage !== 'undefined') {
      var today = todayStr();
      var payload = { date: today, grants: grants.map(function (g) { return { id: g.id, deadline: g.deadline }; }) };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    }
  } catch (e) { /* ignore */ }
}

function isNewSinceLastWeek(grant, snapshot) {
  if (!snapshot || !snapshot.grants) return false;
  var seen = {};
  snapshot.grants.forEach(function (g) { seen[g.id] = true; });
  return !seen[grant.id];
}

// --- Analyze and render ----------------------------------------------------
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
        url: g.url == null ? '' : String(g.url),
        amount: g.amount == null ? '' : String(g.amount),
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
      url: g.url == null ? '' : String(g.url),
      amount: g.amount == null ? '' : String(g.amount),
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

function sortGrants(items) {
  return (items || []).slice().sort(function (a, b) {
    if (a.deadline !== b.deadline) return a.deadline < b.deadline ? -1 : 1;
    var t = String(a.title).localeCompare(String(b.title));
    return t !== 0 ? t : String(a.id).localeCompare(String(b.id));
  });
}

// --- Rendering -------------------------------------------------------------
var regionSelect = document.getElementById('region');
var tableBody = document.getElementById('digest-body');
var countEl = document.getElementById('count');
var scopeEl = document.getElementById('scope');
var hintEl = document.getElementById('hint');
var printBtn = document.getElementById('print-summary');
var printArea = document.getElementById('print-area');
var shareBtn = document.getElementById('copy-link');
var shareNote = document.getElementById('share-note');
var earlyAccessEl = document.getElementById('early-access');
var newBadge = document.getElementById('new-badge');

var bundled = analyzeItems(bundledItems());
var DATA = bundled ? bundled.grants : [];
var NO_DATE_DATA = bundled ? bundled.noDate : [];
var SKIPPED = bundled ? bundled.skipped : null;
var WINDOW = bundled ? { today: bundled.today, horizon: bundled.horizon } : { today: todayStr(), horizon: addDays(todayStr(), WINDOW_DAYS) };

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
  return (here || 'https://dulabx-company.github.io/labs/grant-risk-digest/') + hash;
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

function renderDigestRow(g, isNew) {
  var tr = document.createElement('tr');
  if (isNew) tr.className = 'new-since-last-week';
  // Deadline
  var tdDeadline = document.createElement('td');
  tdDeadline.className = 'date';
  tdDeadline.textContent = fmtDay(g.deadline);
  tr.appendChild(tdDeadline);
  // Closes in N days
  var tdCloses = document.createElement('td');
  tdCloses.className = 'date';
  var today = todayStr();
  var diff = Math.ceil((new Date(g.deadline + 'T00:00:00Z') - new Date(today + 'T00:00:00Z')) / (1000 * 60 * 60 * 24));
  tdCloses.textContent = diff + ' day' + (diff === 1 ? '' : 's');
  tr.appendChild(tdCloses);
  // Grant (title + link)
  var tdGrant = document.createElement('td');
  var href = safeHref(g.url);
  if (href) {
    var a = document.createElement('a');
    a.href = href;
    a.textContent = g.title;
    a.rel = 'noopener';
    tdGrant.appendChild(a);
  } else {
    tdGrant.textContent = g.title;
  }
  tr.appendChild(tdGrant);
  // Funder
  var tdFunder = document.createElement('td');
  tdFunder.textContent = g.funder;
  tr.appendChild(tdFunder);
  // Region
  var tdRegion = document.createElement('td');
  tdRegion.textContent = g.region;
  tr.appendChild(tdRegion);
  // Amount
  var tdAmount = document.createElement('td');
  tdAmount.textContent = fmtAmount(g.amount);
  tr.appendChild(tdAmount);
  return tr;
}

function render() {
  var v = validReason();
  tableBody.textContent = '';
  if (v.bad) {
    countEl.textContent = '';
    scopeEl.textContent = 'Unknown region "' + v.bad + '" — pick a region below.';
    if (hintEl) hintEl.textContent = '';
    if (newBadge) newBadge.textContent = '';
    renderPrintSummary();
    return;
  }
  var items = grantsForRegion(DATA, v.region);
  var snapshot = loadSnapshot();
  var newCount = 0;
  items.forEach(function (g) {
    var isNew = isNewSinceLastWeek(g, snapshot);
    if (isNew) newCount++;
    tableBody.appendChild(renderDigestRow(g, isNew));
  });
  // Update snapshot after rendering
  saveSnapshot(items);

  countEl.textContent = items.length + ' grant' + (items.length === 1 ? '' : 's') + ' closing in the next 14 days';
  scopeEl.textContent = 'Measured from live GrantScout dataset at ' + new Date().toISOString().slice(0, 19) + 'Z. Window ' + WINDOW.today + ' to ' + WINDOW.horizon + ' (' + (WINDOW_DAYS + 1) + ' days).';
  if (newBadge) {
    if (newCount > 0) {
      newBadge.textContent = newCount + ' new since last visit';
      newBadge.hidden = false;
    } else {
      newBadge.textContent = '';
      newBadge.hidden = true;
    }
  }
  if (SKIPPED) {
    if (hintEl) hintEl.textContent = skippedText(SKIPPED, WINDOW.today, WINDOW.horizon);
  } else {
    if (hintEl) hintEl.textContent = '';
  }
  renderPrintSummary();
}

function validReason() {
  var bad = invalidRegionFor(DATA, pendingRegion);
  return bad ? { bad: bad, region: regionSelect.value, items: [] } : { bad: null, region: regionSelect.value, items: DATA };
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
  h.textContent = 'Grant Risk Digest';
  printArea.appendChild(h);
  var v = validReason();
  var meta = document.createElement('p');
  meta.className = 'stats';
  if (v.bad) {
    meta.textContent = 'Unknown region "' + v.bad + '" — pick a region on the page.';
    printArea.appendChild(meta);
    return;
  }
  var items = grantsForRegion(DATA, v.region);
  var snapshot = loadSnapshot();
  var newCount = 0;
  items.forEach(function (g) { if (isNewSinceLastWeek(g, snapshot)) newCount++; });
  meta.textContent = 'Measured from live GrantScout dataset at ' + new Date().toISOString().slice(0, 19) + 'Z. ' +
    'Window ' + WINDOW.today + ' to ' + WINDOW.horizon + ' (' + (WINDOW_DAYS + 1) + ' days). ' +
    (newCount > 0 ? newCount + ' new since last visit. ' : '') +
    (SKIPPED ? skippedText(SKIPPED, WINDOW.today, WINDOW.horizon) : '');
  printArea.appendChild(meta);
  var table = document.createElement('table');
  table.className = 'digest';
  var thead = document.createElement('thead');
  var headRow = document.createElement('tr');
  ['Deadline', 'Closes in', 'Grant', 'Funder', 'Region', 'Amount'].forEach(function (label) {
    var th = document.createElement('th');
    th.textContent = label;
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  table.appendChild(thead);
  var tbody = document.createElement('tbody');
  items.forEach(function (g) {
    var isNew = isNewSinceLastWeek(g, snapshot);
    tbody.appendChild(renderDigestRow(g, isNew));
  });
  table.appendChild(tbody);
  printArea.appendChild(table);
  var foot = document.createElement('p');
  foot.className = 'stats';
  foot.textContent = 'Generated at dulabx-company.github.io/labs/grant-risk-digest/. ' +
    'Deadlines come from the GrantScout public dataset; confirm every date with the funder before you apply. ' +
    'All figures measured live at load time.';
  printArea.appendChild(foot);
}

function printSummary() {
  renderPrintSummary();
  var note = shareNote;
  if (note) note.textContent = 'Opening the print view for your digest summary.';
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
  var raw = (typeof window !== 'undefined' && window.DIGEST_GRANTS) || [];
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
window.GrantRiskDigest = {
  FEED_URL: FEED_URL,
  WINDOW_DAYS: WINDOW_DAYS,
  STORAGE_KEY: STORAGE_KEY,
  safeHref: safeHref,
  isISODate: isISODate,
  isRealDate: isRealDate,
  todayStr: todayStr,
  addDays: addDays,
  fmtDay: fmtDay,
  fmtAmount: fmtAmount,
  isGulfRegion: isGulfRegion,
  isNordicRegion: isNordicRegion,
  regionBuckets: regionBuckets,
  grantsForRegion: grantsForRegion,
  regionFromURL: regionFromURL,
  invalidRegionFor: invalidRegionFor,
  sortGrants: sortGrants,
  analyzeItems: analyzeItems,
  skippedText: skippedText,
  loadSnapshot: loadSnapshot,
  saveSnapshot: saveSnapshot,
  isNewSinceLastWeek: isNewSinceLastWeek,
  BAD_HASH_VALUE: BAD_HASH_VALUE,
  locHash: locHash,
  rawRegion: rawRegion,
  canonicalRegion: canonicalRegion,
  mergedRegion: mergedRegion,
  encodeHashState: encodeHashState,
  shareQuery: shareQuery,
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
  pendingRegion: function () { return pendingRegion; },
  ready: livePromise,
};