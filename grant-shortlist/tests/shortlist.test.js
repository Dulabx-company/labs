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
//   - share links round-trip ticked ids in the URL hash, validate against
//     the live grants on load (unknown ids ignored), never leak into
//     exports, and Copy share link copies the URL;
//   - the "Closing in 30 days" section lists the rolling 30-day window
//     (today..today+30 inclusive) soonest first with days-left labels, and
//     ticking there feeds the same shortlist/export;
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
    style: {},
    selected: false,
    children: [],
    listeners: {},
    attrs: {},
    select() { this.selected = true; },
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
  window.location = {
    search: '',
    pathname: '/labs/grant-shortlist/',
    href: 'https://dulabx-company.github.io/labs/grant-shortlist/',
    hash: typeof opts.hash === 'string' ? opts.hash : '',
  };
  const replaceCalls = [];
  window.history = {
    state: null,
    replaceState(state, title, url) { replaceCalls.push({ state, title, url }); },
  };
  window.promptCalls = [];
  window.prompt = (msg, def) => { window.promptCalls.push({ msg, def }); return def; };
  const dataCtx = vm.createContext({ window, console });
  const grantsSrc = opts.emptyBundled
    ? 'window.SHORTLIST_GRANTS = [];'
    : fs.readFileSync(path.join(here, '..', 'grants.js'), 'utf8');
  vm.runInContext(grantsSrc, dataCtx, { filename: 'grants.js' });

  const els = {};
  ['rows', 'closing-rows', 'closing-count', 'closing-empty', 'closing', 'count', 'empty', 'hint', 'picked-count', 'picked-list',
   'export-csv', 'export-ics', 'copy-share', 'clear-picked', 'export-status']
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
    execCommand: () => !!opts.execCopyOk,
  };

  const sandbox = { window, document, console, Date, Blob, setTimeout };
  if (opts.clipboard === false) {
    sandbox.navigator = {};
  } else if (opts.clipboard === 'reject') {
    sandbox.navigator = { clipboard: { writeText: () => Promise.reject(new Error('denied')) } };
  } else if (opts.clipboard !== null) {
    const copied = [];
    sandbox.navigator = { clipboard: { writeText: (t) => { copied.push(String(t)); return Promise.resolve(); } } };
    sandbox._copied = copied;
  }
  sandbox.location = window.location;
  sandbox.history = window.history;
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

  return { window, els, api: window.GrantShortlist, storage: sandbox.localStorage, downloads, replaceCalls, copied: sandbox._copied || [], sandbox };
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

function closingTree(els) {
  const out = [];
  walk(els['closing-rows'], (el) => out.push(el));
  return out;
}

function rowTitleOf(tr) {
  let linkTitle = '';
  const tds = [];
  walk(tr, (el) => {
    if (el.tagName === 'a') linkTitle = el.textContent;
    if (el.tagName === 'td') tds.push(el.textContent || '');
  });
  return linkTitle || (tds[3] || '');
}

const LIVE = [
  { id: 'due-today', title: 'Due today, with a comma', funder: 'EU "quoted" Funder', region: 'EU', deadline: shift(0), url: 'https://ec.europa.eu/today' },
  { id: 'due-week', title: 'Due in a week', funder: 'GCC Funder', region: 'GCC', deadline: shift(7), url: 'https://example.org/week' },
  { id: 'due-far', title: 'Due far ahead', funder: 'Nordic Funder', region: 'Denmark', deadline: shift(120), url: 'https://example.org/far' },
  { id: 'due-edge-30', title: 'Due on day thirty', funder: 'Edge Funder', region: 'EU', deadline: shift(30), url: 'https://example.org/edge30' },
  { id: 'due-edge-31', title: 'Due on day thirty-one', funder: 'Edge Funder', region: 'EU', deadline: shift(31), url: 'https://example.org/edge31' },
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
    'due-today,evil-1,userinfo-1,due-week,due-edge-30,due-edge-31,due-far');
  assert.match(els.count.textContent, /^7 open grants/);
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

  // The checkbox for due-today renders checked after re-render (main
  // table and closing section alike — same tick state).
  const boxes = renderTree(els).filter((el) => el.tagName === 'input');
  assert.strictEqual(boxes.length, 7);
  assert.strictEqual(boxes.filter((b) => b.checked).length, 2);
  const closingBoxes = closingTree(els).filter((el) => el.tagName === 'input');
  assert.strictEqual(closingBoxes.length, 5);
  assert.strictEqual(closingBoxes.filter((b) => b.checked).length, 2);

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

