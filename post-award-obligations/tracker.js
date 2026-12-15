'use strict';
// Post-Award Obligations Tracker: turn the post-award terms in your grant
// agreement into a dated checklist.
//
// Award state (funder, award date, amount, link) and obligations live in
// browser-local localStorage only (key STORAGE_KEY): nothing leaves this
// page, no server, no account. An obligation carries either a direct due
// date or a "days after award" offset; the displayed/computed due date
// prefers the direct date, otherwise the offset applied to the award date.
// Offsets without an award date render as "due date unknown — set the award
// date" and sort after dated items.
//
// The bundled EXAMPLES are template obligations that show the shape of a
// checklist. They are explicitly not any funder's real terms.
//
// Rendering is textContent-only (never innerHTML). Only absolute https://
// URLs without userinfo become links.
//
// Exports are built locally (CSV via Blob download; plain-text summary via
// clipboard; print renders a printable area and calls window.print()).

var STORAGE_KEY = 'post-award-obligations-v1';

// Template obligations only — not any funder's real post-award terms.
var EXAMPLES = [
  { title: 'Submit interim progress report', type: 'reporting', offsetDays: 90, owner: 'Project lead', notes: 'Progress against milestones; keep evidence files named by month.' },
  { title: 'Final report and financial reconciliation', type: 'reporting', offsetDays: 0, owner: 'Finance', notes: 'Commonly due shortly after the project end — set your own due date from your agreement; reconcile bank statements to the approved budget line by line.' },
  { title: 'Interim payment milestone check', type: 'payment', offsetDays: 90, owner: 'Finance', notes: 'Confirm the interim instalment is released; log the reference.' },
  { title: 'Final payment milestone check', type: 'payment', offsetDays: 0, owner: 'Finance', notes: 'Final release normally follows acceptance of the final report.' },
  { title: 'Keep records available for the funder\u2019s audit window', type: 'records', offsetDays: 0, owner: 'Records custodian', notes: 'Agreements commonly keep records available for 3-5 years after final payment — check yours.' },
  { title: 'Procurement compliance for any sub-contracts', type: 'procurement', offsetDays: 0, owner: 'Procurement', notes: 'If the agreement requires competitive quotes for purchases, file the quotes before committing.' },
  { title: 'Hiring rules and minimum wage compliance', type: 'hiring', offsetDays: 0, owner: 'People', notes: 'Some awards bind you to local hiring and wage floors for funded roles — check your agreement.' },
  { title: 'IP and publication rules acknowledged', type: 'records', offsetDays: 0, owner: 'Legal/IP', notes: 'Note who owns resulting IP and any publication or press-release restrictions before you sign anything new.' },
];

var TYPES = ['reporting', 'payment', 'records', 'procurement', 'hiring', 'other'];

