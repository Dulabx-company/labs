'use strict';
// Builds a subscribable ICS calendar feed from the LIVE GrantScout dataset
// (https://dulabx-company.github.io/grantscout/grants.json), filtered by a
// user-chosen region bucket and deadline window. Defaults: next 90 days,
// rolling (dateless) grants excluded unless ticked. The region picker offers
// All / Gulf / EU / Nordics plus any other region the feed carries (same
// buckets as the Grant Deadline Calendar). A shareable ?region=&days=&rolling=
// link reproduces the exact view; an unknown region or window is rejected
// (fail-closed) instead of silently widening the feed.
//
// Rolling grants have no closing date, so they can never become ICS events:
// ticking "include rolling" lists them on the page only, never in the file.
// Only absolute https links become links (or ICS URL lines).

var FEED_URL = 'https://dulabx-company.github.io/grantscout/grants.json';
var ROLLING = 'rolling';
var WINDOW_PRESETS = [7, 30, 90, 180, 365];
var DEFAULT_DAYS = 90;

var regionSelect = document.getElementById('region');
var windowSelect = document.getElementById('window');
var rollingBox = document.getElementById('rolling');
var rowsBody = document.getElementById('rows');
var count = document.getElementById('count');
var empty = document.getElementById('empty');
var hint = document.getElementById('hint');
var downloadBtn = document.getElementById('download');
var shareLink = document.getElementById('sharelink');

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

