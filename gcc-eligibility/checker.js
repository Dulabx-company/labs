'use strict';
// GCC grant eligibility checker: per-programme checklists scored live.
//
// The user picks a programme, ticks the checklist items that apply to
// them, and sees a readiness score: gate items (stated hard conditions on
// the official page, e.g. applicant nationality) block outright when
// unticked; the rest count toward the share of criteria met.
// Result: "Likely eligible" (all gates + >= 60% of items), "Partly
// ready" (gates passed, < 60%), or "Blocked by a gate item".
//
// Criteria live in programmes.js (window.GCC_PROGRAMMES), each paraphrased
// from the official funder page linked on the card — verified HTTP 200 on
// 2026-12-09. This page is guidance only, not application advice; confirm
// against the official page before applying.
//
// Rendering is textContent-only (never innerHTML). Only absolute https://
// URLs become links — URLs with embedded credentials (userinfo) are
// rejected too, because the host a reader sees is not the host the link opens.

var ELIGIBLE_THRESHOLD = 0.6;

// Only absolute https:// URLs may become links. Whitespace, quotes or angle
// brackets are rejected outright, as is any authority containing '@'
// (embedded credentials): the host a reader sees would not be the host
// the link opens.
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

// Keep only programmes the checker can honestly show: a title, funder and
// region, a 'rolling' or ISO deadline, an https official URL, and a
// non-empty checklist of text items. Returns null when the payload is
// not a programme list at all.
function normalizeProgrammes(raw) {
  var list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.programmes) ? raw.programmes : null);
  if (!list) return null;
  var out = [];
  list.forEach(function (p) {
    if (!p || typeof p !== 'object') return;
    if (!p.title || !p.funder || !p.region) return;
    var deadline = String(p.deadline == null ? '' : p.deadline).trim();
    if (deadline !== 'rolling' && !isISODate(deadline)) return;
    if (!safeHref(p.url)) return;
    if (!Array.isArray(p.checklist) || p.checklist.length === 0) return;
    var items = [];
    var bad = false;
    p.checklist.forEach(function (c) {
      if (!c || typeof c !== 'object' || !c.text) { bad = true; return; }
      items.push({ text: String(c.text), gate: c.gate === true });
    });
    if (bad || items.length === 0) return;
    out.push({
      id: p.id == null ? '' : String(p.id),
      title: String(p.title),
      funder: String(p.funder),
      region: String(p.region),
      deadline: deadline,
      url: String(p.url),
      checklist: items,
    });
  });
  return out;
}

// Score one programme against the answers set (item indexes ticked).
//-> { ticked, total, ratio, blocked: [gate item texts unticked], verdict }
function scoreProgramme(programme, answers) {
  var set = answers || {};
  var ticked = 0;
  var blocked = [];
  programme.checklist.forEach(function (item, i) {
    var yes = set[i] === true;
    if (yes) ticked++;
    else if (item.gate) blocked.push(item.text);
  });
  var total = programme.checklist.length;
  var ratio = total === 0 ? 0 : ticked / total;
  var verdict = blocked.length > 0
    ? 'blocked'
    : (ratio >= ELIGIBLE_THRESHOLD ? 'eligible' : 'partly');
  return { ticked: ticked, total: total, ratio: ratio, blocked: blocked, verdict: verdict };
}

function verdictText(score) {
  if (!score || score.total === 0) return 'Tick the items that apply to see your score.';
  if (score.verdict === 'blocked') {
    return 'Blocked: ' + score.blocked.length + ' gate item' +
      (score.blocked.length === 1 ? '' : 's') + ' not met — ' +
      score.blocked.join('; ') + '.';
  }
  if (score.verdict === 'eligible') {
    return 'Likely eligible on these criteria (' + score.ticked + ' of ' +
      score.total + ' items ticked). Confirm on the official page.';
  }
  return 'Partly ready (' + score.ticked + ' of ' + score.total +
    ' items ticked). Close the gaps, then confirm on the official page.';
}

