'use strict';
// Grant Deadline Wall Calendar: a printable next-30-days grid on the wall.
// The grid covers [today, today + 30] (31 calendar days, both ends
// inclusive), one cell per day, weeks starting Monday, grants soonest
// first inside each cell. A region/country filter narrows the grid using
// the same buckets as the Grant Deadline Calendar (All regions / Gulf /
// EU / Nordics, plus any other region the feed carries, matched exactly);
// the choice is shareable as ?region=<bucket> and, as the live link,
// #region=<bucket> in the URL hash (hash wins per field, both keep
// syncing, so every published link keeps working; the hash is never sent
// to a server). Unknown or empty regions fail closed: an honest empty
// grid, never another region's grants.
//
// Data source: the live GrantScout feed
// (https://dulabx-company.github.io/grantscout/grants.json) is fetched
// first so this page never drifts from GrantScout. The bundled grants.js
// snapshot (grants closing within 30 days at snapshot time) is only a
// fallback, used if the fetch fails. No deadlines are invented: entries
// with a missing/invalid date ("rolling", blanks, malformed strings),
// past-dated, out-of-window, duplicate-id and incomplete (no
// id/title/funder/region) rows are skipped and counted visibly on the
// page — never silently dropped without a number.
//
// Rendering is textContent-only (never innerHTML). Only absolute
// https:// URLs become links — URLs with embedded credentials (userinfo)
// are rejected too, because the host a reader sees is not the host the
// link opens. Print shows only the grid sheet (same rows, same links).

var FEED_URL = 'https://dulabx-company.github.io/grantscout/grants.json';
var WINDOW_DAYS = 30;

// Only absolute https:// URLs may become links. Whitespace, quotes or
// angle brackets are rejected outright, as is any authority containing
// '@' (embedded credentials).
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

// UTC weekday for an ISO date: 0 = Sunday … 6 = Saturday.
function weekdayOf(dateStr) {
  return new Date(dateStr + 'T00:00:00Z').getUTCDay();
}

function sortGrants(items) {
  return (items || []).slice().sort(function (a, b) {
    if (a.deadline !== b.deadline) return a.deadline < b.deadline ? -1 : 1;
    var t = String(a.title).localeCompare(String(b.title));
    return t !== 0 ? t : String(a.id).localeCompare(String(b.id));
  });
}

// Analyse a raw payload into { grants, skipped }. Every input row is
// accounted for exactly once: kept, or skipped for one visible reason.
// Reason order: not-an-object/incomplete -> missing-or-invalid-date ->
// past -> outside-window -> duplicate. Deadline "rolling" counts as
// missing-or-invalid (no date to put on a wall cell).
function analyzeItems(raw) {
  var list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.grants) ? raw.grants : null);
  if (!list) return null;
  var today = todayStr();
  var horizon = addDays(today, WINDOW_DAYS);
  var counts = { total: list.length, kept: 0, incomplete: 0, badDate: 0, past: 0, outside: 0, duplicate: 0 };
  var seenIds = {};
  var out = [];
  list.forEach(function (g) {
    if (!g || typeof g !== 'object' || !g.id || !g.title || !g.funder || !g.region) { counts.incomplete++; return; }
    var deadline = String(g.deadline == null ? '' : g.deadline).trim();
    if (!isRealDate(deadline)) { counts.badDate++; return; }
    if (deadline < today) { counts.past++; return; }
    if (deadline > horizon) { counts.outside++; return; }
    var id = String(g.id);
    if (seenIds[id]) { counts.duplicate++; return; }
    seenIds[id] = true;
    out.push({ id: id, title: String(g.title), funder: String(g.funder), region: String(g.region), deadline: deadline, url: g.url == null ? '' : String(g.url) });
  });
  counts.kept = out.length;
  return { grants: sortGrants(out), skipped: counts, today: today, horizon: horizon };
}