test('share hash codec: encode/decode round-trips, cleans junk, caps, never throws', () => {
  const { api } = boot(null);
  assert.strictEqual(api.encodeShareHash([]), '');
  assert.strictEqual(api.encodeShareHash(['due-week', 'due-today']), '#shortlist=due-week,due-today');
  assert.strictEqual(api.encodeShareHash(['a', 'a', ' b ', '']), '#shortlist=a,b');
  assert.strictEqual(api.encodeShareHash(['has space', 'a/b', 'a,b', 'a&b']), '');
  assert.strictEqual(JSON.stringify(api.decodeShareHash('#shortlist=due-week,due-today')), '["due-week","due-today"]');
  assert.strictEqual(JSON.stringify(api.decodeShareHash('shortlist=due-week')), '["due-week"]');
  assert.strictEqual(JSON.stringify(api.decodeShareHash('#shortlist=due%2Dweek')), '["due-week"]');
  assert.strictEqual(JSON.stringify(api.decodeShareHash('#shortlist=due-week,due-week')), '["due-week"]');
  assert.strictEqual(JSON.stringify(api.decodeShareHash('#shortlist=')), '[]');
  assert.strictEqual(JSON.stringify(api.decodeShareHash('#shortlist')), 'null');
  assert.strictEqual(JSON.stringify(api.decodeShareHash('#other=1')), 'null');
  assert.strictEqual(JSON.stringify(api.decodeShareHash('')), 'null');
  assert.strictEqual(JSON.stringify(api.decodeShareHash(null)), 'null');
  assert.strictEqual(JSON.stringify(api.decodeShareHash('#shortlist=%E0%A4%A,due-week')), '["due-week"]');
  assert.strictEqual(api.decodeShareHash('#shortlist=' + Array.from({ length: 500 }, (_, i) => 'x' + i).join(',')).length, 200, 'capped at 200 ids');
  const many = Array.from({ length: 250 }, (_, i) => 'id-' + i);
  assert.strictEqual(api.encodeShareHash(many).split(',').length, 200);
  assert.strictEqual(JSON.stringify(api.cleanShareIds(['ok-1', '<script>', 'a b', 'ok_2', 'ok.3'])), '["ok-1","ok_2","ok.3"]');
});

test('a shared link applies its ticks on load against the live feed; unknown ids ignored', async () => {
  const booted = boot(liveResponse(LIVE), {
    storage: { 'grant-shortlist-ids': JSON.stringify(['due-far']) },
    hash: '#shortlist=due-week,due-today,ghost-id,ghost-id',
  });
  await booted.api.ready;
  const { els, api, storage } = booted;
  assert.strictEqual(api.pickedIds().join(','), 'due-today,due-week');
  assert.strictEqual(api.pickedGrants().length, 2);
  assert.match(els['picked-count'].textContent, /^2 picked grants$/);
  assert.strictEqual(els['copy-share'].disabled, false);
  assert.strictEqual(els['export-csv'].disabled, false);
  const saved = JSON.parse(storage._dump()[api.SHORTLIST_KEY]);
  assert.deepStrictEqual(saved.slice().sort(), ['due-today', 'due-week']);
  assert.ok(!saved.includes('ghost-id'));

  const boxes = renderTree(els).filter((el) => el.tagName === 'input');
  assert.strictEqual(boxes.filter((b) => b.checked).length, 2);
});

