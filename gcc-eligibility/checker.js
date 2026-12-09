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
var answers = {}; // programme id -> {itemIndex: true}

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
  form.addEventListener('submit', function (e) { if (e && e.preventDefault) e.preventDefault(); });
}

render();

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
};
