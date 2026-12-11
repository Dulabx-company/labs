'use strict';
// Regression tests for the grant-shortlist page (node --test grant-shortlist/tests/).
// It loads the real bundled grants.js and shortlist.js against a minimal DOM
// stub, with a stubbed fetch so the live-feed path is exercised offline:
//   - the live GrantScout feed replaces the bundled snapshot when it loads;
//   - only deadlines today or later are listed (past and "rolling" dropped),
//     deduped by id, soonest first;
//   - only absolute https grant urls become links, and urls with embedded
//     credentials (userinfo) never become links;
//   - ticking a grant persists its id in localStorage, shows in the picked
//     list, and unticking / clearing removes it;
//   - CSV export quotes commas/quotes/newlines and carries the deadline,
//     days-until and funder link; ICS export is a valid all-day-event
//     calendar (BEGIN/END, UID, DTSTART/DTEND next day, folded lines);
//   - exporting with nothing picked refuses and produces no download;
//   - the bundled snapshot stays current (sorted, deduped, in-window).

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const here = __dirname;

function makeElement(tag) {
  const el = {
    tagName: tag,
    value: '',
    textContent: '',
    hidden: false,
    disabled: false,
    checked: false,
    type: '',
    className: '',
    href: '',
    download: '',
    rel: '',
    children: [],
    listeners: {},
    attrs: {},
    append(...kids) {
      this.children.push(...kids);
    },
    appendChild(k) {
      this.children.push(k);
      return k;
    },
    addEventListener(ev, fn) {
      (this.listeners[ev] = this.listeners[ev] || []).push(fn);
    },
    dispatchEvent(ev) {
      (this.listeners[ev.type] || []).slice().forEach((fn) => fn(ev));
    },
    fire(ev) {
      (this.listeners[ev] || []).slice().forEach((fn) => fn({ target: this }));
    },
    click() {
      this.fire('click');
    },
    remove() {},
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
  };
  Object.defineProperty(el, 'textContent', {
    get() { return this._text || ''; },
    set(v) {
      this._text = v;
      if (v === '') this.children.length = 0;
    },
  });
  return el;
}

function walk(el, fn) {
  fn(el);
  (el.children || []).forEach((c) => walk(c, fn));
}

function makeStorage(seed) {
  const data = { ...(seed || {}) };
  let failSet = false;
  return {
    getItem(k) {
      return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null;
    },
    setItem(k, v) {
      if (failSet) throw new Error('quota exceeded');
      data[k] = String(v);
    },
    removeItem(k) {
      delete data[k];
    },
    setFailSet(v) { failSet = !!v; },
    _dump() {
      return data;
    },
  };
}

function boot(fetchImpl, opts) {
  opts = opts || {};
  const window = {};
  window.location = { search: '', pathname: '/labs/grant-shortlist/' };
  window.history = { replaceState() {} };
  const dataCtx = vm.createContext({ window, console });
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'grants.js'), 'utf8'), dataCtx, { filename: 'grants.js' });

  const els = {};
  ['rows', 'count', 'empty', 'hint', 'picked-count', 'picked-list',
   'export-csv', 'export-ics', 'clear-picked', 'export-status']
    .forEach((id) => {
      els[id] = makeElement(id.split('-').pop());
    });

  const downloads = [];
  const document = {
    getElementById: (id) => els[id],
    createElement: (tag) => makeElement(tag),
    createTextNode: (t) => {
      const n = makeElement('#text');
      n.textContent = String(t);
      return n;
    },
    body: makeElement('body'),
  };

  const sandbox = { window, document, console, Date, Blob, setTimeout };
  sandbox.URL = {
    createObjectURL(blob) {
      const rec = { blob, url: 'blob:stub-' + downloads.length, text: null, name: null };
      downloads.push(rec);
      return rec.url;
    },
    revokeObjectURL() {},
  };
  // Record the download filename when the page clicks its anchor.
  const origCreate = document.createElement;
  document.createElement = (tag) => {
    const el = origCreate(tag);
    if (tag === 'a') {
      const realClick = el.click.bind(el);
      el.click = function () {
        const rec = downloads[downloads.length - 1];
        if (rec && rec.url === this.href) rec.name = this.download;
        realClick();
      };
    }
    return el;
  };
  if (typeof fetchImpl === 'function') sandbox.fetch = fetchImpl;
  else if (fetchImpl === 'reject') sandbox.fetch = () => Promise.reject(new Error('offline'));
  if (Object.prototype.hasOwnProperty.call(opts, 'storage')) {
    if (opts.storage === null) {
      sandbox.localStorage = Object.create(null, {
        getItem: { get() { throw new Error('storage blocked'); } },
        setItem: { get() { throw new Error('storage blocked'); } },
      });
    } else {
      sandbox.localStorage = makeStorage(opts.storage);
    }
  }
  const appCtx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'shortlist.js'), 'utf8'), appCtx, { filename: 'shortlist.js' });

  return { window, els, api: window.GrantShortlist, storage: sandbox.localStorage, downloads };
}

