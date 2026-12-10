'use strict';
// Renders the grant deadlines and builds per-region ICS files (RFC 5545,
// all-day events). The region select offers All / Gulf / EU (plus any
// other region the feed carries); the table and the download always
// cover exactly the grants in the selected bucket, and the downloaded
// file is named grant-deadlines-<region>.ics.
//
// Data source: the live GrantScout feed
// (https://dulabx-company.github.io/grantscout/grants.json, ~675 grants) is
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
// country (EU, Saudi Arabia, UAE, Qatar, Oman, Kuwait, Bahrain, GCC), but a
// calendar user wants two buckets: "Gulf" (every GCC member state plus the
// regional "GCC" label) and "EU". Anything else falls back to its own
// entry so a future region is never silently dropped from the downloads.
// Returns [{ value: '', label: 'All regions' }, { value: 'Gulf', label: 'Gulf' }, ...]
// where value '' means every grant, 'Gulf'/'EU' means that bucket, and any
// other value is the exact region string it matches.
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
  var buckets = [{ value: '', label: 'All regions' }];
  var gulfCount = data.filter(function (g) { return isGulfRegion(g.region); }).length;
  if (gulfCount > 0) buckets.push({ value: 'Gulf', label: 'Gulf' });
  // Closing soon — next 90 days, dated grants only, sorted soonest-first.
  buckets.push({ value: 'closing-soon', label: 'Closing soon (next 90 days)' });
  present.forEach(function (r) {
    if (isGulfRegion(r)) return;
    buckets.push({ value: r, label: r });
  });
  return buckets;
}

function grantsForRegion(data, value) {
  if (!value) return data.slice();
  if (value === 'Gulf') {
    return data.filter(function (g) { return isGulfRegion(g.region); });
  }
  if (value === 'closing-soon') {
    return data.filter(function (g) { return isClosingSoon(g.deadline); });
  }
  return data.filter(function (g) { return g.region === value; });
}

function regionSlug(value) {
  return value ? String(value).toLowerCase().replace(/[^a-z0-9-]/g, '-') : 'all';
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

function render() {
  var region = regionSelect.value;
  var rows = sorted(grantsForRegion(DATA, region));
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
  count.textContent = rows.length + ' open deadline' + (rows.length === 1 ? '' : 's') +
    (region === 'closing-soon' ? ' closing in the next 90 days' : region ? ' in ' + region : ' across all regions');
  empty.hidden = rows.length > 0;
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
}

// --- ICS -------------------------------------------------------------------
function icsEscape(text) {
  return String(text == null ? '' : text)
    .replace(/\\/g, '\\\\')
    .replace(/([;,])/g, '\\$1')
    .replace(/\r\n|\r|\n/g, '\\n');
}

function fold(line) {
  // RFC 5545: lines over 75 octets are folded at that width with a leading space.
  var out = '';
  while (line.length > 75) {
    out += line.slice(0, 73) + '\r\n ';
    line = line.slice(73);
  }
  return out + line;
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
regionSelect.addEventListener('change', render);
download.addEventListener('click', downloadICS);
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
  isClosingSoon: isClosingSoon,
  regionBuckets: regionBuckets,
  grantsForRegion: grantsForRegion,
  regionSlug: regionSlug,
  getData: function () { return DATA; },
  ready: livePromise,
};
