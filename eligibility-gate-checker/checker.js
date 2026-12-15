'use strict';
// EU/GCC eligibility-gate checker: tick the official gates quoted on the
// live research page (https://dulabx-company.github.io/research/gcc-eu-
// eligibility-gate/) and see per-gate pass / fail / not-yet plus a
// readiness summary.
//
// Gates live in gates.js (window.ELIG_GATES), each paraphrased from text
// quoted verbatim on that page and linked to the official funder page.
// Nothing here is invented, and no gate text covers funders whose pages
// could not be read back verbatim (see the Honest gaps section of the
// research page). This is guidance only, not legal or application advice
// — confirm every gate on the official page and in the current call
// text before applying.
//
// Rendering is textContent-only (never innerHTML). Only absolute https://
// URLs without embedded credentials (userinfo) may become links. Answers
// are encoded in the URL hash (never the query) on every tick, so a
// result reproduces when the link is opened; malformed pairs, unknown
// gate ids and unknown verdicts are ignored, so a link can never point
// at a gate or verdict that does not exist.

var GATE_VERDICT = { pass: 1, fail: 2 };

function safeHref(v) {
  var s = String(v == null ? '' : v).trim();
  var m = /^([A-Za-z][A-Za-z0-9+.-]*):(?=\/\/)/.exec(s);
  if (!m || m[1].toLowerCase() !== 'https') return null;
  if (/[\s\u0000-\u0020\u007f<>"]/.test(s)) return null;
  var authority = s.slice(s.indexOf('://') + 3).split(/[/?#]/, 1)[0];
  if (!authority || authority.indexOf('@') !== -1) return null;
  return s;
}

function normalizeGates(raw) {
  // Realm-safe array check (the data segment may be loaded in its own
  // vm realm, where Array.isArray disagrees with this realm's Array).
  var toStr = Object.prototype.toString.call(raw);
  var list = toStr === '[object Array]'
    ? raw
    : (raw && Array.isArray(raw.gates) ? raw.gates : null);
  if (!list) return null;
  var out = [];
  var seen = {};
  list.forEach(function (g) {
    if (!g || typeof g !== 'object') return;
    if (!g.id || !g.text || !g.source || !g.category) return;
    if (!safeHref(g.url)) return;
    var id = String(g.id);
    if (seen[id]) return;
    seen[id] = true;
    out.push({
      id: id,
      category: String(g.category),
      gate: g.gate === true,
      text: String(g.text),
      source: String(g.source),
      url: String(g.url),
    });
  });
  return out;
}

// Per-gate status: 'pass', 'fail', or 'notyet' (unticked).
function gateStatus(gate, verdict) {
  if (verdict === 'pass' || verdict === 'fail') return verdict;
  return 'notyet';
}

function gateStatusText(gate, verdict) {
  var st = gateStatus(gate, verdict);
  var head = gate.gate ? 'Gate' : 'Check';
  if (st === 'pass') return head + ': pass';
  if (st === 'fail') return head + ': fail';
  return head + ': not yet checked';
}

// Readiness summary over the whole set. A failed gate blocks outright;
// failed non-gate checks do not block. verdict is one of:
// 'blocked' (any gate failed), 'ready' (every gate passed, no fail left),
// 'nearly' (every gate passed, some check failed), 'notyet' (some gate
// not yet cleared — nothing failed, but the screen is incomplete).
function summarizeGates(data, answers) {
  var ans = answers || {};
  var gatesTotal = 0, gatesPassed = 0, gatesFailed = 0, gatesPending = 0;
  var checksFailed = 0, passed = 0, failed = 0, pending = 0;
  var failedGateTexts = [];
  data.forEach(function (g) {
    var st = gateStatus(g, ans[g.id]);
    if (g.gate) {
      gatesTotal++;
      if (st === 'pass') gatesPassed++;
      else if (st === 'fail') { gatesFailed++; failedGateTexts.push(g.text); }
      else gatesPending++;
    }
    if (st === 'pass') passed++;
    else if (st === 'fail') { failed++; if (!g.gate) checksFailed++; }
    else pending++;
  });
  var verdict;
  if (gatesFailed > 0) verdict = 'blocked';
  else if (gatesPending > 0) verdict = 'notyet';
  else if (checksFailed > 0) verdict = 'nearly';
  else verdict = 'ready';
  return {
    gatesTotal: gatesTotal, gatesPassed: gatesPassed,
    gatesFailed: gatesFailed, gatesPending: gatesPending,
    checksFailed: checksFailed,
    passed: passed, failed: failed, pending: pending,
    total: data.length, failedGateTexts: failedGateTexts,
    verdict: verdict,
  };
}

function summaryText(s) {
  if (!s || s.total === 0) return 'No gates loaded.';
  if (s.verdict === 'blocked') {
    return 'Blocked: ' + s.gatesFailed + ' gate' +
      (s.gatesFailed === 1 ? '' : 's') +
      ' failing — fix those before you write anything. ' +
      s.passed + ' of ' + s.total + ' items pass, ' + s.failed +
      ' fail, ' + s.pending + ' not yet checked.';
  }
  if (s.verdict === 'notyet') {
    return 'Not through the gate yet: ' + s.gatesPending + ' gate' +
      (s.gatesPending === 1 ? '' : 's') + ' not checked. ' +
      s.passed + ' of ' + s.total + ' items pass, ' + s.failed +
      ' fail, ' + s.pending + ' to check.';
  }
  if (s.verdict === 'nearly') {
    return 'Gates pass, checks remain: ' + s.checksFailed + ' non-gate check' +
      (s.checksFailed === 1 ? '' : 's') + ' failing. ' +
      s.passed + ' of ' + s.total + ' items pass, ' + s.failed +
      ' fail, ' + s.pending + ' to check. Confirm on the official page.';
  }
  return 'Clear on these gates as quoted (' + s.passed + ' of ' + s.total +
    ' pass). Confirm every gate on the official page and in the current call text.';
}

// --- Shareable answers in the URL hash ---------------------------------
// One 'a=<gate id>:<p|f>' pair per answered gate. On load, answers from
// the hash (first) or a legacy query string (fallback) are applied
// before the first render; every answer rewrites the hash in place.

function currentSearch() {
  if (typeof location === 'undefined' || !location) return '';
  return String(location.search || '');
}

function currentHash() {
  if (typeof location === 'undefined' || !location) return '';
  return String(location.hash || '');
}

var DATA = normalizeGates(window.ELIG_GATES) || [];
var answers = {}; // gate id -> 'pass' | 'fail'

function parseShareQuery(search) {
  var out = {};
  var s = String(search == null ? '' : search).trim();
  if (s.charAt(0) === '?' || s.charAt(0) === '#') s = s.slice(1);
  if (!s) return out;
  var known = {};
  DATA.forEach(function (g) { known[g.id] = true; });
  s.split('&').forEach(function (pair) {
    var eq = pair.indexOf('=');
    var key = eq === -1 ? pair : pair.slice(0, eq);
    var val = eq === -1 ? '' : pair.slice(eq + 1);
    if (key !== 'a') return;
    var dec;
    try { dec = decodeURIComponent(val); } catch (err) { return; }
    var colon = dec.indexOf(':');
    if (colon < 1) return;
    var gid = dec.slice(0, colon);
    if (!known[gid]) return;
    var code = dec.slice(colon + 1);
    if (code === 'p') out[gid] = 'pass';
    else if (code === 'f') out[gid] = 'fail';
  });
  return out;
}

function buildShareQuery(src) {
  var set = src || {};
  var pairs = [];
  DATA.forEach(function (g) {
    var v = set[g.id];
    if (v !== 'pass' && v !== 'fail') return;
    pairs.push('a=' + encodeURIComponent(g.id + ':' + (v === 'pass' ? 'p' : 'f')));
  });
  return pairs.join('&');
}

var shareDiv = document.getElementById('share');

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
      : 'Nothing ticked yet — mark each gate pass or fail to share a result.';
  }
  return url;
}

// --- Rendering (textContent-only) --------------------------------------

var statusDiv = document.getElementById('status');
var form = document.getElementById('gate-form');
var listDiv = document.getElementById('list');
var summaryDiv = document.getElementById('summary');
var printArea = document.getElementById('printArea');
var printBtn = document.getElementById('print-summary');
var statusById = {};

function refreshSummary() {
  if (!summaryDiv) return;
  summaryDiv.textContent = summaryText(summarizeGates(DATA, answers));
}

function refreshGate(id) {
  var el = statusById[id];
  var g = null;
  DATA.forEach(function (x) { if (x.id === id) g = x; });
  if (!el || !g) return;
  el.textContent = gateStatusText(g, answers[id]);
}

function renderPrintSummary() {
  if (!printArea) return;
  printArea.textContent = '';
  var s = summarizeGates(DATA, answers);
  var any = s.passed + s.failed > 0;
  if (!any) {
    printArea.textContent = 'No gates marked yet — mark each gate pass or fail and this printable summary updates.';
    if (printBtn) printBtn.disabled = true;
    return;
  }
  var h = document.createElement('h2');
  h.textContent = 'Eligibility-gate readiness summary';
  printArea.appendChild(h);
  var intro = document.createElement('p');
  intro.textContent = 'Generated from your pass/fail answers on the EU/GCC gates quoted on the Dulabx eligibility-gate research page. Guidance only, not legal or application advice — confirm every gate on the official funder page and in the current call text before applying.';
  printArea.appendChild(intro);
  var sv = document.createElement('p');
  sv.className = 'score';
  sv.textContent = summaryText(s);
  printArea.appendChild(sv);
  DATA.forEach(function (g) {
    var st = gateStatus(g, answers[g.id]);
    if (st === 'notyet') return;
    var h3 = document.createElement('h3');
    var href = safeHref(g.url);
    if (href) {
      var a = document.createElement('a');
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = g.text;
      h3.appendChild(a);
    } else {
      h3.textContent = g.text;
    }
    printArea.appendChild(h3);
    var meta = document.createElement('p');
    meta.className = 'meta';
    meta.textContent = gateStatusText(g, answers[g.id]) + ' | Category: ' + g.category +
      ' | Source: ' + g.source;
    printArea.appendChild(meta);
  });
  if (printBtn) printBtn.disabled = false;
}

function cardElement(g) {
  var card = document.createElement('article');
  card.className = 'gate-card';
  card.setAttribute('data-gate', g.id);

  var h3 = document.createElement('h3');
  h3.textContent = g.text;
  card.appendChild(h3);

  var meta = document.createElement('p');
  meta.className = 'meta';
  meta.textContent = 'Category: ' + g.category;
  card.appendChild(meta);

  var src = document.createElement('p');
  src.className = 'note';
  var href = safeHref(g.url);
  if (href) {
    src.appendChild(document.createTextNode('Source: '));
    var a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = g.source;
    src.appendChild(a);
    src.appendChild(document.createTextNode(' — not legal advice, check the official call'));
  } else {
    src.textContent = 'Source unavailable — check the official call';
  }
  card.appendChild(src);

  var groups = { pass: null, fail: null };
  ['pass', 'fail'].forEach(function (v) {
    var label = document.createElement('label');
    label.className = 'verdict';
    var box = document.createElement('input');
    box.type = 'radio';
    box.name = 'gate-' + g.id;
    box.value = v;
    box.checked = answers[g.id] === v;
    box.addEventListener('change', function () {
      if (box.checked) {
        answers[g.id] = v;
        refreshGate(g.id);
        refreshSummary();
        renderPrintSummary();
        writeAnswersToUrl();
      }
    });
    label.appendChild(box);
    label.appendChild(document.createTextNode(' ' + (v === 'pass' ? 'Pass' : 'Fail')));
    card.appendChild(label);
    groups[v] = box;
  });

  var st = document.createElement('p');
  st.className = 'score';
  st.setAttribute('data-gate-status', g.id);
  st.textContent = gateStatusText(g, answers[g.id]);
  card.appendChild(st);
  return card;
}

function walkForStatus(el, fn) {
  fn(el);
  (el.children || []).forEach(function (c) { walkForStatus(c, fn); });
}

function render() {
  if (!listDiv) return;
  listDiv.textContent = '';
  statusById = {};
  var shown = 0;
  DATA.forEach(function (g) {
    var card = cardElement(g);
    var st = null;
    walkForStatus(card, function (el) {
      if (el.className === 'score') st = el;
    });
    if (st) statusById[g.id] = st;
    listDiv.appendChild(card);
    shown++;
  });
  if (statusDiv) {
    statusDiv.textContent = DATA.length + ' EU/GCC gates quoted on the Dulabx ' +
      'eligibility-gate research page (funder pages verified 2026-12-15).';
  }
  refreshSummary();
}

if (form && form.addEventListener) {
  form.addEventListener('submit', function (e) {
    if (e && e.preventDefault) e.preventDefault();
    writeAnswersToUrl();
  });
}

// Reproduce a shared result: hash first, legacy query second.
var shared = parseShareQuery(currentHash());
var sharedKeys = Object.keys(shared);
if (sharedKeys.length === 0) shared = parseShareQuery(currentSearch());
Object.keys(shared).forEach(function (gid) { answers[gid] = shared[gid]; });

render();
renderPrintSummary();
if (printBtn && printBtn.addEventListener && typeof window.print === 'function') {
  printBtn.addEventListener('click', function () { window.print(); });
}

// Exposed for the regression tests (tests/eligibility-gate-checker.test.js).
window.EligGateChecker = {
  safeHref: safeHref,
  normalizeGates: normalizeGates,
  gateStatus: gateStatus,
  gateStatusText: gateStatusText,
  summarizeGates: summarizeGates,
  summaryText: summaryText,
  cardElement: cardElement,
  render: render,
  getData: function () { return DATA; },
  getAnswers: function () { return answers; },
  parseShareQuery: parseShareQuery,
  buildShareQuery: buildShareQuery,
  writeAnswersToUrl: writeAnswersToUrl,
  currentHash: currentHash,
  renderPrintSummary: renderPrintSummary,
};