var DATA = normalizeProgrammes(window.GCC_PROGRAMMES) || [];
var programmeSel = document.getElementById('programme');
var regionSel = document.getElementById('region');
var listDiv = document.getElementById('list');
var countDiv = document.getElementById('count');
var statusDiv = document.getElementById('status');
var form = document.getElementById('eligibility-form');
var shareDiv = document.getElementById('share');
var answers = {}; // programme id -> {itemIndex: true}

// Shareable results: answers are encoded in the URL hash as one
// 'answers=<programme id>:<ticked indexes, csv>' pair per programme,
// so a ticked result reproduces when the link is opened and can be
// shared. On load, any encoded answers (hash first, legacy query
// second) are applied before the first render; every tick rewrites
// the hash in place (history.replaceState, no navigation). Malformed
// pairs, unknown programme ids and out-of-range indexes are ignored,
// so a link can never point at an item that does not exist.
function currentSearch() {
  if (typeof location === 'undefined' || !location) return '';
  return String(location.search || '');
}

function currentHash() {
  if (typeof location === 'undefined' || !location) return '';
  return String(location.hash || '');
}

// Parse a query/hash string ('?answers=...&answers=...' or
// '#answers=...') into
// {programme id: {itemIndex: true}}, validated against the bundled data.
function parseShareQuery(search) {
  var out = {};
  var s = String(search == null ? '' : search).trim();
  if (s.charAt(0) === '?' || s.charAt(0) === '#') s = s.slice(1);
  if (!s) return out;
  s.split('&').forEach(function (pair) {
    var eq = pair.indexOf('=');
    var key = eq === -1 ? pair : pair.slice(0, eq);
    var val = eq === -1 ? '' : pair.slice(eq + 1);
    if (key !== 'answers') return;
    var dec;
    try { dec = decodeURIComponent(val); } catch (err) { return; }
    var colon = dec.indexOf(':');
    if (colon < 1) return;
    var pid = dec.slice(0, colon);
    var data = null;
    DATA.forEach(function (g) { if (g.id === pid) data = g; });
    if (!data) return;
    var set = {};
    dec.slice(colon + 1).split(',').forEach(function (tok) {
      if (tok === '' || !/^\d+$/.test(tok)) return;
      var i = Number(tok);
      if (i >= data.checklist.length) return;
      set[i] = true;
    });
    if (Object.keys(set).length > 0) out[pid] = set;
  });
  return out;
}

// Encode the answers set as a query string ('' when nothing is ticked).
function buildShareQuery(src) {
  var set = src || {};
  var pairs = [];
  DATA.forEach(function (g) {
    var a = set[g.id];
    if (!a || typeof a !== 'object') return;
    var idx = [];
    g.checklist.forEach(function (_, i) { if (a[i] === true) idx.push(i); });
    if (idx.length === 0) return;
    pairs.push('answers=' + encodeURIComponent(g.id + ':' + idx.join(',')));
  });
  return pairs.join('&');
}

