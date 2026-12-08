'use strict';
// Renders the grant deadlines and builds a single-calendar ICS file (RFC 5545, all-day events).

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

var DATA = combineGrants(window.DEADLINE_GRANTS, window.GCC_DEADLINE_GRANTS);
var regionSelect = document.getElementById('region');
var rowsBody = document.getElementById('rows');
var count = document.getElementById('count');
var empty = document.getElementById('empty');
var download = document.getElementById('download');

function regions(data) {
  var seen = {};
  data.forEach(function (g) { seen[g.region] = true; });
  return Object.keys(seen).sort();
}

function sorted(data) {
  return data.slice().sort(function (a, b) {
    return a.deadline < b.deadline ? -1 : a.deadline > b.deadline ? 1 : a.title.localeCompare(b.title);
  });
}

function render() {
  var region = regionSelect.value;
  var rows = region ? DATA.filter(function (g) { return g.region === region; }) : DATA;
  rows = sorted(rows);
  rowsBody.textContent = '';
  rows.forEach(function (g) {
    var tr = document.createElement('tr');
    var td1 = document.createElement('td');
    td1.className = 'date';
    td1.textContent = g.deadline;
    var td2 = document.createElement('td');
    var a = document.createElement('a');
    a.href = g.url;
    a.textContent = g.title;
    a.rel = 'noopener';
    td2.append(a);
    var td3 = document.createElement('td');
    td3.textContent = g.funder;
    tr.append(td1, td2, td3);
    rowsBody.append(tr);
  });
  count.textContent = rows.length + ' open deadline' + (rows.length === 1 ? '' : 's') +
    (region ? ' in ' + region : ' across all regions');
  empty.hidden = rows.length > 0;
}

// --- ICS -------------------------------------------------------------------
function icsEscape(text) {
  return String(text).replace(/([\\;,])/g, '\\$1').replace(/\n/g, '\\n');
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
  grants.forEach(function (g) {
    lines.push('BEGIN:VEVENT',
      'UID:' + g.id + '@dulabx-labs',
      'DTSTAMP:' + stamp,
      'DTSTART;VALUE=DATE:' + g.deadline.replace(/-/g, ''),
      'DTEND;VALUE=DATE:' + nextDay(g.deadline),
      'SUMMARY:' + icsEscape(g.title + ' — deadline'),
      'DESCRIPTION:' + icsEscape(g.funder + '\n' + g.url + '\nSource dataset: GrantScout (Dulabx)'),
      'URL:' + g.url,
      'END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n');
}

function downloadICS() {
  var region = regionSelect.value;
  var grants = region ? DATA.filter(function (g) { return g.region === region; }) : DATA;
  var blob = new Blob([toICS(sorted(grants))], { type: 'text/calendar;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'grant-deadlines-' + (region ? region.toLowerCase().replace(/[^a-z0-9-]/g, '-') : 'all') + '.ics';
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(a.href);
}

// "All regions" is the first option so the select defaults to showing every
// region instead of silently picking the alphabetically-first one.
var all = document.createElement('option');
all.value = '';
all.textContent = 'All regions (' + DATA.length + ')';
regionSelect.append(all);
regions(DATA).forEach(function (r) {
  var o = document.createElement('option');
  o.value = r;
  o.textContent = r + ' (' + DATA.filter(function (g) { return g.region === r; }).length + ')';
  regionSelect.append(o);
});

regionSelect.addEventListener('change', render);
download.addEventListener('click', downloadICS);
render();
