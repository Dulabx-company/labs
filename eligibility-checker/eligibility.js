'use strict';
// Matches GCC startup profiles (country, sector, stage) against grant programmes.
//
// Data source: the live GrantScout feed
// (https://dulabx-company.github.io/grantscout/grants.json) is fetched first
// and filtered to GCC regions (UAE, Saudi Arabia, Qatar, Bahrain, Oman,
// Kuwait, and the GCC-wide programmes), so this checker never drifts from
// GrantScout. The bundled grants.js array (window.GCC_GRANTS) is only a
// fallback, used if the fetch fails or returns nothing usable.
// Grant text is rendered via textContent only — never innerHTML — and only
// absolute https:// URLs become links; anything else (javascript:, data:,
// protocol-relative, scheme-less) renders as plain text.

var FEED_URL = 'https://dulabx-company.github.io/grantscout/grants.json';
var GCC_REGIONS = ['UAE', 'Saudi Arabia', 'Qatar', 'Bahrain', 'Oman', 'Kuwait', 'GCC'];
var ROLLING = 'rolling';
var VALID_COUNTRIES = ['UAE', 'Saudi Arabia', 'Qatar', 'Bahrain', 'Oman', 'Kuwait'];
var VALID_STAGES = ['', 'idea', 'startup', 'growth', 'research'];

// --- URL-hash share state (#country=&sector=&stage=) ------------------------
// The hash is the live shareable link (parity with grant-calendar-ics
// PR86): picking any control syncs it, and a pasted hash re-applies the
// selections. Only this page's own fixed country/stage option values are
// honoured — anything else falls back to "no filter" for that field, so a
// crafted hash can never widen or invent a selection. Malformed encodings
// contribute nothing.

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

function rawParams(s) {
  var out = {};
  var str = typeof s === 'string' ? s : '';
  if (str.charAt(0) === '?' || str.charAt(0) === '#') str = str.slice(1);
  if (!str) return out;
  str.split('&').forEach(function (part) {
    var kv = part.split('=');
    var key = kv[0];
    var raw = '';
    try { raw = decodeURIComponent(kv.slice(1).join('=')); } catch (e) { raw = '\u0001'; }
    if (key) out[key] = raw;
  });
  return out;
}

function cleanHashValue(v) {
  var s = String(v == null ? '' : v).trim();
  if (s === '\u0001') return s;
  var stripped = s.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return stripped.length <= 80 ? stripped : '\u0001';
}

function hashStateFrom(params) {
  if (!params ||
      !Object.prototype.hasOwnProperty.call(params, 'country') &&
      !Object.prototype.hasOwnProperty.call(params, 'sector') &&
      !Object.prototype.hasOwnProperty.call(params, 'stage')) {
    return null;
  }
  var out = { country: null, sector: null, stage: null };
  if (Object.prototype.hasOwnProperty.call(params, 'country')) {
    var c = cleanHashValue(params.country);
    out.country = VALID_COUNTRIES.indexOf(c) !== -1 ? c : '';
  }
  if (Object.prototype.hasOwnProperty.call(params, 'sector')) {
    var s = cleanHashValue(params.sector);
    out.sector = s === '\u0001' ? '' : s;
  }
  if (Object.prototype.hasOwnProperty.call(params, 'stage')) {
    var t = cleanHashValue(params.stage);
    out.stage = VALID_STAGES.indexOf(t) !== -1 ? t : '';
  }
  return out;
}

function hashState(hash) {
  return hashStateFrom(rawParams(typeof hash === 'string' ? hash : locHash()));
}

