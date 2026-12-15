'use strict';
// Grant-proposal outline generator (alpha #7): pick a public call type
// documented on the live research page
// (https://dulabx-company.github.io/research/grant-proposal-outline/)
// and get an outline built only from the section titles, limits and
// attachment names quoted there, each linked to its official funder
// source. Nothing here invents requirements, deadlines, amounts or
// eligibility -- the official call text governs.
//
// Rendering is textContent-only (never innerHTML). Only absolute
// https:// URLs without embedded credentials (userinfo) may become
// links, and only on allowlisted official hosts. The picked call type
// lives in the URL hash (never the query) on every change, so a shared
// link reproduces the same outline; unknown template ids in a link
// fall back to the first template (fail closed).

function safeHref(v) {
  var s = String(v == null ? '' : v).trim();
  var m = /^([A-Za-z][A-Za-z0-9+.-]*):(?=\/\/)/.exec(s);
  if (!m || m[1].toLowerCase() !== 'https') return null;
  if (/[\s\u0000-\u0020\u007f<>"]/.test(s)) return null;
  var authority = s.slice(s.indexOf('://') + 3).split(/[/?#]/, 1)[0];
  if (!authority || authority.indexOf('@') !== -1) return null;
  return s;
}

var OFFICIAL_HOSTS = {
  'ec.europa.eu': true,
  'eic.ec.europa.eu': true,
  'www.vinnova.se': true,
  'www.sidf.gov.sa': true,
  'smebank.gov.sa': true,
  'dulabx-company.github.io': true,
};

function isAllowedUrl(v) {
  var s = safeHref(v);
  if (!s) return false;
  var authority = s.slice(s.indexOf('://') + 3).split(/[/?#]/, 1)[0];
  var host = authority.split(':')[0].toLowerCase();
  return OFFICIAL_HOSTS[host] === true;
}

function normalizeTemplates(raw) {
  // Realm-safe array check (the data segment may be loaded in its own
  // vm realm, where Array.isArray disagrees with this realm's Array).
  var toStr = Object.prototype.toString.call(raw);
  var list = toStr === '[object Array]'
    ? raw
    : (raw && Array.isArray(raw.templates) ? raw.templates : null);
  if (!list) return null;
  var out = [];
  var seen = {};
  list.forEach(function (t) {
    if (!t || typeof t !== 'object') return;
    if (!t.id || !t.name || !t.summary) return;
    var id = String(t.id);
    if (seen[id]) return;
    var sectionsRaw = Object.prototype.toString.call(t.sections) === '[object Array]'
      ? t.sections : null;
    if (!sectionsRaw) return;
    var sections = [];
    var seenSec = {};
    sectionsRaw.forEach(function (sec) {
      if (!sec || typeof sec !== 'object') return;
      if (!sec.id || !sec.title || !sec.note) return;
      if (!isAllowedUrl(sec.url)) return;
      var sid = String(sec.id);
      if (seenSec[sid]) return;
      seenSec[sid] = true;
      sections.push({
        id: sid,
        title: String(sec.title),
        limit: sec.limit == null ? '' : String(sec.limit),
        onlyIfCallAsks: sec.onlyIfCallAsks === true,
        note: String(sec.note),
        url: String(sec.url),
      });
    });
    if (sections.length === 0) return;
    seen[id] = true;
    out.push({
      id: id,
      name: String(t.name),
      summary: String(t.summary),
      sections: sections,
    });
  });
  return out;
}

function templateById(data, id) {
  if (!data || data.length === 0) return null;
  var want = String(id == null ? '' : id);
  for (var i = 0; i < data.length; i++) {
    if (data[i].id === want) return data[i];
  }
  return data[0]; // fail closed: unknown id -> first template
}

function sectionLine(sec) {
  var line = sec.title;
  if (sec.onlyIfCallAsks) line += ' — include only if the current call asks for it';
  if (sec.limit) line += ' (' + sec.limit + ')';
  return line;
}

function outlineText(tpl) {
  var lines = [];
  lines.push(tpl.name);
  lines.push(tpl.summary);
  lines.push('The official call text governs — confirm every section, limit and attachment on the official page linked per item before writing.');
  lines.push('');
  tpl.sections.forEach(function (sec, i) {
    lines.push((i + 1) + '. ' + sectionLine(sec));
    lines.push('   ' + sec.note + ' — Source: ' + sec.url);
  });
  return lines.join('\n');
}

// --- Shareable selection in the URL hash -------------------------------
// One 't=<template id>' pair. On load, the hash (first) or a legacy
// query string (fallback) picks the template before the first render;
// every change rewrites the hash in place.

function currentSearch() {
  if (typeof location === 'undefined' || !location) return '';
  return String(location.search || '');
}

function currentHash() {
  if (typeof location === 'undefined' || !location) return '';
  return String(location.hash || '');
}

var DATA = normalizeTemplates(window.OUTLINE_TEMPLATES) || [];
var selectedId = DATA.length ? DATA[0].id : '';

function parseTemplateQuery(search) {
  var s = String(search == null ? '' : search).trim();
  if (s.charAt(0) === '?' || s.charAt(0) === '#') s = s.slice(1);
  if (!s) return '';
  var known = {};
  DATA.forEach(function (t) { known[t.id] = true; });
  var found = '';
  s.split('&').forEach(function (pair) {
    var eq = pair.indexOf('=');
    var key = eq === -1 ? pair : pair.slice(0, eq);
    var val = eq === -1 ? '' : pair.slice(eq + 1);
    if (key !== 't' || found) return;
    var dec;
    try { dec = decodeURIComponent(val); } catch (err) { return; }
    if (known[dec]) found = dec;
  });
  return found;
}

var shareDiv = document.getElementById('share');

function writeSelectionToUrl() {
  var query = selectedId ? 't=' + encodeURIComponent(selectedId) : '';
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
      ? 'Your call type is in the address bar — copy it to share this outline.'
      : 'Pick a call type to share an outline.';
  }
  return url;
}

// --- Rendering (textContent-only) --------------------------------------

var statusDiv = document.getElementById('status');
var form = document.getElementById('outline-form');
var picker = document.getElementById('template-picker');
var listDiv = document.getElementById('list');
var summaryDiv = document.getElementById('summary');
var printArea = document.getElementById('printArea');

function renderOutlineInto(container, tpl) {
  container.textContent = '';
  var h = document.createElement('h2');
  h.textContent = tpl.name;
  container.appendChild(h);
  var sum = document.createElement('p');
  sum.className = 'meta';
  sum.textContent = tpl.summary;
  container.appendChild(sum);
  var disc = document.createElement('p');
  disc.className = 'note';
  disc.textContent = 'Official call text governs — confirm every section, limit and attachment on the official page below before writing. No deadlines, amounts or eligibility are added here.';
  container.appendChild(disc);
  var ol = document.createElement('ol');
  tpl.sections.forEach(function (sec) {
    var li = document.createElement('li');
    var strong = document.createElement('strong');
    strong.textContent = sectionLine(sec);
    li.appendChild(strong);
    li.appendChild(document.createTextNode(' — ' + sec.note + ' '));
    var href = isAllowedUrl(sec.url) ? safeHref(sec.url) : null;
    if (href) {
      var a = document.createElement('a');
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = 'Official source';
      li.appendChild(a);
    }
    ol.appendChild(li);
  });
  container.appendChild(ol);
}

function renderPicker() {
  if (!picker) return;
  picker.textContent = '';
  DATA.forEach(function (t) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn template-btn' + (t.id === selectedId ? ' is-selected' : '');
    btn.setAttribute('data-template', t.id);
    btn.setAttribute('aria-pressed', t.id === selectedId ? 'true' : 'false');
    btn.textContent = t.name;
    btn.addEventListener('click', function () {
      selectedId = t.id;
      render();
      writeSelectionToUrl();
    });
    picker.appendChild(btn);
  });
}

function render() {
  var tpl = templateById(DATA, selectedId);
  if (tpl) selectedId = tpl.id;
  renderPicker();
  if (listDiv && tpl) renderOutlineInto(listDiv, tpl);
  if (printArea && tpl) renderOutlineInto(printArea, tpl);
  if (summaryDiv && tpl) {
    summaryDiv.textContent = tpl.sections.length + ' sections for ' + tpl.name +
      '. The official call text governs.';
  }
  if (statusDiv) {
    statusDiv.textContent = DATA.length + ' call types documented on the Dulabx ' +
      'grant-proposal-outline research page (verified 15 Dec 2026).';
  }
}

if (form && form.addEventListener) {
  form.addEventListener('submit', function (e) {
    if (e && e.preventDefault) e.preventDefault();
    writeSelectionToUrl();
  });
}

// --- Export: copy the selected outline as plain text, or download it ---
// outlineText() is the single source for the export bytes. Clipboard goes
// through navigator.clipboard when available, with a textarea +
// execCommand fallback; download uses a Blob object URL. Both are
// guarded so a missing API degrades to a labelled no-op, never a throw.

function selectedText() {
  var tpl = templateById(DATA, selectedId);
  return tpl ? outlineText(tpl) : '';
}

function fallbackCopy(text) {
  if (typeof document === 'undefined' || !document || !document.createElement) return false;
  var host = document.body && document.body.appendChild ? document.body : document;
  var ta = document.createElement('textarea');
  ta.value = text;
  host.appendChild(ta);
  if (ta.select) ta.select();
  var ok = false;
  try { ok = !!(document.execCommand && document.execCommand('copy')); } catch (err) { ok = false; }
  if (ta.parentNode && ta.parentNode.removeChild) ta.parentNode.removeChild(ta);
  else if (host.removeChild) host.removeChild(ta);
  return ok;
}

var COPY_LABEL = 'Copy outline as text';
var DOWN_LABEL = 'Download outline (.txt)';

function runCopy(btn) {
  var text = selectedText();
  var settle = function (ok) {
    if (!btn) return;
    btn.textContent = ok ? 'Copied' : 'Copy failed — select the text above';
    if (typeof setTimeout !== 'undefined') {
      setTimeout(function () { btn.textContent = COPY_LABEL; }, 2000);
    }
  };
  var nav = typeof navigator !== 'undefined' ? navigator : null;
  if (nav && nav.clipboard && nav.clipboard.writeText) {
    nav.clipboard.writeText(text).then(function () { settle(true); }, function () { settle(fallbackCopy(text)); });
  } else {
    settle(fallbackCopy(text));
  }
}

function runDownload() {
  var tpl = templateById(DATA, selectedId);
  var text = tpl ? outlineText(tpl) : '';
  if (!text) return false;
  if (typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return false;
  var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = 'proposal-outline-' + tpl.id + '.txt';
  var host = document.body && document.body.appendChild ? document.body : document;
  host.appendChild(a);
  if (a.click) a.click();
  if (host.removeChild) host.removeChild(a);
  if (URL.revokeObjectURL && typeof setTimeout !== 'undefined') {
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  return true;
}

var copyBtn = document.getElementById('copy-outline');
var downloadBtn = document.getElementById('download-outline');
if (copyBtn && copyBtn.addEventListener) {
  copyBtn.addEventListener('click', function () { runCopy(copyBtn); });
}
if (downloadBtn && downloadBtn.addEventListener) {
  downloadBtn.addEventListener('click', function () { runDownload(); });
}

// Reproduce a shared selection: hash first, legacy query second.
var shared = parseTemplateQuery(currentHash());
if (!shared) shared = parseTemplateQuery(currentSearch());
if (shared) selectedId = shared;

render();

// Exposed for the regression tests (tests/proposal-outline-generator.test.js).
window.ProposalOutlineGenerator = {
  safeHref: safeHref,
  isAllowedUrl: isAllowedUrl,
  normalizeTemplates: normalizeTemplates,
  templateById: templateById,
  sectionLine: sectionLine,
  outlineText: outlineText,
  render: render,
  getData: function () { return DATA; },
  getSelectedId: function () { return selectedId; },
  setSelectedId: function (id) { selectedId = String(id || ''); },
  parseTemplateQuery: parseTemplateQuery,
  writeSelectionToUrl: writeSelectionToUrl,
  currentHash: currentHash,
};