function addDaysISO(dateStr, n) {
  var d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Keep only entries the tool can honestly show: id, title, funder, region,
// plus a today/future ISO deadline or an explicit "rolling". Past-dated
// entries are dropped. Returns null when the payload is not a grant list.
function normalizeItems(raw, today) {
  var list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.grants) ? raw.grants : null);
  if (!list) return null;
  var t = today || todayStr();
  var out = [];
  list.forEach(function (g) {
    if (!g || typeof g !== 'object') return;
    var deadline = String(g.deadline == null ? '' : g.deadline).trim();
    if (deadline !== ROLLING && !isISODate(deadline)) return;
    if (isISODate(deadline) && deadline < t) return;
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

var GULF_REGIONS = {
  'GCC': true, 'Saudi Arabia': true, 'UAE': true, 'Qatar': true,
  'Oman': true, 'Kuwait': true, 'Bahrain': true,
};
var NORDICS_REGIONS = {
  'Nordics': true, 'Nordic': true, 'Denmark': true, 'Norway': true,
  'Finland': true, 'Sweden': true, 'Iceland': true,
};
function isGulfRegion(r) { return Object.prototype.hasOwnProperty.call(GULF_REGIONS, String(r)); }
function isNordicRegion(r) { return Object.prototype.hasOwnProperty.call(NORDICS_REGIONS, String(r)); }

var GULF_REGIONS_LOWER = {
  'gcc': true, 'saudi arabia': true, 'uae': true, 'qatar': true,
  'oman': true, 'kuwait': true, 'bahrain': true,
};
var NORDICS_REGIONS_LOWER = {
  'nordics': true, 'nordic': true, 'denmark': true, 'norway': true,
  'finland': true, 'sweden': true, 'iceland': true,
};
function isGulfRegionLower(r) {
  return Object.prototype.hasOwnProperty.call(GULF_REGIONS_LOWER, String(r).trim().toLowerCase());
}
function isNordicRegionLower(r) {
  return Object.prototype.hasOwnProperty.call(NORDICS_REGIONS_LOWER, String(r).trim().toLowerCase());
}

function regions(data) {
  var seen = {};
  data.forEach(function (g) { seen[g.region] = true; });
  return Object.keys(seen).sort();
}

var REGION_BUCKETS = [
  { value: '', label: 'All regions' },
  { value: 'Gulf', label: 'Gulf' },
  { value: 'Nordics', label: 'Nordics' },
];

function regionBuckets(data) {
  var present = regions(data);
  var buckets = REGION_BUCKETS.slice();
  if (!data.some(function (g) { return isGulfRegion(g.region); })) {
    buckets = buckets.filter(function (b) { return b.value !== 'Gulf'; });
  }
  if (!data.some(function (g) { return isNordicRegion(g.region); })) {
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
  if (value === 'Gulf') return data.filter(function (g) { return isGulfRegion(g.region); });
  if (value === 'Nordics') return data.filter(function (g) { return isNordicRegion(g.region); });
  return data.filter(function (g) { return g.region === value; });
}

// --- window + filtering ----------------------------------------------------

function parseWindowDays(v) {
  var n = parseInt(String(v == null ? '' : v), 10);
  return WINDOW_PRESETS.indexOf(n) !== -1 ? n : null;
}

function isRolling(g) { return g.deadline === ROLLING; }

// Dated grants inside [today, today+days] inclusive. Rolling never counts.
function inWindow(g, days, today) {
  var t = today || todayStr();
  if (!isISODate(g.deadline)) return false;
  return g.deadline >= t && g.deadline <= addDaysISO(t, days);
}

function sorted(data) {
  return data.slice().sort(function (a, b) {
    var aD = isISODate(a.deadline), bD = isISODate(b.deadline);
    if (aD && bD) return a.deadline < b.deadline ? -1 : a.deadline > b.deadline ? 1 : a.title.localeCompare(b.title);
    if (aD) return -1;
    if (bD) return 1;
    return a.title.localeCompare(b.title);
  });
}

// opts: { region, days, includeRolling, today }. `days` must be a preset
// (else the default applies); rolling rows join the list only when ticked.
function filterGrants(data, opts) {
  var o = opts || {};
  var days = parseWindowDays(o.days) || DEFAULT_DAYS;
  var today = o.today || todayStr();
  return sorted(grantsForRegion(data, o.region || '').filter(function (g) {
    if (isRolling(g)) return !!o.includeRolling;
    return inWindow(g, days, today);
  }));
}

function regionSlug(value) {
  if (value === 'Gulf') return 'gulf';
  if (value === 'Nordics') return 'nordics';
  return value ? String(value).toLowerCase().replace(/[^a-z0-9-]/g, '-') : 'all';
}

function feedSlug(region, days, includeRolling) {
  var d = parseWindowDays(days) || DEFAULT_DAYS;
  return regionSlug(region) + '-' + d + 'd' + (includeRolling ? '-rolling' : '');
}

// --- shareable view links ---------------------------------------------------

function parseShare(search) {
  var s = typeof search === 'string' ? search : '';
  if (s.charAt(0) === '?') s = s.slice(1);
  var out = { region: null, days: null, includeRolling: false };
  s.split('&').forEach(function (part) {
    var kv = part.split('=');
    var key = kv[0];
    var raw = '';
    try { raw = decodeURIComponent(kv.slice(1).join('=')); } catch (e) { raw = '\u0001'; }
    if (key === 'region') {
      var value = raw.trim();
      if (value === '') out.region = '';
      else if (value.toLowerCase() === 'all') out.region = '';
      else if (value.toLowerCase() === 'eu') out.region = 'EU';
      else if (isGulfRegionLower(value)) out.region = 'Gulf';
      else if (isNordicRegionLower(value)) out.region = 'Nordics';
      else out.region = value;
    } else if (key === 'days') {
      out.days = parseWindowDays(raw.trim());
    } else if (key === 'rolling') {
      out.includeRolling = raw.trim() === '1';
    }
  });
  return out;
}

function shareQuery(region, days, includeRolling) {
  var parts = [];
  parts.push('region=' + encodeURIComponent(region || ''));
  parts.push('days=' + (parseWindowDays(days) || DEFAULT_DAYS));
  if (includeRolling) parts.push('rolling=1');
  return '?' + parts.join('&');
}

// --- ICS -------------------------------------------------------------------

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

function nextDay(dateStr) {
  return addDaysISO(dateStr, 1).replace(/-/g, '');
}

// stamp: DTSTAMP override (e.g. in tests) as 'YYYYMMDDTHHMMSSZ'; defaults
// to now. Rolling grants are skipped: no date, no event.
function toICS(grants, stamp) {
  var dtstamp = stamp || new Date().toISOString().replace(/[-:.]/g, '').slice(0, 15) + 'Z';
  var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dulabx Labs//Grant Calendar ICS//EN',
    'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  (grants || []).filter(function (g) { return isISODate(g.deadline); }).forEach(function (g) {
    var href = safeHref(g.url);
    lines.push('BEGIN:VEVENT',
      'UID:' + icsEscape(g.id) + '@dulabx-labs',
      'DTSTAMP:' + dtstamp,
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

// --- page state -------------------------------------------------------------

var DATA = [];
var pending = null;
try {
  pending = parseShare((typeof location !== 'undefined' && location && location.search) || '');
} catch (e) {
  pending = null;
}

function invalidRegionFor(data, region) {
  if (typeof region !== 'string' || region === '') return null;
  var values = regionBuckets(data).map(function (b) { return b.value; });
  return values.indexOf(region) === -1 ? region : null;
}

function currentDays() {
  return parseWindowDays(windowSelect.value) || DEFAULT_DAYS;
}

function currentFilter() {
  return {
    region: regionSelect.value,
    days: currentDays(),
    includeRolling: !!rollingBox.checked,
  };
}

function render() {
  var bad = pending && typeof pending.region === 'string'
    ? invalidRegionFor(DATA, pending.region) : null;
  var f = currentFilter();
  var rows = bad ? [] : filterGrants(DATA, f);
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
  if (bad) {
    count.textContent = 'Unknown region "' + bad + '" — pick a region below.';
  } else {
    var dated = rows.filter(function (g) { return !isRolling(g); }).length;
    count.textContent = dated + ' deadline' + (dated === 1 ? '' : 's') +
      ' in the next ' + f.days + ' days' +
      (f.region ? ' in ' + f.region : ' across all regions') +
      (rows.length > dated ? ' (+' + (rows.length - dated) + ' rolling, listed only)' : '');
  }
  empty.hidden = rows.length > 0 || !!bad;
  if (shareLink) {
    shareLink.href = shareQuery(f.region, f.days, f.includeRolling);
  }
}

function populateRegions(data) {
  var previous = regionSelect.value;
  var buckets = regionBuckets(data);
  regionSelect.textContent = '';
  regionSelect.children.length = 0;
  buckets.forEach(function (b) {
    var o = document.createElement('option');
    o.value = b.value;
    var n = filterGrants(data, { region: b.value, days: DEFAULT_DAYS }).length;
    o.textContent = b.label + ' (' + n + ')';
    regionSelect.append(o);
  });
  var values = buckets.map(function (b) { return b.value; });
  if (values.indexOf(previous) !== -1) regionSelect.value = previous;
  if (pending && typeof pending.region === 'string' && values.indexOf(pending.region) !== -1) {
    regionSelect.value = pending.region;
  }
}

function populateWindows() {
  windowSelect.textContent = '';
  windowSelect.children.length = 0;
  WINDOW_PRESETS.forEach(function (d) {
    var o = document.createElement('option');
    o.value = String(d);
    o.textContent = 'Next ' + d + ' days';
    windowSelect.append(o);
  });
  windowSelect.value = String(DEFAULT_DAYS);
  if (pending && pending.days) windowSelect.value = String(pending.days);
  if (pending && pending.includeRolling) rollingBox.checked = true;
}

function downloadICS() {
  if (pending && typeof pending.region === 'string' && invalidRegionFor(DATA, pending.region)) return;
  var f = currentFilter();
  var grants = filterGrants(DATA, f);
  var blob = new Blob([toICS(grants)], { type: 'text/calendar;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'grant-deadlines-' + feedSlug(f.region, f.days, f.includeRolling) + '.ics';
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(a.href);
}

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
      DATA = items;
      populateRegions(DATA);
      render();
      return DATA;
    })
    .catch(function (err) {
      if (window.console && console.warn) {
        console.warn('Live GrantScout feed unavailable:', err && err.message);
      }
      if (hint) hint.textContent = 'Live GrantScout feed unavailable — try again shortly.';
      return DATA;
    });
}

populateWindows();
populateRegions(DATA);
[regionSelect, windowSelect, rollingBox].forEach(function (el) {
  el.addEventListener('change', function () {
    pending = null;
    render();
  });
});
downloadBtn.addEventListener('click', downloadICS);
render();
var livePromise = loadLive();

// Exposed for the regression tests (tests/calendar-ics.test.js).
window.GrantCalendarIcs = {
  FEED_URL: FEED_URL,
  WINDOW_PRESETS: WINDOW_PRESETS,
  DEFAULT_DAYS: DEFAULT_DAYS,
  safeHref: safeHref,
  isISODate: isISODate,
  normalizeItems: normalizeItems,
  addDaysISO: addDaysISO,
  parseWindowDays: parseWindowDays,
  isRolling: isRolling,
  inWindow: inWindow,
  filterGrants: filterGrants,
  sorted: sorted,
  regions: regions,
  isGulfRegion: isGulfRegion,
  isNordicRegion: isNordicRegion,
  regionBuckets: regionBuckets,
  grantsForRegion: grantsForRegion,
  regionSlug: regionSlug,
  feedSlug: feedSlug,
  parseShare: parseShare,
  shareQuery: shareQuery,
  invalidRegionFor: invalidRegionFor,
  pendingShare: function () { return pending; },
  toICS: toICS,
  icsEscape: icsEscape,
  getData: function () { return DATA; },
  ready: livePromise,
};
