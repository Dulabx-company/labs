'use strict';
// EU Partner Shortlist: filter the CORDIS partners from the EU Partner
// Finder snapshot (../eu-partner-finder/partners.js), tick the ones you
// want, and export the shortlist as CSV or a printable one-page summary.
//
// Data: window.EU_PARTNERS, loaded by the Partner Finder page's own
// partners.js, so this page never carries a second copy that can drift.
// The ticked organisation ids are saved in localStorage only
// (key SHORTLIST_KEY); nothing leaves the browser, there is no account,
// no server and no tracking.
//
// A share link (#shortlist=<id>,<id>) carries the ticked ids in the URL
// hash — the hash is never sent to a server. On load, a shared hash wins
// over the browser-local ticks (unknown ids are silently ignored).
// Ticks also keep the address-bar hash in sync live (replaceState, no
// history entries), and a hashchange while the page is open (a pasted
// link) re-applies the shared ids the same way.
//
// Rendering is textContent-only (never innerHTML with feed data). Only
// absolute https:// URLs without embedded credentials become links.
// CSV fields are quoted/escaped and a leading formula character
// (= + - @) is neutralised, so a partner name cannot become a spreadsheet
// formula when the file is opened.

var SHORTLIST_KEY = 'eu-partner-shortlist-ids';
var CSV_FILENAME = 'eu-partner-shortlist.csv';
var CSV_HEADERS = ['Name', 'Country', 'ISO code', 'Organisation type', 'SME', 'Programme', 'Project title', 'CORDIS project', 'Website'];