function safeHref(v) {
  var s = String(v == null ? '' : v).trim();
  var colon = s.indexOf(':');
  if (colon < 1 || s.slice(colon, colon + 3) !== '://') return null;
  if (s.slice(0, colon).toLowerCase() !== 'https') return null;
  if (/[\s\u0000-\u001f<>\"]/.test(s)) return null;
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

// Pure: due date = explicit due wins; else offsetDays applied to awardDate.
// Returns { known: boolean, date: 'YYYY-MM-DD' | null }.
function dueFor(ob, awardDate) {
  if (isISODate(ob.due)) return { known: true, date: ob.due };
  var off = Number(ob.offsetDays);
  if (isFinite(off) && off >= 0 && isISODate(awardDate)) {
    var d = new Date(awardDate + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + Math.round(off));
    return { known: true, date: d.toISOString().slice(0, 10) };
  }
  return { known: false, date: null };
}

function daysUntil(dateStr) {
  var ms = Date.parse(dateStr + 'T00:00:00Z') - Date.parse(todayStr() + 'T00:00:00Z');
  return Math.round(ms / 86400000);
}

function csvEscape(v) {
  var s = String(v == null ? '' : v);
  if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

// Pure: CSV text for one tracker state { award, obligations }.
function buildCSV(state) {
  var award = state.award || {};
  var header = ['obligation', 'type', 'due date', 'days after award', 'status', 'owner', 'notes'];
  var lines = [header.map(csvEscape).join(',')];
  var awardRow = [
    csvEscape('award'), csvEscape('meta'),
    csvEscape(award.date || ''), csvEscape(''),
    csvEscape(''), csvEscape(''),
    csvEscape('funder=' + (award.funder || '') + '; name=' + (award.name || '') + '; amount=' + (award.amount || '')),
  ];
  lines.push(awardRow.join(','));
  (state.obligations || []).forEach(function (ob) {
    var due = dueFor(ob, award.date);
    var status = !due.known ? 'no due date'
      : daysUntil(due.date) < 0 ? 'overdue'
      : daysUntil(due.date) <= 30 ? 'due within 30 days'
      : 'upcoming';
    lines.push([
      csvEscape(ob.title), csvEscape(ob.type), csvEscape(due.known ? due.date : ''),
      csvEscape(ob.offsetDays != null ? ob.offsetDays : ''), csvEscape(status),
      csvEscape(ob.owner), csvEscape(ob.notes),
    ].join(','));
  });
  return lines.join('\n');
}

// Pure: one plain-text line per obligation, filter-proof, for copy/print.
function summaryLine(ob, awardDate) {
  var due = dueFor(ob, awardDate);
  var s = (ob.title || '(untitled)') + ' — ' + (ob.type || 'other');
  s += due.known ? ' — due ' + due.date
    : ' — due date unknown (set the award date or a due date)';
  if (ob.owner) s += ' — owner: ' + ob.owner;
  return s;
}

function buildSummary(state) {
  var lines = [];
  var award = state.award || {};
  if (award.name || award.funder) {
    lines.push('Award: ' + [award.name, award.funder, award.date].filter(Boolean).join(' · '));
  }
  (state.obligations || []).forEach(function (ob) {
    lines.push(summaryLine(ob, award.date));
  });
  return lines.join('\n');
}

// ---------- browser wiring (kept out of the pure functions above) ----------

var store = {
  load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var v = JSON.parse(raw);
      if (!v || typeof v !== 'object') return null;
      return {
        award: (v.award && typeof v.award === 'object') ? v.award : {},
        obligations: Array.isArray(v.obligations) ? v.obligations : [],
      };
    } catch (e) { return null; }
  },
  save(state) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
  },
};

function boot() {
  var state = store.load() || { award: {}, obligations: [] };

  var $ = function (id) { return document.getElementById(id); };

  // Fill the type select.
  var typeSel = $('ob-type');
  TYPES.forEach(function (t) {
    var o = document.createElement('option');
    o.value = t; o.textContent = t;
    typeSel.appendChild(o);
  });

  function render() {
    var award = state.award || {};
    $('award-name').value = award.name || '';
    $('award-funder').value = award.funder || '';
    $('award-date').value = isISODate(award.date) ? award.date : '';
    $('award-amount').value = award.amount || '';
    var url = safeHref(award.url);
    $('award-url').value = url || '';

    var list = $('obligations-list');
    // textContent='' clears children like a real DOM element.
    list.textContent = '';
    (state.obligations || []).forEach(function (ob, i) {
      var li = document.createElement('li');
      var t = document.createElement('div'); t.className = 'title'; t.textContent = ob.title || '(untitled)';
      var meta = document.createElement('div'); meta.className = 'meta';
      var due = dueFor(ob, award.date);
      meta.textContent = (ob.type || 'other')
        + (due.known ? ' — due ' + due.date : ' — due date unknown')
        + (ob.owner ? ' — owner: ' + ob.owner : '');
      li.appendChild(t); li.appendChild(meta);
      if (ob.notes) {
        var n = document.createElement('div'); n.className = 'notes'; n.textContent = ob.notes;
        li.appendChild(n);
      }
      var controls = document.createElement('div'); controls.className = 'controls';
      var del = document.createElement('button');
      del.type = 'button'; del.textContent = 'Delete';
      del.addEventListener('click', function () {
        state.obligations.splice(i, 1);
        store.save(state); render();
      });
      var done = document.createElement('button');
      done.type = 'button'; done.textContent = 'Mark done';
      done.addEventListener('click', function () {
        if (ob.done) { delete ob.done; done.textContent = 'Mark done'; }
        else { ob.done = true; done.textContent = 'Undo done'; }
        store.save(state); render();
      });
      if (ob.done) { done.textContent = 'Undo done'; t.style.textDecoration = 'line-through'; }
      controls.appendChild(done); controls.appendChild(del);
      li.appendChild(controls);
      list.appendChild(li);
    });
    $('empty').hidden = (state.obligations || []).length > 0;
    list.hidden = (state.obligations || []).length === 0;

    var count = (state.obligations || []).length;
    var soon = 0;
    (state.obligations || []).forEach(function (ob) {
      var due = dueFor(ob, award.date);
      if (due.known) { var n = daysUntil(due.date); if (n <= 30) soon += 1; }
    });
    $('obligations-count').textContent = count + ' obligation' + (count === 1 ? '' : 's');
    $('due-soon-count').textContent = soon + ' due within 30 days or overdue';

    var any = count > 0;
    $('export-csv').disabled = !any;
    $('copy-summary').disabled = !any;
    $('print-summary').disabled = !any;
  }

  $('award-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    state.award = {
      name: $('award-name').value.trim(),
      funder: $('award-funder').value.trim(),
      date: $('award-date').value.trim(),
      amount: $('award-amount').value.trim(),
      url: safeHref($('award-url').value) || '',
    };
    store.save(state);
    $('award-status').textContent = 'Award saved in this browser.';
    render();
  });

  $('obligation-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var title = $('ob-title').value.trim();
    if (!title) { $('obligation-status').textContent = 'Give the obligation a name first.'; return; }
    var offset = $('ob-offset-days').value.trim();
    state.obligations.push({
      title: title,
      type: typeSel.value || 'other',
      due: isISODate($('ob-due').value) ? $('ob-due').value : '',
      offsetDays: offset === '' ? null : Number(offset),
      owner: $('ob-owner').value.trim(),
      notes: $('ob-notes').value.trim(),
    });
    store.save(state);
    $('obligation-status').textContent = 'Obligation added.';
    $('ob-title').value = ''; $('ob-due').value = ''; $('ob-offset-days').value = '';
    $('ob-owner').value = ''; $('ob-notes').value = '';
    render();
  });

  $('load-example').addEventListener('click', function () {
    state.obligations = EXAMPLES.map(function (e) {
      var c = {};
      Object.keys(e).forEach(function (k) { c[k] = e[k]; });
      return c;
    });
    store.save(state);
    render();
  });

  $('clear-all').addEventListener('click', function () {
    state.award = {}; state.obligations = [];
    store.save(state); render();
  });

  function download(filename, text, mime) {
    var blob = new Blob([text], { type: mime });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(a.href);
  }

  $('export-csv').addEventListener('click', function () {
    var award = state.award || {};
    var funderSlug = (award.funder || 'grant').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    download(funderSlug + '-post-award-obligations.csv', buildCSV(state), 'text/csv');
    $('export-status').textContent = 'CSV downloaded.';
  });

  $('copy-summary').addEventListener('click', function () {
    var text = buildSummary(state);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () { $('export-status').textContent = 'Summary copied.'; },
        function () { $('export-status').textContent = 'Copy failed — nothing left the page.'; });
    } else {
      $('export-status').textContent = 'Copy not available in this browser.';
    }
  });

  $('print-summary').addEventListener('click', function () {
    var area = $('printArea');
    area.textContent = '';
    var h = document.createElement('h2');
    h.textContent = 'Post-award obligations' + ((state.award && state.award.name) ? ' — ' + state.award.name : '');
    area.appendChild(h);
    var ul = document.createElement('ul');
    (state.obligations || []).forEach(function (ob) {
      var li = document.createElement('li');
      li.textContent = summaryLine(ob, (state.award || {}).date);
      ul.appendChild(li);
    });
    area.appendChild(ul);
    var src = document.createElement('p');
    src.textContent = 'Template tracker by Dulabx Labs — confirm every obligation and date against your signed award agreement.';
    area.appendChild(src);
    window.print();
  });

  render();
}

// Exported for tests.
module.exports = {
  safeHref: safeHref,
  isISODate: isISODate,
  dueFor: dueFor,
  daysUntil: daysUntil,
  buildCSV: buildCSV,
  summaryLine: summaryLine,
  buildSummary: buildSummary,
  EXAMPLES: EXAMPLES,
  TYPES: TYPES,
  STORAGE_KEY: STORAGE_KEY,
};

// Wire the browser page only in a real DOM (the test harness loads the pure
// functions from module.exports; boot runs when DOM ids exist).
if (typeof document !== 'undefined' && document.getElementById && document.getElementById('award-form')) {
  boot();
}