function liveResponse(items) {
  return () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(items) });
}

function shift(days) {
  const d = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function renderTree(els) {
  const out = [];
  walk(els.rows, (el) => out.push(el));
  return out;
}

const LIVE = [
  { id: 'due-today', title: 'Due today, with a comma', funder: 'EU "quoted" Funder', region: 'EU', deadline: shift(0), url: 'https://ec.europa.eu/today' },
  { id: 'due-week', title: 'Due in a week', funder: 'GCC Funder', region: 'GCC', deadline: shift(7), url: 'https://example.org/week' },
  { id: 'due-far', title: 'Due far ahead', funder: 'Nordic Funder', region: 'Denmark', deadline: shift(120), url: 'https://example.org/far' },
  { id: 'past-1', title: 'Closed yesterday', funder: 'Old Funder', region: 'EU', deadline: shift(-1), url: 'https://ec.europa.eu/old' },
  { id: 'rolling-1', title: 'Rolling grant', funder: 'EU Funder', region: 'EU', deadline: 'rolling', url: 'https://ec.europa.eu/rolling' },
  { id: 'evil-1', title: 'Evil grant', funder: 'Evil Funder', region: 'EU', deadline: shift(3), url: 'javascript:alert(1)' },
  { id: 'userinfo-1', title: 'Credentialed grant', funder: 'EU Funder', region: 'EU', deadline: shift(5), url: 'https://user:pass@evil.example/x' },
];

test('live feed replaces the bundled snapshot; past and rolling dropped, soonest first', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api } = booted;

  assert.strictEqual(
    api.getData().map((g) => g.id).join(','),
    'due-today,evil-1,userinfo-1,due-week,due-far');
  assert.match(els.count.textContent, /^5 open grants/);
  const deadlines = api.getData().map((g) => g.deadline);
  assert.deepStrictEqual(deadlines, deadlines.slice().sort());
});

test('user-info and javascript: grant urls render as plain text, never links; https still links', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const nodes = renderTree(booted.els);
  const links = nodes.filter((el) => el.tagName === 'a');
  assert.ok(links.length >= 2, 'valid https grants still render as links');
  assert.ok(links.every((a) => String(a.href).startsWith('https://')), 'no rendered link may leave https');
  assert.ok(!links.some((a) => String(a.href).includes('evil.example')), 'a userinfo url must not become a link');
  const rowTexts = nodes.filter((el) => el.tagName === 'td').map((el) => el.textContent);
  assert.ok(rowTexts.includes('Evil grant'), 'the javascript: grant title still shows as text');
  assert.ok(rowTexts.includes('Credentialed grant'), 'the userinfo grant title still shows as text');
});