function safeHttpsUrl(v) {
  var s = String(v == null ? '' : v).trim();
  var m = /^([A-Za-z][A-Za-z0-9+.-]*):\/\//.exec(s);
  if (!m || m[1].toLowerCase() !== 'https') return null;
  if (/[\s\u0000-\u0020\u007f<>\"]/.test(s)) return null;
  var authority = s.slice(s.indexOf('://') + 3).split(/[/?#]/, 1)[0];
  if (!authority || authority.indexOf('@') !== -1) return null;
  return s;
}

function csvField(v) {
  var s = String(v == null ? '' : v);
  if (s.indexOf('\u0000') !== -1) s = s.split('\u0000').join('');
  // Neutralise spreadsheet formula injection: a leading = + - @ tab or CR
  // would be evaluated as a formula by Excel/Sheets on open.
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function csvRow(partner) {
  var projectUrl = safeHttpsUrl(partner.projectUrl) || '';
  var website = safeHttpsUrl(partner.website) || '';
  return [
    partner.name || '',
    partner.country || '',
    partner.isoCode || '',
    partner.activityType || '',
    partner.sme ? 'Yes' : 'No',
    partner.programme || '',
    partner.projectTitle || '',
    projectUrl,
    website,
  ].map(csvField).join(',');
}

function toCsv(rows) {
  var lines = [CSV_HEADERS.map(csvField).join(',')];
  (rows || []).forEach(function (p) { lines.push(csvRow(p)); });
  return lines.join('\r\n') + '\r\n';
}

// --- Filtering (same predicate shape as EU Partner Finder matches()) ---

function matchesPartner(p, filters) {
  if (!p || typeof p !== 'object') return false;
  var f = filters || {};
  var country = f.country ? String(f.country) : '';
  var activityType = f.activityType ? String(f.activityType) : '';
  var sme = (f.sme === '' || f.sme == null) ? '' : String(f.sme);
  var topic = f.topic ? String(f.topic).trim().toLowerCase() : '';
  if (country && p.country !== country) return false;
  if (activityType && p.activityType !== activityType) return false;
  if (sme && String(p.sme) !== sme) return false;
  if (topic) {
    var hay = [p.name, p.programme, p.projectTitle, p.activityType, p.country, p.website || '']
      .join(' ').toLowerCase();
    if (hay.indexOf(topic) === -1) return false;
  }
  return true;
}

function filterPartners(all, filters) {
  return (all || []).filter(function (p) { return matchesPartner(p, filters); });
}

function distinctSorted(values) {
  var seen = {};
  var out = [];
  (values || []).forEach(function (v) {
    var s = v == null ? '' : String(v);
    if (s && !seen[s]) { seen[s] = true; out.push(s); }
  });
  out.sort(function (a, b) { return a.localeCompare(b); });
  return out;
}

// --- Selection (ticked ids, kept in snapshot order on export) ---

function normalizeIds(ids) {
  var seen = {};
  var out = [];
  (ids || []).forEach(function (id) {
    var s = id == null ? '' : String(id);
    if (s && !seen[s]) { seen[s] = true; out.push(s); }
  });
  return out;
}

function toggleId(ids, id) {
  var s = String(id);
  var list = normalizeIds(ids);
  var i = list.indexOf(s);
  if (i === -1) list.push(s); else list.splice(i, 1);
  return list;
}

function selectedPartners(all, ids) {
  var wanted = {};
  normalizeIds(ids).forEach(function (id) { wanted[id] = true; });
  return (all || []).filter(function (p) { return p && wanted[String(p.id)] === true; });
}

function summaryCounts(rows) {
  var list = rows || [];
  return {
    total: list.length,
    countries: distinctSorted(list.map(function (p) { return p.country; })).length,
    smes: list.filter(function (p) { return p.sme === true; }).length,
  };
}

function printSummaryText(rows) {
  var counts = summaryCounts(rows);
  var lines = [
    'EU partner shortlist',
    counts.total + ' partner' + (counts.total === 1 ? '' : 's') +
      ' · ' + counts.countries + ' countr' + (counts.countries === 1 ? 'y' : 'ies') +
      ' · ' + counts.smes + ' SME' + (counts.smes === 1 ? '' : 's'),
  ];
  (rows || []).forEach(function (p, i) {
    lines.push((i + 1) + '. ' + (p.name || '') + ' — ' + (p.country || '') +
      (p.activityType ? ' · ' + p.activityType : '') +
      (p.sme ? ' · SME' : ''));
    if (p.projectTitle) lines.push('   ' + p.projectTitle + (p.programme ? ' (' + p.programme + ')' : ''));
  });
  return lines.join('\n');
}

// --- Browser-local persistence of the ticked ids (guarded everywhere) ---

function selectionStorage() {
  try {
    return (typeof localStorage !== 'undefined' && localStorage) || null;
  } catch (e) {
    return null;
  }
}

function loadSelection() {
  var store = selectionStorage();
  if (!store) return [];
  try {
    var raw = store.getItem(SHORTLIST_KEY);
    if (!raw) return [];
    var parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? normalizeIds(parsed) : [];
  } catch (e) {
    return [];
  }
}

function saveSelection(ids) {
  var store = selectionStorage();
  if (!store) return false;
  try {
    store.setItem(SHORTLIST_KEY, JSON.stringify(normalizeIds(ids)));
    return true;
  } catch (e) {
    return false;
  }
}

function clearSelectionStorage() {
  var store = selectionStorage();
  if (!store) return;
  try { store.removeItem(SHORTLIST_KEY); } catch (e) { /* nothing to remove */ }
}

// --- Shareable link (#shortlist=<id>,<id>) — encoded in the URL hash ---

var SHARE_PARAM = 'shortlist=';
var SHARE_MAX_IDS = 200;
var SHARE_ID_RE = /^[A-Za-z0-9._-]+$/;

// Only ids the hash can honestly carry: non-empty strings made of the
// characters organisation ids use (CORDIS ids are digits; no comma,
// slash, space or control chars), deduped in first-seen order and capped
// so a pasted mega-link cannot spin the page. Everything else drops.
function cleanShareIds(ids) {
  var seen = {};
  var out = [];
  (ids || []).forEach(function (id) {
    var s = String(id == null ? '' : id).trim();
    if (!SHARE_ID_RE.test(s)) return;
    if (seen[s]) return;
    seen[s] = true;
    out.push(s);
  });
  return out.slice(0, SHARE_MAX_IDS);
}

function encodeShareHash(ids) {
  var clean = cleanShareIds(ids);
  return clean.length ? '#' + SHARE_PARAM + clean.map(encodeURIComponent).join(',') : '';
}

// Parse a location.hash value (with or without the leading '#'). Returns
// null when the hash carries no shortlist param at all — the caller then
// falls back to the browser-local shortlist. A present-but-empty or
// malformed param decodes to an empty list. Each token is URI-decoded
// (a bad escape drops that token only) and cleaned like encodeShareHash.
function decodeShareHash(hash) {
  var s = typeof hash === 'string' ? hash : '';
  if (s.charAt(0) === '#') s = s.slice(1);
  if (s.indexOf(SHARE_PARAM) !== 0) return null;
  var rest = s.slice(SHARE_PARAM.length);
  var amp = rest.indexOf('&');
  if (amp !== -1) rest = rest.slice(0, amp);
  if (!rest) return [];
  var decoded = [];
  rest.split(',').forEach(function (tok) {
    try { decoded.push(decodeURIComponent(tok)); } catch (e) { /* drop token */ }
  });
  return cleanShareIds(decoded);
}

function currentHash() {
  try {
    if (typeof location !== 'undefined' && location && typeof location.hash === 'string') {
      return location.hash;
    }
  } catch (e) { /* fall through */ }
  return '';
}

// Keep only shared ids present in the snapshot; order follows the snapshot.
function knownShareIds(ids) {
  var wanted = {};
  (ids || []).forEach(function (id) { wanted[String(id)] = true; });
  var out = [];
  allPartners().forEach(function (p) {
    var id = String(p && p.id);
    if (wanted[id] && out.indexOf(id) === -1) out.push(id);
  });
  return out;
}

function shareUrlFor(ids) {
  var hash = encodeShareHash(ids);
  var here = '';
  try {
    if (typeof location !== 'undefined' && location && typeof location.href === 'string' && location.href) {
      here = location.href.split('#', 1)[0];
    }
  } catch (e) { /* fall through */ }
  return (here || 'https://dulabx-company.github.io/labs/eu-partner-shortlist/') + hash;
}

function setShareHash(ids) {
  var hash = encodeShareHash(ids);
  try {
    if (typeof history !== 'undefined' && history && history.replaceState) {
      var url = (typeof location !== 'undefined' && location) ? location.pathname + location.search + hash : hash;
      history.replaceState(history.state || null, '', url);
      return true;
    }
  } catch (e) { /* fall through */ }
  try {
    if (typeof location !== 'undefined' && location) location.hash = hash;
  } catch (e) { /* fall through */ }
  return false;
}

function applyShareIds(ids) {
  selectedIds = knownShareIds(cleanShareIds(ids));
  saveSelection(selectedIds);
  renderAll();
  return selectedIds.slice();
}

// Keep the address-bar hash carrying the current ticks live, so copying
// the page URL at any moment shares exactly what is ticked. Known ids
// only; an empty shortlist drops the param. replaceState adds no history.
function syncShareHashToTicks() {
  return setShareHash(knownShareIds(selectedIds));
}

// Re-apply a shared hash that changed while the page is open (pasted
// link, back/forward). A hash without the shortlist param (plain anchor,
// or no hash) leaves the ticks untouched. Returns null if ignored.
function applySharedHashChange(hash) {
  var shared = decodeShareHash(typeof hash === 'string' ? hash : currentHash());
  if (shared === null) return null;
  return applyShareIds(shared);
}

// --- Page state and DOM (all guarded so the pure helpers test headlessly) ---

var selectedIds = loadSelection();

// --- Honest empty states ---------------------------------------------------
//
// The snapshot arrives via the Finder page's own partners.js. When that
// script failed to load (or loaded empty), the page must say so in
// plain words instead of showing a blank list, a real-looking "0
// partners found" and pickers that silently do nothing. The same
// honesty covers a filter narrower than the data ("no matches" plus a
// Clear filters action) and the export buttons (disabled with the
// reason shown, never a silent no-op or a header-only file).

var DATASET_LOAD_FAIL_TEXT = 'Partner data could not load on this page. Reload the page to try again — your saved shortlist is kept in this browser.';

function datasetLoaded() {
  return allPartners().length > 0;
}

function explicitEmptyText() {
  return allPartners().length === 0 ? DATASET_LOAD_FAIL_TEXT : null;
}

// True when any filter control holds a non-blank value.
function filtersActive(filters) {
  var f = filters || {};
  return Boolean(f.country || f.activityType || f.sme || (f.topic && String(f.topic).trim()));
}

function allPartners() {
  var list = (typeof window !== 'undefined' && window.EU_PARTNERS) || [];
  return Array.isArray(list) ? list : [];
}

function el(id) {
  if (typeof document === 'undefined' || !document.getElementById) return null;
  return document.getElementById(id);
}

function currentFilters() {
  var countryEl = el('country');
  var typeEl = el('activityType');
  var smeEl = el('smeFilter');
  var topicEl = el('topic');
  return {
    country: countryEl ? String(countryEl.value || '') : '',
    activityType: typeEl ? String(typeEl.value || '') : '',
    sme: smeEl ? String(smeEl.value || '') : '',
    topic: topicEl ? String(topicEl.value || '') : '',
  };
}

function linkOrText(value, href) {
  var text = value == null ? '' : String(value);
  if (href) {
    var a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = text;
    return a;
  }
  return document.createTextNode(text);
}

function toggleSelection(id) {
  selectedIds = toggleId(selectedIds, id);
  var saved = saveSelection(selectedIds);
  syncShareHashToTicks();
  renderAll();
  return { ids: selectedIds.slice(), saved: saved };
}

// Tick or untick every partner currently visible under the active filters
// in one action. Hidden ticks always survive: tick-all-visible adds only
// the visible ids, untick-visible removes only the visible ids. Returns
// the counts a status line can report honestly.
function tickVisiblePartners(list) {
  var visible = (list || []).map(function (p) { return String(p && p.id); })
    .filter(function (id) { return id && id !== 'undefined' && id !== 'null'; });
  var before = selectedIds.length;
  selectedIds = normalizeIds(selectedIds.concat(visible));
  var saved = saveSelection(selectedIds);
  syncShareHashToTicks();
  renderAll();
  return {
    ids: selectedIds.slice(),
    saved: saved,
    visible: visible.length,
    added: selectedIds.length - before,
    total: selectedIds.length,
  };
}

function untickVisiblePartners(list) {
  var visible = {};
  (list || []).forEach(function (p) { visible[String(p && p.id)] = true; });
  var kept = normalizeIds(selectedIds).filter(function (id) { return !visible[id]; });
  var removed = selectedIds.length - kept.length;
  selectedIds = kept;
  var saved = saveSelection(selectedIds);
  syncShareHashToTicks();
  renderAll();
  return {
    ids: selectedIds.slice(),
    saved: saved,
    visible: Object.keys(visible).length,
    removed: removed,
    total: selectedIds.length,
  };
}

function visibleFilteredPartners() {
  return filterPartners(allPartners(), currentFilters());
}

function tickAllVisible() {
  var status = el('exportStatus');
  var visible = visibleFilteredPartners();
  if (!datasetLoaded()) {
    if (status) status.textContent = explicitEmptyText();
    return tickVisiblePartners([]);
  }
  if (visible.length === 0) {
    if (status) status.textContent = 'No partners match your filters — nothing to tick.';
    return tickVisiblePartners([]);
  }
  var result = tickVisiblePartners(visible);
  if (status) {
    status.textContent = result.added === 0
      ? 'All ' + visible.length + ' visible partner' + (visible.length === 1 ? '' : 's') + ' already ticked (' + result.total + ' total).'
      : 'Ticked ' + result.added + ' visible partner' + (result.added === 1 ? '' : 's') + ' — ' + result.total + ' ticked in total.';
  }
  return result;
}

function untickVisible() {
  var status = el('exportStatus');
  var visible = visibleFilteredPartners();
  if (!datasetLoaded()) {
    if (status) status.textContent = explicitEmptyText();
    return untickVisiblePartners([]);
  }
  if (visible.length === 0) {
    if (status) status.textContent = 'No partners match your filters — nothing to untick.';
    return untickVisiblePartners([]);
  }
  var result = untickVisiblePartners(visible);
  if (status) {
    status.textContent = result.removed === 0
      ? 'No visible partners were ticked — nothing changed (' + result.total + ' ticked in total).'
      : 'Unticked ' + result.removed + ' visible partner' + (result.removed === 1 ? '' : 's') + ' — ' + result.total + ' ticked in total.';
  }
  return result;
}

function clearSelection() {
  selectedIds = [];
  clearSelectionStorage();
  setShareHash([]);
  renderAll();
  var status = el('exportStatus');
  if (status) status.textContent = 'Shortlist cleared.';
  return selectedIds.slice();
}

function cardElement(p) {
  var picked = selectedIds.indexOf(String(p.id)) !== -1;
  var card = document.createElement('div');
  card.className = 'result-card';

  var pickRow = document.createElement('p');
  pickRow.className = 'pick-row';
  var box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = picked;
  box.setAttribute('aria-label', 'Add ' + String(p.name || '') + ' to shortlist');
  box.addEventListener('change', function () { toggleSelection(p.id); });
  var pickLabel = document.createElement('label');
  pickLabel.appendChild(box);
  pickLabel.appendChild(document.createTextNode(' Shortlist: ' + String(p.name || '')));
  pickRow.appendChild(pickLabel);
  card.appendChild(pickRow);

  var h3 = document.createElement('h3');
  h3.appendChild(linkOrText(p.name, safeHttpsUrl(p.projectUrl)));
  card.appendChild(h3);

  var badges = document.createElement('div');
  [p.country, p.activityType].forEach(function (txt) {
    if (!txt) return;
    var b = document.createElement('span');
    b.className = 'badge';
    b.textContent = String(txt);
    badges.appendChild(b);
  });
  if (p.sme) {
    var sme = document.createElement('span');
    sme.className = 'badge sme-badge';
    sme.textContent = 'SME';
    badges.appendChild(sme);
  }
  card.appendChild(badges);

  var proj = document.createElement('p');
  var strong = document.createElement('strong');
  strong.textContent = 'Project:';
  proj.appendChild(strong);
  proj.appendChild(document.createTextNode(' ' + String(p.projectTitle || '') + ' '));
  var em = document.createElement('em');
  em.textContent = '(' + String(p.programme || '') + ')';
  proj.appendChild(em);
  card.appendChild(proj);

  var cordis = document.createElement('p');
  var cs = document.createElement('strong');
  cs.textContent = 'CORDIS:';
  cordis.appendChild(cs);
  cordis.appendChild(document.createTextNode(' '));
  cordis.appendChild(linkOrText(p.projectUrl, safeHttpsUrl(p.projectUrl)));
  card.appendChild(cordis);

  if (p.website) {
    var site = document.createElement('p');
    var ss = document.createElement('strong');
    ss.textContent = 'Website:';
    site.appendChild(ss);
    site.appendChild(document.createTextNode(' '));
    site.appendChild(linkOrText(p.website, safeHttpsUrl(p.website)));
    card.appendChild(site);
  }
  return card;
}

function clearFilters() {
  ['country', 'activityType', 'smeFilter', 'topic'].forEach(function (id) {
    var n = el(id);
    if (n) n.value = '';
  });
  return renderResults();
}

function renderResults() {
  var list = el('list');
  if (!list) return [];
  var partners = allPartners();
  var filtered = filterPartners(partners, currentFilters());
  var stats = el('stats');
  list.textContent = '';
  var tickAllBtn = el('tickAllVisible');
  var untickBtn = el('untickVisible');
  if (tickAllBtn) tickAllBtn.disabled = !(datasetLoaded() && filtered.length > 0);
  if (untickBtn) {
    var visibleIds = {};
    filtered.forEach(function (f) { visibleIds[String(f.id)] = true; });
    var anyVisibleTicked = false;
    selectedPartners(partners, selectedIds).forEach(function (p) {
      if (visibleIds[String(p.id)]) anyVisibleTicked = true;
    });
    untickBtn.disabled = !(datasetLoaded() && filtered.length > 0 && anyVisibleTicked);
  }
  if (!datasetLoaded()) {
    if (stats) stats.textContent = explicitEmptyText();
    var failed = document.createElement('p');
    failed.className = 'no-results';
    failed.setAttribute('role', 'alert');
    failed.textContent = explicitEmptyText();
    list.appendChild(failed);
    return filtered;
  }
  if (stats) {
    stats.textContent = filtered.length + ' partner' + (filtered.length !== 1 ? 's' : '') + ' found';
  }
  if (filtered.length === 0) {
    var none = document.createElement('p');
    none.className = 'no-results';
    none.setAttribute('role', 'status');
    none.textContent = 'No partners match your filters — nothing was found, so there is nothing to tick yet.';
    list.appendChild(none);
    if (filtersActive(currentFilters())) {
      var clearer = document.createElement('button');
      clearer.type = 'button';
      clearer.textContent = 'Clear filters';
      clearer.addEventListener('click', clearFilters);
      list.appendChild(clearer);
    }
    return filtered;
  }
  filtered.forEach(function (p) { list.appendChild(cardElement(p)); });
  return filtered;
}

function renderShortlist() {
  var rows = selectedPartners(allPartners(), selectedIds);
  var countEl = el('selectedCount');
  if (countEl) {
    countEl.textContent = rows.length + ' selected';
  }
  var shareBtn = el('copyShare');
  if (shareBtn) shareBtn.disabled = rows.length === 0;
  // Exports stay disabled (with the reason in exportStatus) while the
  // shortlist is empty, so a click can never produce a header-only CSV
  // or an empty printout presented as real.
  var exportBtn = el('exportCsv');
  if (exportBtn) exportBtn.disabled = rows.length === 0;
  var printBtn = el('printSummary');
  if (printBtn) printBtn.disabled = rows.length === 0;
  var clearBtn = el('clearShortlist');
  if (clearBtn) clearBtn.disabled = rows.length === 0;
  var box = el('shortlistList');
  if (box) {
    box.textContent = '';
    if (rows.length === 0) {
      var empty = document.createElement('p');
      empty.className = 'no-results';
      empty.textContent = 'Nothing ticked yet — tick partners above to build your shortlist.';
      box.appendChild(empty);
    } else {
      var table = document.createElement('table');
      var thead = document.createElement('thead');
      var headRow = document.createElement('tr');
      ['Partner', 'Country', 'Type', 'Project', ''].forEach(function (h) {
        var th = document.createElement('th');
        th.scope = 'col';
        th.textContent = h;
        headRow.appendChild(th);
      });
      thead.appendChild(headRow);
      table.appendChild(thead);
      var tbody = document.createElement('tbody');
      rows.forEach(function (p) {
        var tr = document.createElement('tr');
        var nameTd = document.createElement('td');
        nameTd.appendChild(linkOrText(p.name, safeHttpsUrl(p.projectUrl)));
        var countryTd = document.createElement('td');
        countryTd.textContent = String(p.country || '');
        var typeTd = document.createElement('td');
        typeTd.textContent = String(p.activityType || '') + (p.sme ? ' · SME' : '');
        var projTd = document.createElement('td');
        projTd.textContent = String(p.projectTitle || '');
        var actionTd = document.createElement('td');
        var removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.textContent = 'Remove';
        removeBtn.setAttribute('aria-label', 'Remove ' + String(p.name || '') + ' from shortlist');
        removeBtn.addEventListener('click', function () { toggleSelection(p.id); });
        actionTd.appendChild(removeBtn);
        tr.appendChild(nameTd);
        tr.appendChild(countryTd);
        tr.appendChild(typeTd);
        tr.appendChild(projTd);
        tr.appendChild(actionTd);
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      box.appendChild(table);
    }
  }
  renderPrintSummary(rows);
  return rows;
}

function snapshotDateText() {
  var snap = (typeof window !== 'undefined' && window.EU_PARTNERS_SNAPSHOT) || {};
  var d = typeof snap.downloaded === 'string' ? snap.downloaded : '';
  return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(d) ? d : '';
}

function renderPrintSummary(rows) {
  var box = el('printArea');
  if (!box) return;
  var list = rows || selectedPartners(allPartners(), selectedIds);
  var counts = summaryCounts(list);
  box.textContent = '';

  var h = document.createElement('h2');
  h.textContent = 'EU partner shortlist';
  box.appendChild(h);

  var meta = document.createElement('p');
  meta.className = 'stats';
  var dateText = snapshotDateText();
  meta.textContent = counts.total + ' partner' + (counts.total === 1 ? '' : 's') +
    ' · ' + counts.countries + ' countr' + (counts.countries === 1 ? 'y' : 'ies') +
    ' · ' + counts.smes + ' SME' + (counts.smes === 1 ? '' : 's') +
    (dateText ? ' · CORDIS snapshot downloaded ' + dateText : '');
  box.appendChild(meta);

  if (list.length === 0) {
    var empty = document.createElement('p');
    empty.textContent = datasetLoaded()
      ? 'Nothing ticked yet — tick partners in the search above and this one-page summary fills in here. Nothing to print until at least one partner is ticked.'
      : 'Partner data could not load on this page, so there is nothing to summarise. Reload the page to try again.';
    box.appendChild(empty);
    return;
  }

  var table = document.createElement('table');
  var thead = document.createElement('thead');
  var headRow = document.createElement('tr');
  ['#', 'Partner', 'Country', 'Type', 'Project'].forEach(function (hText) {
    var th = document.createElement('th');
    th.scope = 'col';
    th.textContent = hText;
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  table.appendChild(thead);
  var tbody = document.createElement('tbody');
  list.forEach(function (p, i) {
    var tr = document.createElement('tr');
    var cells = [
      String(i + 1),
      String(p.name || ''),
      String(p.country || ''),
      String(p.activityType || '') + (p.sme ? ' (SME)' : ''),
      String(p.projectTitle || '') + (p.programme ? ' (' + p.programme + ')' : ''),
    ];
    cells.forEach(function (txt) {
      var td = document.createElement('td');
      td.textContent = txt;
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  box.appendChild(table);

  var foot = document.createElement('p');
  foot.className = 'stats';
  foot.textContent = 'Source: EU Partner Finder (CORDIS public snapshot). Confirm every partner and project with CORDIS before you apply.';
  box.appendChild(foot);
}

function renderAll() {
  renderResults();
  renderShortlist();
}

function downloadCsv(rows) {
  var csv = toCsv(rows);
  if (typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
    return { ok: false, csv: csv };
  }
  var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  var href = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = href;
  a.download = CSV_FILENAME;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  if (URL.revokeObjectURL) URL.revokeObjectURL(href);
  return { ok: true, csv: csv };
}

function exportSelectedCsv() {
  var status = el('exportStatus');
  var rows = selectedPartners(allPartners(), selectedIds);
  if (rows.length === 0) {
    if (status) status.textContent = 'Tick at least one partner first — nothing to export.';
    return { ok: false, rows: 0 };
  }
  var result = downloadCsv(rows);
  if (status) {
    status.textContent = result.ok
      ? 'Downloaded ' + CSV_FILENAME + ' (' + rows.length + ' partner' + (rows.length === 1 ? '' : 's') + ').'
      : 'Your browser cannot start the download — the CSV is ' + result.csv.length + ' characters.';
  }
  return { ok: result.ok, rows: rows.length, csv: result.csv };
}

function printShortlist() {
  renderPrintSummary(selectedPartners(allPartners(), selectedIds));
  var status = el('exportStatus');
  var n = selectedPartners(allPartners(), selectedIds).length;
  if (n === 0) {
    if (status) status.textContent = 'Tick at least one partner first — nothing to print.';
    return { ok: false, rows: 0 };
  }
  if (status) status.textContent = 'Opening the print view for your one-page summary.';
  if (typeof window !== 'undefined' && window.print) window.print();
  return { ok: true, rows: n };
}

// Copy the share link: clipboard API first, a hidden textarea +
// execCommand('copy') fallback for older browsers / non-secure contexts,
// and a prompt showing the link if copying still fails — the reader is
// never left without a way to share. Returns a promise resolving to
// {ok, url}; with nothing ticked it refuses like the exports do.
function copyShareLink() {
  var rows = selectedPartners(allPartners(), selectedIds);
  var status = el('exportStatus');
  if (!rows.length) {
    if (status) status.textContent = 'Tick at least one partner to share.';
    return Promise.resolve({ ok: false });
  }
  var url = shareUrlFor(selectedIds);
  setShareHash(selectedIds);
  function done(method) {
    if (status) {
      status.textContent = 'Share link copied (' + method + ') — ' + rows.length +
        ' partner' + (rows.length === 1 ? '' : 's') + ' ticked.';
    }
    return { ok: true, url: url };
  }
  function fallback() {
    var ta = document.createElement('textarea');
    ta.value = url;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    if (document.body && document.body.appendChild) document.body.appendChild(ta);
    if (ta.select) ta.select();
    var ok = false;
    try { ok = !!(document.execCommand && document.execCommand('copy')); } catch (e) { ok = false; }
    if (ta.remove) ta.remove();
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

function populateSelect(id, values) {
  var sel = el(id);
  if (!sel) return;
  values.forEach(function (v) {
    var opt = document.createElement('option');
    opt.value = v;
    opt.textContent = v;
    sel.appendChild(opt);
  });
}

function init() {
  if (typeof document === 'undefined') return;
  populateSelect('country', distinctSorted(allPartners().map(function (p) { return p.country; })));
  populateSelect('activityType', distinctSorted(allPartners().map(function (p) { return p.activityType; })));

  var note = el('snapshotNote');
  if (note) {
    if (!datasetLoaded()) {
      note.textContent = explicitEmptyText();
    } else {
      var dateText = snapshotDateText();
      note.textContent = 'Data: CORDIS snapshot' +
        (dateText ? ' · downloaded ' + dateText : '') +
        ' · ' + allPartners().length + ' partner organisations (same data as EU Partner Finder).';
    }
  }

  var searchBtn = el('search');
  if (searchBtn) searchBtn.addEventListener('click', renderResults);
  var tickAllBtn = el('tickAllVisible');
  if (tickAllBtn) tickAllBtn.addEventListener('click', tickAllVisible);
  var untickBtn = el('untickVisible');
  if (untickBtn) untickBtn.addEventListener('click', untickVisible);
  var resetBtn = el('reset');
  if (resetBtn) {
    resetBtn.addEventListener('click', function () {
      var c = el('country'); if (c) c.value = '';
      var a = el('activityType'); if (a) a.value = '';
      var s = el('smeFilter'); if (s) s.value = '';
      var t = el('topic'); if (t) t.value = '';
      renderResults();
    });
  }
  ['country', 'activityType', 'smeFilter'].forEach(function (id) {
    var node = el(id);
    if (node) node.addEventListener('change', renderResults);
  });
  var topicEl = el('topic');
  if (topicEl) topicEl.addEventListener('input', renderResults);

  var exportBtn = el('exportCsv');
  if (exportBtn) exportBtn.addEventListener('click', exportSelectedCsv);
  var shareBtn = el('copyShare');
  if (shareBtn) shareBtn.addEventListener('click', function () { copyShareLink(); });
  var printBtn = el('printSummary');
  if (printBtn) printBtn.addEventListener('click', printShortlist);
  var clearBtn = el('clearShortlist');
  if (clearBtn) clearBtn.addEventListener('click', clearSelection);

  // A share link wins over the browser-local ticks on load (unknown ids
  // ignored); without one, the saved ticks stand and the hash syncs.
  var shared = decodeShareHash(currentHash());
  if (shared !== null) {
    applyShareIds(shared);
  } else {
    syncShareHashToTicks();
    renderAll();
  }
}

// A share link pasted (or navigated to) while this page is already open
// re-applies its ticks instead of needing a reload. Plain anchors and
// hashes without the shortlist param are ignored by applySharedHashChange.
try {
  if (typeof window !== 'undefined' && window && window.addEventListener) {
    window.addEventListener('hashchange', function () { applySharedHashChange(); });
  }
} catch (e) { /* no event target: load-time handling in init() still applies */ }

init();

// Exposed for the regression tests (tests.match.js) and other Labs pages.
var api = {
  SHORTLIST_KEY: SHORTLIST_KEY,
  CSV_FILENAME: CSV_FILENAME,
  CSV_HEADERS: CSV_HEADERS.slice(),
  safeHttpsUrl: safeHttpsUrl,
  csvField: csvField,
  csvRow: csvRow,
  toCsv: toCsv,
  matchesPartner: matchesPartner,
  filterPartners: filterPartners,
  distinctSorted: distinctSorted,
  normalizeIds: normalizeIds,
  toggleId: toggleId,
  selectedPartners: selectedPartners,
  summaryCounts: summaryCounts,
  printSummaryText: printSummaryText,
  loadSelection: loadSelection,
  saveSelection: saveSelection,
  clearSelectionStorage: clearSelectionStorage,
  toggleSelection: toggleSelection,
  tickVisiblePartners: tickVisiblePartners,
  untickVisiblePartners: untickVisiblePartners,
  visibleFilteredPartners: visibleFilteredPartners,
  tickAllVisible: tickAllVisible,
  untickVisible: untickVisible,
  clearSelection: clearSelection,
  clearFilters: clearFilters,
  datasetLoaded: datasetLoaded,
  explicitEmptyText: explicitEmptyText,
  filtersActive: filtersActive,
  DATASET_LOAD_FAIL_TEXT: DATASET_LOAD_FAIL_TEXT,
  getSelectedIds: function () { return selectedIds.slice(); },
  exportSelectedCsv: exportSelectedCsv,
  printShortlist: printShortlist,
  encodeShareHash: encodeShareHash,
  decodeShareHash: decodeShareHash,
  cleanShareIds: cleanShareIds,
  knownShareIds: knownShareIds,
  shareUrlFor: shareUrlFor,
  setShareHash: setShareHash,
  applyShareIds: applyShareIds,
  applySharedHashChange: applySharedHashChange,
  copyShareLink: copyShareLink,
  pendingShare: function () { return decodeShareHash(currentHash()); },
  renderAll: renderAll,
  renderResults: renderResults,
  renderShortlist: renderShortlist,
  renderPrintSummary: renderPrintSummary,
  cardElement: cardElement,
};

if (typeof window !== 'undefined') window.EUPartnerShortlist = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