function encodeHashState(state) {
  var st = state || {};
  var parts = [];
  var country = st.country == null ? null : cleanHashValue(st.country);
  if (country === '\u0001') country = null;
  if (country !== null && VALID_COUNTRIES.indexOf(country) !== -1) {
    parts.push('country=' + encodeURIComponent(country));
  }
  var sector = st.sector == null ? null : cleanHashValue(st.sector);
  if (sector === '\u0001') sector = null;
  if (sector) parts.push('sector=' + encodeURIComponent(sector));
  var stage = st.stage == null ? null : cleanHashValue(st.stage);
  if (stage === '\u0001') stage = null;
  if (stage && VALID_STAGES.indexOf(stage) !== -1) {
    parts.push('stage=' + encodeURIComponent(stage));
  }
  if (!parts.length) return '';
  return '#' + parts.join('&');
}

function setHashState(state) {
  var hash = encodeHashState(state);
  try {
    var win = typeof window !== 'undefined' ? window : null;
    var loc = (typeof location !== 'undefined' && location) ||
      (win && win.location) || null;
    if (win && win.history && win.history.replaceState && loc) {
      var path = typeof loc.pathname === 'string' && loc.pathname
        ? loc.pathname : '/labs/eligibility-checker/';
      win.history.replaceState(win.history.state || null, '', path + hash);
      return true;
    }
  } catch (e) { /* fall through */ }
  try {
    if (typeof location !== 'undefined' && location) location.hash = hash;
  } catch (e) { /* fall through */ }
  return false;
}

function shareUrlFor(state) {
  var hash = encodeHashState(state || currentHashState());
  var here = '';
  try {
    var wl = (typeof window !== 'undefined' && window.location) ||
      (typeof location !== 'undefined' ? location : null);
    if (wl && typeof wl.href === 'string' && wl.href) here = wl.href.split('#')[0];
  } catch (e) { /* fall through */ }
  return (here || 'https://dulabx-company.github.io/labs/eligibility-checker/') + hash;
}


// Keep only entries that carry the fields the card renders, are not past
// their deadline, and belong to a GCC region. A deadline is 'rolling' or an
// ISO date (YYYY-MM-DD); anything else is dropped rather than invented.
// Returns null when the payload is not a grant list at all.
function normalizeItems(raw) {
  var list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.grants) ? raw.grants : null);
  if (!list) return null;
  var today = new Date().toISOString().slice(0, 10);
  var out = [];
  list.forEach(function (g) {
    if (!g || typeof g !== 'object') return;
    if (GCC_REGIONS.indexOf(g.region) === -1) return;
    var deadline = String(g.deadline == null ? '' : g.deadline).trim();
    if (deadline !== ROLLING && !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) return;
    if (deadline !== ROLLING && deadline < today) return;
    if (!g.title || !g.funder || !g.region) return;
    var sectors = Array.isArray(g.sectors)
      ? g.sectors.map(function (s) { return String(s); }).filter(Boolean)
      : [];
    out.push({
      id: g.id == null ? '' : String(g.id),
      title: String(g.title),
      funder: String(g.funder),
      region: String(g.region),
      sectors: sectors,
      deadline: deadline,
      url: g.url == null ? '' : String(g.url),
      summary: g.summary == null ? '' : String(g.summary),
    });
  });
  return out;
}