// Replace the URL in place: answers go into the hash (never the
// query, which a server or proxy could log), the share note updates.
// Returns the new URL path (no-op when history.replaceState is missing).
function writeAnswersToUrl() {
  var query = buildShareQuery(answers);
  if (typeof history === 'undefined' || !history || !history.replaceState) return '';
  var base = '';
  if (typeof location !== 'undefined' && location) {
    if (typeof location.pathname === 'string' && location.pathname) {
      base = location.pathname;
    } else if (typeof location.href === 'string') {
      base = String(location.href).split(/[?#]/)[0];
    }
  }
  var url = base + (query ? '#' + query : '');
  history.replaceState(null, '', url);
  if (shareDiv) {
    shareDiv.textContent = query
      ? 'Your answers are in the address bar — copy it to share this result.'
      : 'No items ticked yet — tick the criteria that apply to share a result.';
  }
  return url;
}

if (regionSel) {
  var regions = [];
  DATA.forEach(function (p) {
    if (regions.indexOf(p.region) === -1) regions.push(p.region);
  });
  regions.sort();
  regions.forEach(function (r) {
    var opt = document.createElement('option');
    opt.value = r;
    opt.textContent = r;
    regionSel.appendChild(opt);
  });
}

if (programmeSel) {
  DATA.forEach(function (p) {
    var opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.title + ' — ' + p.funder;
    programmeSel.appendChild(opt);
  });
}

function filtered() {
  var region = regionSel ? regionSel.value : '';
  return DATA.filter(function (p) { return !region || p.region === region; });
}

// Build one programme card with textContent only (no innerHTML with data).
function cardElement(g) {
  var card = document.createElement('article');
  card.className = 'programme-card';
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
  meta.className = 'meta';
  meta.textContent = 'Funder: ' + g.funder + ' | Region: ' + g.region +
    ' | Deadline: ' + g.deadline;
  card.appendChild(meta);

  var ul = document.createElement('ul');
  ul.className = 'checklist';
  g.checklist.forEach(function (item, i) {
    var li = document.createElement('li');
    var label = document.createElement('label');
    var box = document.createElement('input');
    box.type = 'checkbox';
    box.value = item.text;
    box.checked = !!(answers[g.id] && answers[g.id][i]);
    box.addEventListener('change', function () {
      if (!answers[g.id]) answers[g.id] = {};
      if (box.checked) answers[g.id][i] = true;
      else delete answers[g.id][i];
      refreshScore(g.id);
      writeAnswersToUrl(); // keep the shareable hash live on every tick
      renderPrintSummary();
    });
    label.appendChild(box);
    label.appendChild(document.createTextNode(' ' + item.text +
      (item.gate ? ' (required by the funder)' : '')));
    li.appendChild(label);
    ul.appendChild(li);
  });
  card.appendChild(ul);

  var scoreP = document.createElement('p');
  scoreP.className = 'score';
  scoreP.setAttribute('data-programme', g.id);
  scoreP.textContent = verdictText(scoreProgramme(g, answers[g.id]));
  card.appendChild(scoreP);
  var small = document.createElement('p');
  small.className = 'note';
  small.textContent = 'Guidance only, not application advice — confirm every ' +
    'criterion on the official funder page before applying.';
  card.appendChild(small);
  return card;
}

var scoreById = {};
var printArea = document.getElementById('printArea');
var printBtn = document.getElementById('print-summary');

// Build the printable readiness summary from the current answers
// (textContent-only): one line per programme with any tick — title,
// funder, score and verdict — plus the per-programme gate items that
// still block. Programmes with nothing ticked are left out.
function renderPrintSummary() {
  if (!printArea) return;
  printArea.textContent = '';
  var rows = [];
  DATA.forEach(function (g) {
    var a = answers[g.id];
    if (!a || typeof a !== 'object') return;
    var any = false;
    g.checklist.forEach(function (_, i) { if (a[i] === true) any = true; });
    if (!any) return;
    var score = scoreProgramme(g, a);
    rows.push({ p: g, score: score });
  });
  if (rows.length === 0) {
    printArea.textContent = 'No criteria ticked yet — tick what applies to you and this printable readiness summary updates.';
    if (printBtn) printBtn.disabled = true;
    return;
  }
  var h = document.createElement('h2');
  h.textContent = 'GCC readiness summary';
  printArea.appendChild(h);
  var intro = document.createElement('p');
  intro.textContent = 'Generated from your ticked criteria. Guidance only — confirm every criterion on the official funder page before applying.';
  printArea.appendChild(intro);
  rows.forEach(function (row) {
    var p = row.p;
    var h3 = document.createElement('h3');
    var href = safeHref(p.url);
    if (href) {
      var a = document.createElement('a');
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = p.title + ' — ' + p.funder;
      h3.appendChild(a);
    } else {
      h3.textContent = p.title + ' — ' + p.funder;
    }
    printArea.appendChild(h3);
    var meta = document.createElement('p');
    meta.className = 'meta';
    meta.textContent = 'Region: ' + p.region + ' | Deadline: ' + p.deadline;
    printArea.appendChild(meta);
    var sv = document.createElement('p');
    sv.className = 'score';
    sv.textContent = verdictText(row.score);
    printArea.appendChild(sv);
    if (row.score.blocked.length > 0) {
      var ul = document.createElement('ul');
      row.score.blocked.forEach(function (t) {
        var li = document.createElement('li');
        li.textContent = 'Still needed (required by the funder): ' + t;
        ul.appendChild(li);
      });
      printArea.appendChild(ul);
    }
  });
  if (printBtn) printBtn.disabled = false;
}

function refreshScore(id) {
  var p = null;
  DATA.forEach(function (g) { if (g.id === id) p = g; });
  if (!p || !scoreById[id]) return;
  scoreById[id].textContent = verdictText(scoreProgramme(p, answers[id]));
}

function render() {
  listDiv.textContent = '';
  scoreById = {};
  var wanted = programmeSel ? programmeSel.value : '';
  var shown = 0;
  filtered().forEach(function (g) {
    if (wanted && g.id !== wanted) return;
    var card = cardElement(g);
    var scoreP = null;
    walkForScore(card, function (el) {
      if (el.className === 'score') scoreP = el;
    });
    if (scoreP) scoreById[g.id] = scoreP;
    listDiv.appendChild(card);
    shown++;
  });
  countDiv.textContent = shown === 0
    ? 'No programmes match — clear the filters.'
    : shown + ' programme' + (shown === 1 ? '' : 's') +
      ' — tick what applies to you; required items block until ticked.';
  if (statusDiv) {
    statusDiv.textContent = DATA.length + ' GCC programmes with official-page ' +
      'checklists (verified 2026-12-09).';
  }
}

function walkForScore(el, fn) {
  fn(el);
  (el.children || []).forEach(function (c) { walkForScore(c, fn); });
}

if (regionSel && regionSel.addEventListener) regionSel.addEventListener('change', render);
if (programmeSel && programmeSel.addEventListener) programmeSel.addEventListener('change', render);
if (form && form.addEventListener) {
  form.addEventListener('submit', function (e) {
    if (e && e.preventDefault) e.preventDefault();
    writeAnswersToUrl();
  });
}

// Reproduce a shared result: answers encoded in the URL hash (or a
// legacy query link) are applied before the first render (unknown ids
// and indexes already filtered out by parseShareQuery). The hash wins
// when both are present; the query is the fallback for older links.
var shared = parseShareQuery(currentHash());
var sharedKeys = Object.keys(shared);
if (sharedKeys.length === 0) shared = parseShareQuery(currentSearch());
Object.keys(shared).forEach(function (pid) {
  if (!answers[pid]) answers[pid] = {};
  Object.keys(shared[pid]).forEach(function (i) {
    answers[pid][i] = shared[pid][i];
  });
});

render();
renderPrintSummary();
if (printBtn && printBtn.addEventListener && typeof window.print === 'function') {
  printBtn.addEventListener('click', function () { window.print(); });
}

// Exposed for the regression tests (tests/gcc-eligibility.test.js).
window.GccEligibility = {
  safeHref: safeHref,
  isISODate: isISODate,
  normalizeProgrammes: normalizeProgrammes,
  scoreProgramme: scoreProgramme,
  verdictText: verdictText,
  cardElement: cardElement,
  filtered: filtered,
  render: render,
  getData: function () { return DATA; },
  getAnswers: function () { return answers; },
  parseShareQuery: parseShareQuery,
  buildShareQuery: buildShareQuery,
  writeAnswersToUrl: writeAnswersToUrl,
  currentHash: currentHash,
  renderPrintSummary: renderPrintSummary,
};