function skippedText(skipped, today, horizon) {
  if (!skipped) return '';
  var parts = [];
  if (skipped.incomplete) parts.push(skipped.incomplete + ' incomplete');
  if (skipped.badDate) parts.push(skipped.badDate + ' missing/invalid date');
  if (skipped.past) parts.push(skipped.past + ' past');
  if (skipped.outside) parts.push(skipped.outside + ' outside the 30-day window');
  if (skipped.duplicate) parts.push(skipped.duplicate + ' duplicate');
  return 'Checked ' + skipped.total + ' grants (' + today + ' to ' + horizon + '): ' +
    skipped.kept + ' on the wall; skipped ' + parts.join(', ') + '.';
}

// --- Region filter (shareable as ?region=<bucket> / #region=<bucket>) ----
// Buckets mirror grant-calendar/calendar.js: All regions (''), Gulf (every
// GCC member plus the regional GCC label), EU, Nordics (plus any other
// region the feed carries, matched exactly). Country values resolve to
// their bucket, case-insensitively, so a shared country link lands on the
// same view the select offers. Anything unrecognised stays a raw value and
// is validated fail-closed against the buckets on offer.

function distinctRegions(items) {
  var seen = {};
  var out = [];
  (items || []).forEach(function (g) {
    if (g && g.region && !seen[g.region]) { seen[g.region] = true; out.push(g.region); }
  });
  out.sort(function (a, b) { return a.localeCompare(b); });
  return out;
}

var GULF_REGIONS = { 'GCC': true, 'Saudi Arabia': true, 'UAE': true, 'Qatar': true, 'Oman': true, 'Kuwait': true, 'Bahrain': true };
var NORDICS_REGIONS = { 'Nordics': true, 'Nordic': true, 'Denmark': true, 'Norway': true, 'Finland': true, 'Sweden': true, 'Iceland': true };
var GULF_REGIONS_LOWER = { 'gcc': true, 'saudi arabia': true, 'uae': true, 'qatar': true, 'oman': true, 'kuwait': true, 'bahrain': true };
var NORDICS_REGIONS_LOWER = { 'nordics': true, 'nordic': true, 'denmark': true, 'norway': true, 'finland': true, 'sweden': true, 'iceland': true };

function isGulfRegion(region) { return Object.prototype.hasOwnProperty.call(GULF_REGIONS, String(region)); }
function isNordicRegion(region) { return Object.prototype.hasOwnProperty.call(NORDICS_REGIONS, String(region)); }
function isGulfRegionLower(region) { return Object.prototype.hasOwnProperty.call(GULF_REGIONS_LOWER, String(region).trim().toLowerCase()); }
function isNordicRegionLower(region) { return Object.prototype.hasOwnProperty.call(NORDICS_REGIONS_LOWER, String(region).trim().toLowerCase()); }

var REGION_BUCKETS = [
  { value: '', label: 'All regions' },
  { value: 'Gulf', label: 'Gulf' },
  { value: 'EU', label: 'EU' },
  { value: 'Nordics', label: 'Nordics' },
];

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
      var path = typeof loc.pathname === 'string' && loc.pathname ? loc.pathname : '/labs/grant-deadline-wall-calendar/';
      hist.replaceState(hist.state || null, '', path + query + hash);
      return true;
    }
  } catch (e) { /* fall through */ }
  try { if (typeof location !== 'undefined' && location) location.hash = hash; } catch (e) { /* fall through */ }
  return false;
}

// --- Page state + rendering -----------------------------------------------
function bundledItems() {
  var raw = (typeof window !== 'undefined' && window.WALL_GRANTS) || [];
  return Array.isArray(raw) ? raw : [];
}

var bundled = analyzeItems(bundledItems());
var DATA = bundled ? bundled.grants : [];
var SKIPPED = bundled ? bundled.skipped : null;
var WINDOW = bundled ? { today: bundled.today, horizon: bundled.horizon } : { today: todayStr(), horizon: addDays(todayStr(), WINDOW_DAYS) };