test('a shared link to only unknown ids (or an empty hash) starts empty, not from storage', async () => {
  const ghost = boot(liveResponse(LIVE), {
    storage: { 'grant-shortlist-ids': JSON.stringify(['due-far']) },
    hash: '#shortlist=ghost-1,ghost-2',
  });
  await ghost.api.ready;
  assert.strictEqual(ghost.api.pickedGrants().length, 0);
  assert.strictEqual(ghost.els['copy-share'].disabled, true);

  const empty = boot(liveResponse(LIVE), {
    storage: { 'grant-shortlist-ids': JSON.stringify(['due-far']) },
    hash: '#shortlist=',
  });
  await empty.api.ready;
  assert.strictEqual(empty.api.pickedGrants().length, 0);
});

test('no hash keeps the browser-local shortlist; a shared link still applies on feed failure', async () => {
  const plain = boot(liveResponse(LIVE), {
    storage: { 'grant-shortlist-ids': JSON.stringify(['due-far']) },
  });
  await plain.api.ready;
  assert.strictEqual(plain.api.pickedIds().join(','), 'due-far');

  const firstBundled = (boot('reject').window.SHORTLIST_GRANTS || []).find((g) => g.deadline >= new Date().toISOString().slice(0, 10));
  assert.ok(firstBundled, 'bundled snapshot needs one open grant for this test');
  const fallback = boot('reject', { hash: '#shortlist=' + firstBundled.id + ',ghost-id' });
  await fallback.api.ready;
  assert.strictEqual(fallback.api.pickedIds().join(','), firstBundled.id);
});

test('Copy share link copies the ticked https URL, syncs the hash, and refuses when empty', async () => {
  const booted = boot(liveResponse(LIVE), { storage: {} });
  const { els, api, copied, replaceCalls } = booted;
  await api.ready;

  const refused = await api.copyShareLink();
  assert.strictEqual(refused.ok, false);
  assert.strictEqual(copied.length, 0);
  assert.match(els['export-status'].textContent, /at least one/i);

  api.setPicked('due-week', true);
  api.setPicked('due-today', true);
  assert.strictEqual(els['copy-share'].disabled, false);
  const res = await api.copyShareLink();
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.url, 'https://dulabx-company.github.io/labs/grant-shortlist/#shortlist=due-today,due-week');
  assert.strictEqual(copied.length, 1);
  assert.strictEqual(copied[0], res.url);
  assert.match(els['export-status'].textContent, /Share link copied/);
  assert.ok(replaceCalls.some((c) => c.url === '/labs/grant-shortlist/#shortlist=due-today,due-week'),
    'the address bar now carries the share hash: ' + JSON.stringify(replaceCalls));
  assert.strictEqual(api.shareUrlFor(api.pickedIds()), res.url);
  // Opening that link in a fresh page reproduces the same ticks.
  const reopened = boot(liveResponse(LIVE), { storage: {}, hash: new URL(res.url).hash });
  await reopened.api.ready;
  assert.strictEqual(reopened.api.pickedIds().join(','), 'due-today,due-week');

  els['copy-share'].dispatchEvent({ type: 'click' });
  assert.strictEqual(copied.length, 2, 'the on-page button is wired to the same path');
});

