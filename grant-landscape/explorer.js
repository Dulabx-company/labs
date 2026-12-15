'use strict';
// Gulf + EU grant landscape explorer: browse the ten programmes quoted on
// the live research page
// (https://dulabx-company.github.io/research/gulf-eu-grant-landscape/),
// narrowed by region and a plain-text search, plus the six eligibility
// patterns that repeat across borders.
//
// Programmes live in programmes.js (window.LANDSCAPE_PROGRAMMES, seeded
// only from that page — every entry keeps the page's own official https
// link and its verbatim Budget/Grant line; no deadline is invented, the
// page's calendar note is quoted as-is). Patterns live in
// window.ELIGIBILITY_PATTERNS, quoted verbatim as a reference panel; no
// per-programme pattern tags are asserted.
//
// Rendering is textContent-only (never innerHTML). Only absolute https://
// URLs without embedded credentials (userinfo) may become links.
// The current view (region + search) rides in the URL hash
// (#region=&q=) on every change, so a shared link reproduces the view;
// malformed encodings and unknown key/value pairs are ignored safely.

var REGION_ALL = '';
var REGION_GULF = 'Gulf';
var REGION_EU = 'EU';

function safeHref(v) {
  var s = String(v == null ? '' : v).trim();
  var sep = s.indexOf('://');
  if (sep < 0) return null;
  var scheme = s.slice(0, sep).toLowerCase();
  if (scheme !== 'https') return null;
  if (/[\s\u0000-\u0020\u007f<>"]/.test(s)) return null;
  var authority = s.slice(sep + 3).split(/[/?#]/, 1)[0];
  if (!authority || authority.indexOf('@') !== -1) return null;
  return s;
}

function isRealmArray(x) {
  return Object.prototype.toString.call(x) === '[object Array]';
}

function cleanText(v, max) {
  var s = String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  var limit = typeof max === 'number' && max > 0 ? max : 2000;
  return s.length <= limit ? s : s.slice(0, limit);
}

// Keep only entries the explorer can honestly show: id/name/region/country/
// amount/summary/calendarNote/source present, a safe https official url,
// first occurrence per id. Junk entries are dropped, never repaired.
function normalizeProgrammes(raw) {
  var list = isRealmArray(raw) ? raw : (raw && isRealmArray(raw.programmes) ? raw.programmes : null);
  if (!list) return null;
  var out = [];
  var seen = {};
  list.forEach(function (p) {
    if (!p || typeof p !== 'object') return;
    if (!p.id || !p.name || !p.region || !p.country || !p.amount || !p.summary || !p.calendarNote || !p.source) return;
    if (!safeHref(p.url)) return;
    var id = String(p.id);
    if (seen[id]) return;
    seen[id] = true;
    out.push({
      id: id,
      name: cleanText(p.name, 200),
      region: cleanText(p.region, 80),
      country: cleanText(p.country, 80),
      amount: cleanText(p.amount, 500),
      summary: cleanText(p.summary, 2000),
      calendarNote: cleanText(p.calendarNote, 500),
      source: cleanText(p.source, 200),
      url: String(p.url),
    });
  });
  return out;
}

function normalizePatterns(raw) {
  var list = isRealmArray(raw) ? raw : (raw && isRealmArray(raw.patterns) ? raw.patterns : null);
  if (!list) return null;
  var out = [];
  var seen = {};
  list.forEach(function (p) {
    if (!p || typeof p !== 'object') return;
    if (!p.id || !p.title || !p.text) return;
    var id = String(p.id);
    if (seen[id]) return;
    seen[id] = true;
    out.push({ id: id, title: cleanText(p.title, 200), text: cleanText(p.text, 2000) });
  });
  return out;
}

// Region filter. '' = all regions. 'Gulf' / 'EU' match the programme's own
// region bucket exactly; any other value matches the programme's country
// exactly. Unknown values match nothing (fail closed, never another bucket).
function filterByRegion(items, region) {
  var list = items || [];
  if (region === '' || region == null) return list.slice();
  if (region === REGION_GULF || region === REGION_EU) {
    return list.filter(function (p) { return p.region === region; });
  }
  return list.filter(function (p) { return p.country === region; });
}

// Case-insensitive plain-text search over name + country + amount +
// summary + calendarNote. An empty query matches everything.
function searchText(items, q) {
  var needle = cleanText(q == null ? '' : q, 200).toLowerCase();
  var list = items || [];
  if (!needle) return list.slice();
  return list.filter(function (p) {
    var hay = [p.name, p.country, p.region, p.amount, p.summary, p.calendarNote]
      .map(function (s) { return String(s == null ? '' : s); }).join(' ').toLowerCase();
    return hay.indexOf(needle) !== -1;
  });
}

function applyView(items, view) {
  var v = view || {};
  return searchText(filterByRegion(items, v.region || ''), v.q || '');
}

function distinctRegions(items) {
  var seen = {};
  var out = [];
  (items || []).forEach(function (p) {
    if (p && p.region && !seen[p.region]) { seen[p.region] = true; out.push(p.region); }
  });
  out.sort(function (a, b) { return a.localeCompare(b); });
  return out;
}

function distinctCountries(items) {
  var seen = {};
  var out = [];
  (items || []).forEach(function (p) {
    if (p && p.country && !seen[p.country]) { seen[p.country] = true; out.push(p.country); }
  });
  out.sort(function (a, b) { return a.localeCompare(b); });
  return out;
}

// --- URL-hash state (#region=<bucket>&q=<text>) ---------------------------

var DESIRED_REGION = '';
var DESIRED_Q = '';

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
  if (!p.has('region') && !p.has('q')) return null;
  return { region: p.get('region') || '', q: p.get('q') || '' };
}

function cleanHashRegion(v) {
  var s = cleanText(v == null ? '' : v, 200);
  return s.length <= 80 ? s : '';
}

function cleanHashQ(v) {
  return cleanText(v == null ? '' : v, 200);
}

function encodeHashState(state) {
  var st = state || {};
  var region = cleanHashRegion(st.region);
  var q = cleanHashQ(st.q);
  var parts = [];
  if (region) parts.push('region=' + encodeURIComponent(region));
  if (q) parts.push('q=' + encodeURIComponent(q));
  if (!parts.length) return '';
  try {
    return '#' + parts.join('&');
  } catch (e) {
    return '';
  }
}

function currentHashState() {
  return { region: cleanHashRegion(DESIRED_REGION), q: cleanHashQ(DESIRED_Q) };
}

function setHashState(state) {
  var hash = encodeHashState(state);
  try {
    if (typeof window !== 'undefined' && window.history && window.history.replaceState &&
        typeof window.location !== 'undefined') {
      var loc = window.location;
      var path = typeof loc.pathname === 'string' && loc.pathname
        ? loc.pathname
        : '/labs/grant-landscape/';
      window.history.replaceState(window.history.state || null, '', path + hash);
      return true;
    }
  } catch (e) { /* fall through */ }
  try {
    if (typeof window !== 'undefined' && window.location) window.location.hash = hash;
  } catch (e) { /* fall through */ }
  return false;
}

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
  return (here || 'https://dulabx-company.github.io/labs/grant-landscape/') + hash;
}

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
function applyHashState(hash) {
  var st = hashState(hash);
  if (!st) return false;
  DESIRED_REGION = cleanHashRegion(st.region);
  DESIRED_Q = cleanHashQ(st.q);
  render();
  syncHashState();
  return true;
}

// --- Page state + rendering -------------------------------------------------

var PROGRAMMES = normalizeProgrammes(
  (typeof window !== 'undefined' && window.LANDSCAPE_PROGRAMMES) || []
) || [];
var PATTERNS = normalizePatterns(
  (typeof window !== 'undefined' && window.ELIGIBILITY_PATTERNS) || []
) || [];

var listEl = null;
var patternsEl = null;
var countEl = null;
var emptyEl = null;
var regionSelect = null;
var searchInput = null;
var hintEl = null;

function visibleItems() {
  return applyView(PROGRAMMES, { region: DESIRED_REGION, q: DESIRED_Q });
}

function syncRegionOptions() {
  if (!regionSelect) return;
  var regions = distinctRegions(PROGRAMMES);
  var countries = distinctCountries(PROGRAMMES);
  var current = DESIRED_REGION;
  if (regionSelect.replaceChildren) regionSelect.replaceChildren();
  else regionSelect.textContent = '';
  function addOpt(value, label) {
    var opt = document.createElement('option');
    opt.value = value;
    opt.textContent = label;
    regionSelect.append(opt);
  }
  addOpt('', 'All regions');
  regions.forEach(function (r) { addOpt(r, r); });
  addOpt('__countries__', 'Countries:');
  countries.forEach(function (c) {
    if (regions.indexOf(c) === -1) addOpt(c, c);
  });
  // The heading pseudo-option is display only; a real selection never sticks
  // on it. Unknown desired values reset the select to All regions for
  // display only; DESIRED_REGION still holds the bad value so the list
  // stays honestly empty until the reader picks a valid region.
  var known = current === '' || regions.indexOf(current) !== -1 || countries.indexOf(current) !== -1;
  regionSelect.value = known ? current : '';
  if (regionSelect._listenersAttached !== true && regionSelect.addEventListener) {
    regionSelect.addEventListener('change', function () {
      var v = regionSelect.value || '';
      DESIRED_REGION = v === '__countries__' ? '' : v;
      try { syncHashState(); } catch (e) { /* URL sync is best-effort */ }
      render();
    });
    regionSelect._listenersAttached = true;
  }
}

function renderPatterns() {
  if (!patternsEl) return;
  patternsEl.textContent = '';
  PATTERNS.forEach(function (p) {
    var card = document.createElement('article');
    card.className = 'pattern-card';
    var h = document.createElement('h3');
    h.textContent = p.title;
    card.appendChild(h);
    var body = document.createElement('p');
    body.textContent = p.text;
    card.appendChild(body);
    patternsEl.appendChild(card);
  });
}

function programmeCard(p) {
  var card = document.createElement('article');
  card.className = 'prog-card';

  var h = document.createElement('h3');
  h.textContent = p.name;
  card.appendChild(h);

  var meta = document.createElement('p');
  meta.className = 'meta';
  meta.textContent = p.region + ' \u2014 ' + p.country;
  card.appendChild(meta);

  var amt = document.createElement('p');
  amt.textContent = p.amount;
  card.appendChild(amt);

  var sum = document.createElement('p');
  sum.textContent = p.summary;
  card.appendChild(sum);

  var cal = document.createElement('p');
  cal.className = 'note';
  cal.textContent = 'Calendar (as quoted on the research page): ' + p.calendarNote;
  card.appendChild(cal);

  var href = safeHref(p.url);
  if (href) {
    var src = document.createElement('p');
    var a = document.createElement('a');
    a.href = href;
    a.rel = 'noopener';
    a.target = '_blank';
    a.textContent = 'Official page: ' + p.source;
    src.appendChild(a);
    card.appendChild(src);
  } else {
    var plain = document.createElement('p');
    plain.className = 'note';
    plain.textContent = 'Source: ' + p.source;
    card.appendChild(plain);
  }
  return card;
}

function renderPrintSummary() {
  if (!printArea) return;
  printArea.textContent = '';
  var h = document.createElement('h2');
  h.textContent = 'Grant Landscape Explorer';
  printArea.appendChild(h);
  var items = visibleItems();
  var meta = document.createElement('p');
  meta.className = 'stats';
  meta.textContent = items.length + ' programme' + (items.length === 1 ? '' : 's') +
    ' shown' + (DESIRED_REGION ? ' in ' + DESIRED_REGION : '') +
    (DESIRED_Q ? ' matching \u201c' + DESIRED_Q + '\u201d' : '') +
    ' \u2014 seeded from the Dulabx Gulf + EU Grant Landscape research page.';
  printArea.appendChild(meta);
  if (!items.length) {
    var emptyP = document.createElement('p');
    emptyP.textContent = 'No programmes match this view.';
    printArea.appendChild(emptyP);
    return;
  }
  items.forEach(function (p) {
    var block = document.createElement('div');
    var bh = document.createElement('h3');
    bh.textContent = p.name + ' (' + p.region + ' \u2014 ' + p.country + ')';
    block.appendChild(bh);
    var amt = document.createElement('p');
    amt.textContent = p.amount;
    block.appendChild(amt);
    var sum = document.createElement('p');
    sum.textContent = p.summary;
    block.appendChild(sum);
    var href = safeHref(p.url);
    if (href) {
      var src = document.createElement('p');
      var a = document.createElement('a');
      a.href = href;
      a.rel = 'noopener';
      a.textContent = 'Official page: ' + p.source;
      src.appendChild(a);
      block.appendChild(src);
    }
    printArea.appendChild(block);
  });
  var foot = document.createElement('p');
  foot.className = 'stats';
  foot.textContent = 'Seeded from https://dulabx-company.github.io/research/gulf-eu-grant-landscape/. ' +
    'Confirm every figure on the official page before you apply.';
  printArea.appendChild(foot);
}

function printSummary() {
  renderPrintSummary();
  if (shareNote) shareNote.textContent = 'Opening the print view for your landscape summary.';
  if (typeof window !== 'undefined' && window.print) window.print();
  return { ok: true };
}

function printSummaryText() {
  var items = visibleItems();
  var lines = ['Grant Landscape Explorer', ''];
  lines.push(items.length + ' programme' + (items.length === 1 ? '' : 's') +
    ' shown' + (DESIRED_REGION ? ' in ' + DESIRED_REGION : '') +
    (DESIRED_Q ? ' matching "' + DESIRED_Q + '"' : '') + '.');
  lines.push('');
  items.forEach(function (p, i) {
    lines.push((i + 1) + '. ' + p.name + ' (' + p.region + ' \u2014 ' + p.country + ')');
    lines.push('   ' + p.amount);
    lines.push('   ' + p.summary);
    var href = safeHref(p.url);
    if (href) lines.push('   Official page: ' + href);
  });
  return lines.join('\n');
}

function render() {
  var items = visibleItems();
  syncRegionOptions();
  if (searchInput && searchInput.value !== DESIRED_Q) {
    searchInput.value = DESIRED_Q;
  }
  if (listEl) {
    listEl.textContent = '';
    items.forEach(function (p) { listEl.appendChild(programmeCard(p)); });
  }
  if (countEl) {
    countEl.textContent = items.length + ' programme' + (items.length === 1 ? '' : 's') +
      ' shown' + (DESIRED_REGION ? ' in ' + DESIRED_REGION : '') +
      (DESIRED_Q ? ' matching "' + DESIRED_Q + '"' : '');
  }
  if (emptyEl) emptyEl.hidden = items.length > 0;
  if (hintEl) {
    hintEl.textContent = items.length
      ? 'Seeded from the Dulabx Gulf + EU Grant Landscape research page; the official call text governs.'
      : 'No programmes match this view \u2014 try another region or clear the search.';
  }
  renderPatterns();
  renderPrintSummary();
}

function setRegion(v) {
  DESIRED_REGION = cleanHashRegion(v == null ? '' : v);
  try { syncHashState(); } catch (e) { /* URL sync is best-effort */ }
  render();
}

function setQ(v) {
  DESIRED_Q = cleanHashQ(v == null ? '' : v);
  try { syncHashState(); } catch (e) { /* URL sync is best-effort */ }
  render();
}

function init() {
  listEl = document.getElementById('list');
  patternsEl = document.getElementById('patterns');
  countEl = document.getElementById('count');
  emptyEl = document.getElementById('empty');
  regionSelect = document.getElementById('region');
  searchInput = document.getElementById('search');
  hintEl = document.getElementById('hint');
  shareBtn = document.getElementById('copy-link');
  shareNote = document.getElementById('share-note');
  printBtn = document.getElementById('print-summary');
  printArea = document.getElementById('printArea');

  var st = hashState();
  if (st) {
    DESIRED_REGION = cleanHashRegion(st.region);
    DESIRED_Q = cleanHashQ(st.q);
  }
  if (searchInput && searchInput.addEventListener) {
    searchInput.addEventListener('input', function () {
      DESIRED_Q = cleanHashQ(searchInput.value || '');
      try { syncHashState(); } catch (e) { /* URL sync is best-effort */ }
      render();
    });
  }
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
}

if (typeof document !== 'undefined' && document.getElementById) {
  init();
}

// Exposed for the regression tests (tests/grant-landscape.test.js).
if (typeof window !== 'undefined') {
  window.GrantLandscape = {
    safeHref: safeHref,
    normalizeProgrammes: normalizeProgrammes,
    normalizePatterns: normalizePatterns,
    filterByRegion: filterByRegion,
    searchText: searchText,
    applyView: applyView,
    distinctRegions: distinctRegions,
    distinctCountries: distinctCountries,
    cleanHashRegion: cleanHashRegion,
    cleanHashQ: cleanHashQ,
    hashState: hashState,
    encodeHashState: encodeHashState,
    currentHashState: currentHashState,
    syncHashState: syncHashState,
    shareUrlFor: shareUrlFor,
    copyShareLink: copyShareLink,
    applyHashState: applyHashState,
    printSummary: printSummary,
    printSummaryText: printSummaryText,
    renderPrintSummary: renderPrintSummary,
    setRegion: setRegion,
    setQ: setQ,
    getRegion: function () { return DESIRED_REGION; },
    getQ: function () { return DESIRED_Q; },
    visibleItems: visibleItems,
    getProgrammes: function () { return PROGRAMMES; },
    getPatterns: function () { return PATTERNS; },
    render: render,
  };
}