test('safeHref allows only absolute https urls without embedded credentials', () => {
  const { api } = boot(null);
  assert.strictEqual(api.safeHref('https://example.org/a?b=1'), 'https://example.org/a?b=1');
  assert.strictEqual(api.safeHref('  https://example.org/x  '), 'https://example.org/x');
  assert.strictEqual(api.safeHref('http://example.org/x'), null);
  assert.strictEqual(api.safeHref('javascript:alert(1)'), null);
  assert.strictEqual(api.safeHref('data:text/html;base64,x'), null);
  assert.strictEqual(api.safeHref('//evil.example/x'), null);
  assert.strictEqual(api.safeHref('evil.example/x'), null);
  assert.strictEqual(api.safeHref('/relative/path'), null);
  assert.strictEqual(api.safeHref('https://x.org/" onclick="alert(1)'), null);
  assert.strictEqual(api.safeHref('https://***@evil.example/x'), null);
  assert.strictEqual(api.safeHref('https://user:pass@evil.example/x'), null);
  assert.strictEqual(api.safeHref('https://'), null);
  assert.strictEqual(api.safeHref('https:///path'), null);
  assert.strictEqual(api.safeHref('   '), null);
  assert.strictEqual(api.safeHref(''), null);
  assert.strictEqual(api.safeHref(null), null);
});

test('digestItems drops malformed entries, dedupes by id, keeps first occurrence', () => {
  const { api } = boot(null);
  const items = api.digestItems([
    null,
    'not-an-object',
    { id: 'no-title', funder: 'F', region: 'EU', deadline: shift(1), url: 'https://example.org/x' },
    { id: 'bad-date', title: 'T', funder: 'F', region: 'EU', deadline: '09/12/2026', url: 'https://example.org/x' },
    { id: 'dup', title: 'First copy', funder: 'F', region: 'EU', deadline: shift(2), url: 'https://example.org/first' },
    { id: 'dup', title: 'Second copy', funder: 'F', region: 'EU', deadline: shift(2), url: 'https://example.org/second' },
    { id: 'ok', title: 'OK grant', funder: 'F', region: 'EU', deadline: shift(1), url: 'https://example.org/ok' },
  ]);
  assert.strictEqual(items.map((g) => g.id).join(','), 'ok,dup');
  assert.strictEqual(items.find((g) => g.id === 'dup').title, 'First copy');
  assert.strictEqual(api.digestItems(null), null);
  assert.strictEqual(api.digestItems({}), null);
  assert.strictEqual(api.daysUntil(shift(1)), 1);
  assert.strictEqual(api.daysUntil(shift(0)), 0);
});

test('fetch failure keeps the bundled open-grants snapshot on screen', async () => {
  const booted = boot('reject');
  await booted.api.ready;
  const { els, window } = booted;
  const bundled = window.SHORTLIST_GRANTS || [];
  assert.ok(bundled.length > 0, 'bundled grants file should not be empty');
  const today = new Date().toISOString().slice(0, 10);
  const inWindow = bundled.filter((g) => g.deadline >= today).length;
  assert.ok(inWindow > 0, 'the bundled snapshot should carry grants still open');
  assert.match(els.count.textContent, new RegExp('^' + inWindow + ' open grant'));
  assert.ok(els.hint.textContent.includes('bundled'), 'the fallback should be signposted to the reader');
});

test('bundled open-grants snapshot is current: sorted, deduped, in-window, well-formed', () => {
  const booted = boot(null);
  const bundled = booted.window.SHORTLIST_GRANTS || [];
  assert.ok(bundled.length > 0, 'bundled grants file should not be empty');
  const today = new Date().toISOString().slice(0, 10);
  const ids = new Set();
  let prev = '';
  for (const g of bundled) {
    assert.ok(g.id && g.title && g.funder && g.region, 'bundled grant needs id/title/funder/region: ' + JSON.stringify(g));
    assert.match(g.deadline, /^\d{4}-\d{2}-\d{2}$/, 'deadline must be ISO date: ' + g.deadline);
    assert.ok(g.deadline >= today,
      'bundled deadline ' + g.deadline + ' is before today ' + today + ' — regenerate grant-shortlist/grants.js');
    assert.ok(!ids.has(g.id), 'duplicate bundled id: ' + g.id);
    ids.add(g.id);
    const key = g.deadline + '|' + g.title;
    assert.ok(key >= prev, 'bundled snapshot must be sorted by (deadline, title); saw ' + key + ' after ' + prev);
    prev = key;
  }
});