var regionSelect = document.getElementById('region');
var grid = document.getElementById('grid');
var count = document.getElementById('count');
var skippedEl = document.getElementById('skipped');
var rangeEl = document.getElementById('range');
var hint = document.getElementById('hint');
var emptyEl = document.getElementById('empty');
var printBtn = document.getElementById('print-summary');
var printArea = document.getElementById('print-area');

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
  return (here || 'https://dulabx-company.github.io/labs/grant-deadline-wall-calendar/') + hash;
}

function copyShareLink() {
  var url = shareUrlFor();
  syncHashState();
  var note = document.getElementById('share-note');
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

var WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function fmtDay(iso) {
  var p = iso.split('-');
  return p[2] + ' ' + MONTHS[Number(p[1]) - 1];
}

function byDay(items) {
  var map = {};
  sortGrants(items).forEach(function (g) {
    if (!map[g.deadline]) map[g.deadline] = [];
    map[g.deadline].push(g);
  });
  return map;
}

// The 31 window days as Monday-start week rows: [{ days: [iso...], padStart: n, padEnd: n }].
function weekRows(today, horizon) {
  var rows = [];
  var cur = today;
  var lead = (weekdayOf(cur) + 6) % 7; // Monday = 0
  rows.push({ days: [], padStart: lead, padEnd: 0 });
  while (cur <= horizon) {
    var row = rows[rows.length - 1];
    row.days.push(cur);
    cur = addDays(cur, 1);
    if (row.days.length + row.padStart === 7 && cur <= horizon) rows.push({ days: [], padStart: 0, padEnd: 0 });
  }
  var last = rows[rows.length - 1];
  last.padEnd = 7 - last.padStart - last.days.length;
  return rows;
}

function validReason() {
  var bad = invalidRegionFor(DATA, pendingRegion);
  return bad ? { bad: bad, region: regionSelect.value, rows: [] } : { bad: null, region: regionSelect.value, rows: grantsForRegion(DATA, regionSelect.value) };
}

function grantCell(parent, g) {
  var li = document.createElement('li');
  li.className = 'grant';
  var href = safeHref(g.url);
  if (href) {
    var a = document.createElement('a');
    a.href = href;
    a.rel = 'noopener';
    a.textContent = g.title;
    li.appendChild(a);
  } else {
    li.textContent = g.title;
  }
  var funder = document.createElement('span');
  funder.className = 'funder';
  funder.textContent = ' — ' + g.funder;
  li.appendChild(funder);
  parent.appendChild(li);
}

// Build one day cell: date heading plus its grants (soonest-first order is
// already applied by byDay/sortGrants). Empty in-window days render the
// honest "No deadlines" instead of going blank silently.
function dayCell(day, grantsOnDay) {
  var td = document.createElement('td');
  td.className = 'day';
  td.setAttribute('data-date', day);
  var head = document.createElement('div');
  head.className = 'day-head';
  head.textContent = fmtDay(day);
  td.appendChild(head);
  if (grantsOnDay && grantsOnDay.length) {
    var ul = document.createElement('ul');
    grantsOnDay.forEach(function (g) { grantCell(ul, g); });
    td.appendChild(ul);
  } else {
    var none = document.createElement('p');
    none.className = 'none';
    none.textContent = 'No deadlines';
    td.appendChild(none);
  }
  return td;
}

function padCell() {
  var td = document.createElement('td');
  td.className = 'day pad';
  return td;
}

function renderGridInto(container, items, regionLabel) {
  container.textContent = '';
  var title = document.createElement('h2');
  title.textContent = 'Next 30 days — ' + WINDOW.today + ' to ' + WINDOW.horizon + (regionLabel ? ' (' + regionLabel + ')' : '');
  container.appendChild(title);
  var map = byDay(items);
  var table = document.createElement('table');
  table.className = 'wall';
  var thead = document.createElement('thead');
  var headRow = document.createElement('tr');
  WEEKDAYS.forEach(function (d) {
    var th = document.createElement('th');
    th.textContent = d;
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  table.appendChild(thead);
  var tbody = document.createElement('tbody');
  weekRows(WINDOW.today, WINDOW.horizon).forEach(function (row) {
    var tr = document.createElement('tr');
    var i;
    for (i = 0; i < row.padStart; i++) tr.appendChild(padCell());
    row.days.forEach(function (d) { tr.appendChild(dayCell(d, map[d])); });
    for (i = 0; i < row.padEnd; i++) tr.appendChild(padCell());
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  container.appendChild(table);
  return table;
}

function render() {
  var v = validReason();
  grid.textContent = '';
  if (v.bad) {
    count.textContent = 'Unknown region "' + v.bad + '" — pick a region below.';
    emptyEl.hidden = true;
    renderPrintSummary();
    return;
  }
  renderGridInto(grid, v.rows, v.region || 'All regions');
  var sortedRows = sortGrants(v.rows);
  count.textContent = sortedRows.length + ' grant deadline' + (sortedRows.length === 1 ? '' : 's') +
    ' in the next 30 days' + (v.region ? ' in ' + v.region : ' across all regions') +
    ', soonest first.';
  emptyEl.hidden = sortedRows.length > 0;
  skippedEl.textContent = SKIPPED ? skippedText(SKIPPED, WINDOW.today, WINDOW.horizon) : '';
  if (rangeEl) rangeEl.textContent = 'Wall covers ' + WINDOW.today + ' to ' + WINDOW.horizon + ' (31 days).';
  renderPrintSummary();
}

function renderPrintSummary() {
  if (!printArea) return;
  printArea.textContent = '';
  var h = document.createElement('h2');
  h.textContent = 'Grant Deadline Wall Calendar';
  printArea.appendChild(h);
  var v = validReason();
  var meta = document.createElement('p');
  meta.className = 'stats';
  if (v.bad) {
    meta.textContent = 'Unknown region "' + v.bad + '" — pick a region on the page.';
    printArea.appendChild(meta);
    return;
  }
  meta.textContent = sortGrants(v.rows).length + ' grant deadline' +
    (v.rows.length === 1 ? '' : 's') + ' closing ' + WINDOW.today + ' to ' + WINDOW.horizon +
    (v.region ? ' in ' + v.region : ' across all regions') + ', soonest first. ' +
    (SKIPPED ? skippedText(SKIPPED, WINDOW.today, WINDOW.horizon) : '');
  printArea.appendChild(meta);
  renderGridInto(printArea, v.rows, v.region || 'All regions');
  var foot = document.createElement('p');
  foot.className = 'stats';
  foot.textContent = 'Generated at dulabx-company.github.io/labs/grant-deadline-wall-calendar/. ' +
    'Deadlines come from the GrantScout public dataset; confirm every date with the funder before you apply.';
  printArea.appendChild(foot);
}

function printSummary() {
  renderPrintSummary();
  var note = document.getElementById('share-note');
  if (note) note.textContent = 'Opening the print view for your wall calendar.';
  try {
    var win = typeof window !== 'undefined' ? window : null;
    if (win && typeof win.print === 'function') win.print();
  } catch (e) { /* print is best-effort */ }
  return { ok: true };
}

// --- ICS export (client-side, no new data dependency) ---------------------
// The "Download calendar (.ics)" button exports exactly what the wall
// currently shows - the visible 30-day deadlines for the selected region -
// as an RFC 5545 VCALENDAR the team can add to their calendar. Same
// pattern as the grant-calendar-ics feed: https-only URL lines, octet-safe
// 75-octet line folding.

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

// stamp: DTSTAMP override (tests) as 'YYYYMMDDTHHMMSSZ'; defaults to now.
// Each visible grant becomes one all-day VEVENT on its deadline date; a
// URL line is emitted only when safeHref accepts the source link.
function toICS(grants, stamp) {
  var dtstamp = stamp || new Date().toISOString().replace(/[-:.]/g, '').slice(0, 15) + 'Z';
  var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dulabx Labs//Grant Deadline Wall Calendar//EN',
    'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  (grants || []).filter(function (g) { return g && isISODate(g.deadline); }).forEach(function (g) {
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

// Download the currently visible wall (the selected region's 30-day
// deadlines, soonest first) as grant-deadline-wall-<window>-<region>.ics.
// Fail-closed for an unknown region, and an honest note when the browser
// cannot start a file download (no Blob/URL object, e.g. test stubs).
function downloadICS() {
  var v = validReason();
  var note = document.getElementById('share-note');
  if (v.bad) {
    if (note) note.textContent = 'Pick a region first — no calendar is exported for an unknown region.';
    return { ok: false, events: 0 };
  }
  var grants = sortGrants(v.rows);
  var text = toICS(grants);
  var slug = String(v.region || 'all-regions').replace(/[^A-Za-z0-9]+/g, '-').toLowerCase().replace(/^-+|-+$/g, '') || 'all-regions';
  var filename = 'grant-deadline-wall-' + WINDOW.today + '-' + slug + '.ics';
  var ok = false;
  try {
    if (typeof Blob === 'function' && typeof URL !== 'undefined' && URL.createObjectURL && document.body && document.body.appendChild) {
      var blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      document.body.appendChild(a);
      if (a.click) a.click();
      if (a.remove) a.remove();
      else if (document.body.removeChild) document.body.removeChild(a);
      if (URL.revokeObjectURL) URL.revokeObjectURL(a.href);
      ok = true;
    }
  } catch (e) { ok = false; }
  if (note) note.textContent = ok
    ? 'Calendar downloaded: ' + filename + ' (' + grants.length + ' deadline' + (grants.length === 1 ? '' : 's') + ', ' + slug + ').'
    : grants.length + ' deadline' + (grants.length === 1 ? '' : 's') + ' ready — this browser cannot start a file download; use the print sheet.';
  return { ok: ok, events: grants.length, filename: filename, text: text };
}



function populateRegions(items) {
  var previous = regionSelect.value;
  var buckets = regionBuckets(items);
  regionSelect.textContent = '';
  regionSelect.children.length = 0;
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
      if (hint) hint.textContent = 'Live GrantScout feed unavailable — showing the bundled copy.';
      return DATA;
    });
}

if (regionSelect && typeof regionSelect.addEventListener === 'function') regionSelect.addEventListener('change', function () {
  pendingRegion = null;
  render();
  syncHashState();
});
if (printBtn) printBtn.addEventListener('click', function () { printSummary(); });
var copyBtn = document.getElementById('copy-link');
if (copyBtn) copyBtn.addEventListener('click', function () { copyShareLink(); });
var icsBtn = document.getElementById('download-ics');
if (icsBtn) icsBtn.addEventListener('click', function () { downloadICS(); });
try {
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('hashchange', function () { applyHashState(); });
  }
} catch (e) { /* hashchange is best-effort */ }

populateRegions(DATA);
render();
var livePromise = loadLive();

// Exposed for the regression tests (tests/wall-calendar.test.js).
window.WallCalendar = {
  FEED_URL: FEED_URL,
  WINDOW_DAYS: WINDOW_DAYS,
  safeHref: safeHref,
  isISODate: isISODate,
  isRealDate: isRealDate,
  todayStr: todayStr,
  addDays: addDays,
  weekdayOf: weekdayOf,
  sortGrants: sortGrants,
  analyzeItems: analyzeItems,
  skippedText: skippedText,
  distinctRegions: distinctRegions,
  isGulfRegion: isGulfRegion,
  isNordicRegion: isNordicRegion,
  regionBuckets: regionBuckets,
  grantsForRegion: grantsForRegion,
  regionFromURL: regionFromURL,
  invalidRegionFor: invalidRegionFor,
  weekRows: weekRows,
  byDay: byDay,
  fmtDay: fmtDay,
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
  icsEscape: icsEscape,
  fold: fold,
  toICS: toICS,
  downloadICS: downloadICS,
  applyHashState: applyHashState,
  validReason: validReason,
  render: render,
  renderPrintSummary: renderPrintSummary,
  printSummary: printSummary,
  getData: function () { return DATA; },
  getSkipped: function () { return SKIPPED; },
  getWindow: function () { return WINDOW; },
  pendingRegion: function () { return pendingRegion; },
  ready: livePromise,
};
