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

// --- Page state and DOM (all guarded so the pure helpers test headlessly) ---

var selectedIds = loadSelection();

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
  renderAll();
  return { ids: selectedIds.slice(), saved: saved };
}

function clearSelection() {
  selectedIds = [];
  clearSelectionStorage();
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

function renderResults() {
  var list = el('list');
  if (!list) return [];
  var filtered = filterPartners(allPartners(), currentFilters());
  var stats = el('stats');
  if (stats) {
    stats.textContent = filtered.length + ' partner' + (filtered.length !== 1 ? 's' : '') + ' found';
  }
  list.textContent = '';
  if (filtered.length === 0) {
    var none = document.createElement('p');
    none.className = 'no-results';
    none.textContent = 'No partners match your criteria — try broadening your search.';
    list.appendChild(none);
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
    empty.textContent = 'Tick partners in the search above and this one-page summary fills in here.';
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
    var dateText = snapshotDateText();
    note.textContent = 'Data: CORDIS snapshot' +
      (dateText ? ' · downloaded ' + dateText : '') +
      ' · ' + allPartners().length + ' partner organisations (same data as EU Partner Finder).';
  }

  var searchBtn = el('search');
  if (searchBtn) searchBtn.addEventListener('click', renderResults);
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
  var printBtn = el('printSummary');
  if (printBtn) printBtn.addEventListener('click', printShortlist);
  var clearBtn = el('clearShortlist');
  if (clearBtn) clearBtn.addEventListener('click', clearSelection);

  renderAll();
}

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
  clearSelection: clearSelection,
  getSelectedIds: function () { return selectedIds.slice(); },
  exportSelectedCsv: exportSelectedCsv,
  printShortlist: printShortlist,
  renderAll: renderAll,
  renderResults: renderResults,
  renderShortlist: renderShortlist,
  renderPrintSummary: renderPrintSummary,
  cardElement: cardElement,
};

if (typeof window !== 'undefined') window.EUPartnerShortlist = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