test('ticking persists to localStorage, shows picked, unticking and clear remove', async () => {
  const booted = boot(liveResponse(LIVE), { storage: {} });
  const { els, api, storage } = booted;
  await api.ready;

  assert.strictEqual(api.SHORTLIST_KEY, 'grant-shortlist-ids');
  assert.strictEqual(JSON.stringify(api.loadShortlistIds()), '[]');
  assert.strictEqual(els['export-csv'].disabled, true, 'export disabled until something is picked');

  api.setPicked('due-week', true);
  api.setPicked('due-today', true);
  const saved = JSON.parse(storage._dump()[api.SHORTLIST_KEY]);
  assert.deepStrictEqual(saved.slice().sort(), ['due-today', 'due-week']);
  // Picked list follows deadline order, not tick order.
  assert.strictEqual(api.pickedIds().join(','), 'due-today,due-week');
  assert.strictEqual(api.pickedGrants().length, 2);
  assert.match(els['picked-count'].textContent, /^2 picked grants$/);
  const pickedTexts = [];
  walk(els['picked-list'], (el) => pickedTexts.push(el.textContent || ''));
  assert.ok(pickedTexts.some((t) => t.includes('Due today')), 'picked list names the due-today grant');
  assert.strictEqual(els['export-csv'].disabled, false);
  assert.strictEqual(els['export-ics'].disabled, false);

  // The checkbox for due-today renders checked after re-render.
  const boxes = renderTree(els).filter((el) => el.tagName === 'input');
  assert.strictEqual(boxes.length, 5);
  assert.strictEqual(boxes.filter((b) => b.checked).length, 2);

  api.setPicked('due-week', false);
  assert.strictEqual(api.pickedIds().join(','), 'due-today');
  assert.deepStrictEqual(JSON.parse(storage._dump()[api.SHORTLIST_KEY]), ['due-today']);

  api.handleClearPicked();
  assert.strictEqual(api.pickedGrants().length, 0);
  assert.deepStrictEqual(JSON.parse(storage._dump()[api.SHORTLIST_KEY]), []);
  assert.strictEqual(els['export-csv'].disabled, true);
  assert.match(els['export-status'].textContent, /cleared/i);
});

test('shortlist rehydrates from storage; corrupt/absent/blocked storage fails safe', async () => {
  const seeded = boot(liveResponse(LIVE), { storage: { 'grant-shortlist-ids': JSON.stringify(['due-far', 'due-week', 'due-week', 'ghost-id']) } });
  await seeded.api.ready;
  assert.strictEqual(seeded.api.pickedIds().join(','), 'due-week,due-far', 'known ids load deduped in deadline order; unknown ids stay inert');
  assert.strictEqual(seeded.api.pickedGrants().length, 2);

  const corrupt = boot(liveResponse(LIVE), { storage: { 'grant-shortlist-ids': '{not json' } });
  await corrupt.api.ready;
  assert.strictEqual(corrupt.api.pickedGrants().length, 0);
  assert.strictEqual(JSON.stringify(corrupt.api.loadShortlistIds()), '[]');

  const absent = boot(liveResponse(LIVE));
  await absent.api.ready;
  assert.strictEqual(absent.api.saveShortlistIds(['x']), false);
  absent.api.setPicked('due-today', true);
  assert.strictEqual(absent.api.pickedGrants().length, 1, 'in-page ticks still work without storage');
  assert.strictEqual(absent.api.loadShortlistIds().length, 0);

  const blocked = boot(liveResponse(LIVE), { storage: null });
  await blocked.api.ready;
  assert.strictEqual(blocked.api.pickedGrants().length, 0);
  blocked.api.setPicked('due-today', true);
  assert.strictEqual(blocked.api.pickedGrants().length, 1, 'throwing storage must not break ticking');
});