test('Copy share link falls back to textarea execCommand, then prompt; clear drops the hash', async () => {
  const viaExec = boot(liveResponse(LIVE), { storage: {}, clipboard: false, execCopyOk: true });
  await viaExec.api.ready;
  viaExec.api.setPicked('due-week', true);
  const res1 = await viaExec.api.copyShareLink();
  assert.strictEqual(res1.ok, true);
  assert.ok(res1.url.endsWith('#shortlist=due-week'));
  assert.strictEqual(viaExec.window.promptCalls.length, 0);

  const viaPrompt = boot(liveResponse(LIVE), { storage: {}, clipboard: 'reject', execCopyOk: false });
  await viaPrompt.api.ready;
  viaPrompt.api.setPicked('due-week', true);
  const res2 = await viaPrompt.api.copyShareLink();
  assert.strictEqual(res2.ok, false);
  assert.strictEqual(viaPrompt.window.promptCalls.length, 1);
  assert.strictEqual(viaPrompt.window.promptCalls[0].def, res2.url);

  viaPrompt.api.handleClearPicked();
  assert.match(viaPrompt.els['export-status'].textContent, /cleared/i);
  assert.ok(viaPrompt.replaceCalls.some((c) => c.url === '/labs/grant-shortlist/'),
    'clearing removes the share hash from the address bar');
  assert.strictEqual(viaPrompt.els['copy-share'].disabled, true);
});

function shifted(from, days) {
  const d = new Date(from + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function mkGrant(id, deadline) {
  return { id, title: 'T ' + id, funder: 'F', region: 'EU', deadline, url: 'https://example.org/' + id };
}

test('closingWithin keeps the rolling 30-day window inclusive, soonest first, dated only', () => {
  const { api } = boot(null);
  const today = '2026-12-11';
  assert.strictEqual(api.CLOSING_WINDOW_DAYS, 30);
  const items = [
    mkGrant('past', shifted(today, -1)),
    mkGrant('today', today),
    mkGrant('week', shifted(today, 7)),
    mkGrant('edge30', shifted(today, 30)),
    mkGrant('edge31', shifted(today, 31)),
    mkGrant('rolling', 'rolling'),
    { id: 'no-title', funder: 'F', region: 'EU', deadline: shifted(today, 1), url: 'https://example.org/x' },
    mkGrant('same-day-b', shifted(today, 2)),
    mkGrant('same-day-a', shifted(today, 2)),
  ];
  items[7].title = 'B same day';
  items[8].title = 'A same day';
  const out = api.closingWithin(items, 30, today);
  assert.strictEqual(out.map((g) => g.id).join(','), 'today,same-day-a,same-day-b,week,edge30',
    'window is [today, today+30] inclusive, soonest first, title tie-break');
  assert.strictEqual(api.closingWithin(items, 7, today).map((g) => g.id).join(','), 'today,same-day-a,same-day-b,week');
  assert.strictEqual(api.closingWithin(items, 0, today).map((g) => g.id).join(','), 'today');
  assert.strictEqual(JSON.stringify(api.closingWithin(null, 30, today)), '[]');
  assert.strictEqual(JSON.stringify(api.closingWithin([], 30, today)), '[]');
  assert.strictEqual(api.daysUntilFrom(shifted(today, 30), today), 30);
  assert.strictEqual(api.daysUntilFrom(today, today), 0);
  assert.strictEqual(api.daysLeftLabel(0), 'closes today');
  assert.strictEqual(api.daysLeftLabel(1), 'in 1 day');
  assert.strictEqual(api.daysLeftLabel(30), 'in 30 days');
});

test('closingWithin is rolling: the same feed shifts with today (nothing hardcoded)', () => {
  const { api } = boot(null);
  const feed = [mkGrant('soon', '2026-12-20'), mkGrant('later', '2027-01-05')];
  assert.strictEqual(api.closingWithin(feed, 30, '2026-12-11').map((g) => g.id).join(','), 'soon,later',
    '2026-12-11 + 30 days reaches 2027-01-10, so the Jan grant is inside the window');
  assert.strictEqual(api.closingWithin(feed, 30, '2026-12-01').map((g) => g.id).join(','), 'soon',
    '2026-12-01 + 30 days reaches only 2026-12-31, so the Jan grant drops out');
});

test('Closing in 30 days section renders the window soonest-first with days-left labels', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els } = booted;
  assert.strictEqual(els.closing.hidden, false, 'section shows when grants are open');
  assert.match(els['closing-count'].textContent, /^5 grants closing in the next 30 days/);
  const titles = els['closing-rows'].children.map(rowTitleOf);
  assert.strictEqual(titles.join('|'),
    'Due today, with a comma|Evil grant|Credentialed grant|Due in a week|Due on day thirty',
    'section lists only the 30-day window, soonest first: ' + titles.join('|'));
  const cellTexts = closingTree(els).filter((el) => el.tagName === 'td').map((el) => el.textContent);
  assert.ok(cellTexts.includes('closes today'), 'today deadline is labelled closes today');
  assert.ok(cellTexts.includes('in 7 days'), 'a week out is labelled in 7 days');
  assert.ok(cellTexts.includes('in 30 days'), 'the day-30 edge is labelled in 30 days');
  assert.ok(!cellTexts.includes('in 31 days'), 'day 31 stays out of the section');
  assert.strictEqual(els['closing-empty'].hidden, true);
  // No unsafe link may appear in the section either.
  const links = closingTree(els).filter((el) => el.tagName === 'a');
  assert.ok(links.every((a) => String(a.href).startsWith('https://')));
  assert.ok(!links.some((a) => String(a.href).includes('evil.example')));
});