// Only absolute https:// URLs may become links. The value is assigned via
// the href property (never innerHTML) and whitespace, quotes or angle
// brackets are rejected outright. URLs with embedded credentials
// (https://user:pass@host/...) are rejected too: the host a reader sees
// is not the host the link opens.
function safeHref(v) {
  var s = String(v == null ? '' : v).trim();
  var m = /^([A-Za-z][A-Za-z0-9+.-]*):(?=\/\/)/.exec(s);
  if (!m || m[1].toLowerCase() !== 'https') return null;
  if (/[\s\u0000-\u0020\u007f<>"]/.test(s)) return null;
  var authority = s.slice(s.indexOf('://') + 3).split(/[/?#]/, 1)[0];
  if (!authority || authority.indexOf('@') !== -1) return null;
  return s;
}

function normalize(s) { return String(s || '').toLowerCase().trim(); }

function sectorMatches(grantSectors, sectorTerm) {
  if (!sectorTerm) return true;
  var term = normalize(sectorTerm);
  return (grantSectors || []).some(function (s) {
    return normalize(s).includes(term) || term.includes(normalize(s));
  });
}

function stageMatches(grant, stage) {
  if (!stage) return '';
  var text = normalize(grant.title) + ' ' + normalize(grant.summary);
  var ideas = ['idea', 'pre-seed', 'seed', 'concept', 'prototype', 'proof-of-concept', 'early'];
  var startups = ['startup', 'start-up', 'founder', 'launch', 'early-stage'];
  var growth = ['scale', 'growth', 'expansion', 'series', 'established', 'later-stage'];
  var research = ['research', 'researcher', 'phd', 'doctorate', 'study', 'analysis', 'fellowship', 'scholar'];
  if (stage === 'idea' && ideas.some(function (k) { return text.includes(k); })) return 'Seems early-stage';
  if (stage === 'startup' && startups.some(function (k) { return text.includes(k); })) return 'Startup-focused';
  if (stage === 'growth' && growth.some(function (k) { return text.includes(k); })) return 'Growth/Scale-up focused';
  if (stage === 'research' && research.some(function (k) { return text.includes(k); })) return 'Research-oriented';
  return '';
}

// Build one result card with textContent only (no innerHTML with grant data).
function cardElement(g, reason) {
  var card = document.createElement('div');
  card.className = 'result-card';
  var h3 = document.createElement('h3');
  var href = safeHref(g.url);
  if (href) {
    var a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = g.title;
    h3.appendChild(a);
  } else {
    h3.textContent = g.title;
  }
  card.appendChild(h3);
  var meta = document.createElement('p');
  var strong = function (label) {
    var b = document.createElement('strong');
    b.textContent = label;
    return b;
  };
  meta.appendChild(strong('Funder:'));
  meta.appendChild(document.createTextNode(' ' + g.funder + ' | '));
  meta.appendChild(strong('Region:'));
  meta.appendChild(document.createTextNode(' ' + g.region + ' | '));
  meta.appendChild(strong('Deadline:'));
  meta.appendChild(document.createTextNode(' ' + g.deadline));
  card.appendChild(meta);
  var summary = document.createElement('p');
  summary.textContent = g.summary;
  card.appendChild(summary);
  if (reason) {
    var p = document.createElement('p');
    p.className = 'match-reason';
    p.textContent = reason;
    card.appendChild(p);
  }
  return card;
}

var DATA = normalizeItems(window.GCC_GRANTS) || [];
var countrySel = document.getElementById('country');
var sectorInput = document.getElementById('sector');
var stageSel = document.getElementById('stage');
var checkBtn = document.getElementById('check');
var resultsDiv = document.getElementById('results');
var countDiv = document.getElementById('count');
var listDiv = document.getElementById('list');
var statusDiv = document.getElementById('status');
var shareBtn = document.getElementById('copy-link');
var shareNote = document.getElementById('share-note');
var shareLink = document.getElementById('sharelink');
var printBtn = document.getElementById('print-summary');
var printArea = document.getElementById('print-area');

function currentHashState() {
  return {
    country: countrySel ? countrySel.value : '',
    sector: sectorInput ? sectorInput.value : '',
    stage: stageSel ? stageSel.value : '',
  };
}

function syncHashState() {
  var ok = setHashState(currentHashState());
  if (shareLink) {
    try {
      var url = shareUrlFor();
      var hashEligible = url.indexOf('#') !== -1;
      shareLink.href = hashEligible ? '#' + url.slice(url.indexOf('#') + 1) : url;
    } catch (e) { /* best-effort */ }
  }
  return ok;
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

// Apply shared hash state to the controls. Returns null when the hash
// carries none of this tool's keys (plain anchor / no params / invalid
// country or stage values are dropped to "no filter" for that field) so
// the page keeps its current state.
function applyHashState(hashStr) {
  var st = hashState(typeof hashStr === 'string' ? hashStr : undefined);
  if (!st) return null;
  if (st.country !== null && countrySel) countrySel.value = st.country;
  if (st.sector !== null && sectorInput) sectorInput.value = st.sector;
  if (st.stage !== null && stageSel) stageSel.value = st.stage;
  return st;
}

function visibleMatches() {
  var country = countrySel.value;
  var sector = sectorInput.value;
  var stage = stageSel.value;
  var rows = [];
  DATA.forEach(function (g) {
    if (country && g.region !== country && g.region !== 'GCC') return;
    if (!sectorMatches(g.sectors, sector)) return;
    rows.push({ grant: g, reason: stageMatches(g, stage) });
  });
  return rows;
}

function printSummaryText() {
  var rows = visibleMatches();
  var country = countrySel.value || 'any GCC country';
  var sector = sectorInput.value ? '"' + sectorInput.value + '"' : 'any sector';
  var stage = stageSel.value || 'any stage';
  var lines = ['GCC Startup Eligibility Checker — ' + rows.length + ' matching programme' + (rows.length === 1 ? '' : 's'), ''];
  lines.push('Selections: country ' + country + ', sector ' + sector + ', stage ' + stage + '.');
  if (!rows.length) {
    lines.push('');
    lines.push('No matching programmes found — try adjusting your selection.');
    return lines.join('\n');
  }
  lines.push('');
  rows.forEach(function (r, i) {
    var g = r.grant;
    lines.push((i + 1) + '. ' + g.title + ' — ' + g.funder + ' — ' + g.region + ' — deadline ' + g.deadline + (r.reason ? ' (' + r.reason + ')' : ''));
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
  h.textContent = 'GCC Startup Eligibility Checker';
  area.appendChild(h);
  var rows = visibleMatches();
  var meta = document.createElement('p');
  meta.className = 'stats';
  var country = countrySel.value || 'any GCC country';
  var sector = sectorInput.value ? '"' + sectorInput.value + '"' : 'any sector';
  var stage = stageSel.value || 'any stage';
  meta.textContent = rows.length + ' matching programme' + (rows.length === 1 ? '' : 's') +
    ' — country ' + country + ', sector ' + sector + ', stage ' + stage + '.';
  area.appendChild(meta);
  if (!rows.length) {
    var emptyP = document.createElement('p');
    emptyP.textContent = 'No matching programmes found — try adjusting your selection.';
    area.appendChild(emptyP);
    return;
  }
  var table = document.createElement('table');
  var thead = document.createElement('thead');
  var headRow = document.createElement('tr');
  ['Programme', 'Funder', 'Region', 'Deadline'].forEach(function (label) {
    var th = document.createElement('th');
    th.textContent = label;
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  table.appendChild(thead);
  var tbody = document.createElement('tbody');
  rows.forEach(function (r) {
    var g = r.grant;
    var tr = document.createElement('tr');
    var td1 = document.createElement('td');
    var href = safeHref(g.url);
    if (href) {
      var a = document.createElement('a');
      a.href = href;
      a.textContent = g.title;
      a.rel = 'noopener';
      td1.appendChild(a);
    } else {
      td1.textContent = g.title;
    }
    var td2 = document.createElement('td');
    td2.textContent = g.funder;
    var td3 = document.createElement('td');
    td3.textContent = g.region;
    var td4 = document.createElement('td');
    td4.textContent = g.deadline + (r.reason ? ' (' + r.reason + ')' : '');
    tr.appendChild(td1);
    tr.appendChild(td2);
    tr.appendChild(td3);
    tr.appendChild(td4);
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  area.appendChild(table);
  var foot = document.createElement('p');
  foot.className = 'stats';
  foot.textContent = 'Generated at dulabx-company.github.io/labs/eligibility-checker/. ' +
    'Programmes come from the GrantScout public dataset; confirm every date with the funder before you apply.';
  area.appendChild(foot);
}

function printSummary() {
  renderPrintSummary();
  if (shareNote) shareNote.textContent = 'Opening the print view for your one-page eligibility summary.';
  var win = typeof window !== 'undefined' ? window : null;
  if (win && typeof win.print === 'function') win.print();
  return { ok: true };
}

function render() {
  var country = countrySel.value;
  var sector = sectorInput.value;
  var stage = stageSel.value;
  listDiv.textContent = '';
  resultsDiv.hidden = false;
  var found = 0;
  DATA.forEach(function (g) {
    if (country && g.region !== country && g.region !== 'GCC') return;
    if (!sectorMatches(g.sectors, sector)) return;
    found++;
    listDiv.appendChild(cardElement(g, stageMatches(g, stage)));
  });
  if (found === 0) {
    countDiv.textContent = 'No matching programmes found — try adjusting your selection.';
  } else {
    countDiv.textContent = found + ' matching programme' + (found > 1 ? 's' : '') + '.';
  }
  syncHashState();
  renderPrintSummary();
}

// Fetch the live GrantScout feed. Any failure (network, HTTP, unusable
// shape, or no GCC grants left after filtering) keeps the bundled copy.
function loadLive() {
  if (typeof fetch !== 'function') return Promise.resolve(DATA);
  return fetch(FEED_URL)
    .then(function (res) {
      if (!res.ok) throw new Error('grant feed HTTP ' + res.status);
      return res.json();
    })
    .then(function (raw) {
      var items = normalizeItems(raw);
      if (!items || items.length === 0) throw new Error('grant feed returned no usable GCC grants');
      DATA = items;
      if (statusDiv) statusDiv.textContent = 'Showing live GrantScout data (' + DATA.length + ' GCC programmes).';
      render();
      return DATA;
    })
    .catch(function (err) {
      if (window.console && console.warn) {
        console.warn('Live GrantScout feed unavailable, keeping bundled grants:', err && err.message);
      }
      if (statusDiv) statusDiv.textContent = 'Live GrantScout feed unavailable — showing the bundled copy (' + DATA.length + ' GCC programmes).';
      return DATA;
    });
}

checkBtn.addEventListener('click', render);
if (countrySel) countrySel.addEventListener('change', function () { syncHashState(); renderPrintSummary(); });
if (stageSel) stageSel.addEventListener('change', function () { syncHashState(); renderPrintSummary(); });
if (sectorInput) sectorInput.addEventListener('input', function () { syncHashState(); renderPrintSummary(); });
if (shareBtn) shareBtn.addEventListener('click', function () { copyShareLink(); });
if (printBtn) printBtn.addEventListener('click', printSummary);
try {
  var winRef = typeof window !== 'undefined' ? window : null;
  if (winRef && winRef.addEventListener) {
    winRef.addEventListener('hashchange', function () {
      if (applyHashState()) render();
    });
  }
} catch (e) { /* hashchange is best-effort */ }
// Apply a shared hash on first load, before the live feed resolves.
applyHashState();
if (resultsDiv.hidden) renderPrintSummary();
syncHashState();
var livePromise = loadLive();

// Exposed for the regression tests (tests/eligibility.test.js).
window.EligibilityChecker = {
  FEED_URL: FEED_URL,
  GCC_REGIONS: GCC_REGIONS,
  safeHref: safeHref,
  normalizeItems: normalizeItems,
  sectorMatches: sectorMatches,
  stageMatches: stageMatches,
  cardElement: cardElement,
  getData: function () { return DATA; },
  render: render,
  ready: livePromise,
  hashState: hashState,
  encodeHashState: encodeHashState,
  currentHashState: currentHashState,
  syncHashState: syncHashState,
  applyHashState: applyHashState,
  copyShareLink: copyShareLink,
  shareUrlFor: shareUrlFor,
  printSummary: printSummary,
  printSummaryText: printSummaryText,
  renderPrintSummary: renderPrintSummary,
};