test('CSV export quotes commas, quotes and carries deadline, days and link', async () => {
  const booted = boot(liveResponse(LIVE), { storage: {} });
  const { api } = booted;
  await api.ready;
  api.setPicked('due-today', true);
  api.setPicked('due-far', true);

  const csv = api.shortlistCsv(api.pickedGrants());
  const lines = csv.split('\r\n');
  assert.strictEqual(lines[0], 'title,funder,region,deadline,days_until_deadline,url,grant_id');
  assert.strictEqual(lines.length, 4, 'header + 2 rows + trailing CRLF');
  assert.strictEqual(lines[3], '');
  assert.ok(lines[1].startsWith('"Due today, with a comma","EU ""quoted"" Funder",EU,' + shift(0) + ',0,https://ec.europa.eu/today,due-today'),
    'first row must be quoted and carry days_until_deadline=0: ' + lines[1]);
  assert.ok(lines[2].includes(',' + shift(120) + ',120,https://example.org/far,due-far'),
    'second row carries its own deadline/days/link: ' + lines[2]);
  assert.strictEqual(api.csvEscape('plain'), 'plain');
  assert.strictEqual(api.csvEscape('a,b'), '"a,b"');
  assert.strictEqual(api.csvEscape('a"b'), '"a""b"');
  assert.strictEqual(api.csvEscape('a\nb'), '"a\nb"');
  assert.strictEqual(api.csvEscape(null), '');
});

test('ICS export is a valid all-day calendar: events, UID, DTSTART/DTEND, escaping, folding', async () => {
  const booted = boot(liveResponse(LIVE), { storage: {} });
  const { api } = booted;
  await api.ready;
  api.setPicked('due-today', true);
  api.setPicked('evil-1', true);

  const ics = api.shortlistIcs(api.pickedGrants(), '20261211T120000Z');
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'), 'must start with BEGIN:VCALENDAR + CRLF');
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'), 'must end with END:VCALENDAR + CRLF');
  assert.strictEqual((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
  assert.strictEqual((ics.match(/END:VEVENT/g) || []).length, 2);
  assert.ok(ics.includes('UID:due-today@dulabx-company.github.io'));
  assert.ok(ics.includes('UID:evil-1@dulabx-company.github.io'));
  assert.ok(ics.includes('DTSTAMP:20261211T120000Z'));
  assert.ok(ics.includes('DTSTART;VALUE=DATE:' + shift(0).replace(/-/g, '')));
  assert.ok(ics.includes('DTEND;VALUE=DATE:' + shift(1).replace(/-/g, '')), 'all-day DTEND is the next day');
  assert.ok(ics.includes('URL:https://ec.europa.eu/today'));
  assert.ok(!ics.includes('URL:javascript:'), 'an unsafe url must never become a calendar URL');
  // Every physical line fits the RFC 5545 75-octet fold limit.
  ics.split('\r\n').forEach((line) => {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75, 'ICS line over 75 octets: ' + line);
  });
  assert.strictEqual(api.icsEscape('a;b,c\\d\ne'), 'a\\;b\\,c\\\\d\\ne');
  assert.strictEqual(api.foldIcsLine('SUMMARY:' + 'x'.repeat(120))
    .split('\r\n').every((l) => l.length <= 75), true);
});

test('export with nothing picked refuses and downloads nothing; export downloads a named file', async () => {
  const booted = boot(liveResponse(LIVE), { storage: {} });
  const { els, api, downloads } = booted;
  await api.ready;

  assert.strictEqual(api.exportPicked('csv').ok, false);
  assert.match(els['export-status'].textContent, /at least one/i);
  assert.strictEqual(downloads.length, 0, 'no download may happen for an empty shortlist');

  api.setPicked('due-week', true);
  const res = api.exportPicked('csv');
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.count, 1);
  assert.strictEqual(downloads.length, 1);
  assert.strictEqual(downloads[0].name, 'grant-shortlist.csv');
  const text = await downloads[0].blob.text();
  assert.ok(text.startsWith('title,funder,region,deadline,'));
  assert.ok(text.includes('Due in a week'));
  assert.match(els['export-status'].textContent, /Exported 1 grant/);

  const res2 = api.exportPicked('ics');
  assert.strictEqual(res2.ok, true);
  assert.strictEqual(downloads.length, 2);
  assert.strictEqual(downloads[1].name, 'grant-shortlist.ics');
  const icsText = await downloads[1].blob.text();
  assert.ok(icsText.includes('BEGIN:VEVENT'));
  assert.ok(icsText.includes('UID:due-week@dulabx-company.github.io'));

  // The on-page buttons are wired to the same path.
  els['export-csv'].dispatchEvent({ type: 'click' });
  assert.strictEqual(downloads.length, 3);
});