test('ticking in the Closing section feeds the same shortlist and exports; unticking there clears it', async () => {
  const booted = boot(liveResponse(LIVE), { storage: {} });
  const { els, api, storage, downloads } = booted;
  await api.ready;
  const closingBoxes = closingTree(els).filter((el) => el.tagName === 'input');
  assert.strictEqual(closingBoxes.length, 5);
  // Tick the first closing row (due-today) via its closing-section checkbox.
  closingBoxes[0].checked = true;
  closingBoxes[0].fire('change');
  assert.strictEqual(api.pickedIds().join(','), 'due-today');
  assert.deepStrictEqual(JSON.parse(storage._dump()[api.SHORTLIST_KEY]), ['due-today']);
  assert.match(els['picked-count'].textContent, /^1 picked grant$/);
  // The same tick is checked in the main table too.
  const mainBoxes = renderTree(els).filter((el) => el.tagName === 'input');
  assert.strictEqual(mainBoxes[0].checked, true);
  // CSV export includes the closing-section tick.
  const csv = api.shortlistCsv(api.pickedGrants());
  assert.ok(csv.includes('Due today, with a comma'));
  assert.ok(csv.includes('due-today'));
  const res = api.exportPicked('csv');
  assert.strictEqual(res.ok, true);
  assert.strictEqual(downloads.length, 1);
  // Tick a second grant, then untick it from the closing section.
  api.setPicked('due-week', true);
  const boxes2 = closingTree(els).filter((el) => el.tagName === 'input');
  const weekBox = boxes2.find((b, i) => i === 3);
  assert.strictEqual(weekBox.checked, true);
  weekBox.checked = false;
  weekBox.fire('change');
  assert.strictEqual(api.pickedIds().join(','), 'due-today');
  assert.deepStrictEqual(JSON.parse(storage._dump()[api.SHORTLIST_KEY]), ['due-today']);
});

test('Closing section hides with an empty feed and shows its empty note when nothing closes soon', async () => {
  const farOnly = boot(liveResponse([mkGrant('far', shift(90))]));
  await farOnly.api.ready;
  assert.strictEqual(farOnly.els.closing.hidden, false, 'section still shows (grants are open)');
  assert.match(farOnly.els['closing-count'].textContent, /^0 grants closing in the next 30 days/);
  assert.strictEqual(farOnly.els['closing-empty'].hidden, false);
  assert.strictEqual(farOnly.els['closing-rows'].children.length, 0);

  const none = boot(liveResponse([]), { emptyBundled: true });
  await none.api.ready;
  assert.strictEqual(none.api.getData().length, 0, 'empty live feed + empty bundle means no grants');
  assert.strictEqual(none.els.closing.hidden, true, 'no grants at all hides the section');
});
