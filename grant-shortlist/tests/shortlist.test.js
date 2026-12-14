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
//     exports, Copy share link copies the URL, ticks keep the address-bar
//     hash in sync live, and a hashchange while open re-applies a shared
//     link (plain anchors ignored);
//   - the "Closing in 30 days" section lists the rolling 30-day window
//     (today..today+30 inclusive) soonest first with days-left labels, and
//     ticking there feeds the same shortlist/export;
//   - the bundled snapshot stays current (sorted, deduped, in-window);
//   - a region select (counts derived from the dataset in use, rebuilt
//     when the live feed lands) and a sector text filter narrow BOTH
//     tables via the pure filterGrants predicate, while ticks persist:
//     exports and the share link include hidden ticked grants and the
//     status lines say how many ticks the filter hides.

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
      // A select mirrors a real one: appending an option makes it the
      // value when nothing is selected yet, and reading .value yields
      // the selected option's value.
      if (tag === 'select') {
        for (const k of kids) {
          if (k && k.tagName === 'option' && this._value === undefined) this._value = k.value;
        }
      }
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
      if (v === '') { this.children.length = 0; delete this._value; }
    },
  });
  if (tag === 'select') {
    Object.defineProperty(el, 'value', {
      get() { return this._value === undefined ? '' : this._value; },
      set(v) { this._value = v; },
    });
  }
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
  const windowListeners = {};
  window.addEventListener = (ev, fn) => { (windowListeners[ev] = windowListeners[ev] || []).push(fn); };
  window.fireEvent = (ev) => { (windowListeners[ev] || []).slice().forEach((fn) => fn({ type: ev })); };
  window.history = {
    state: null,
    replaceState(state, title, url) {
      replaceCalls.push({ state, title, url });
      // Mirror a real address bar: replaceState with a new hash updates
      // location.hash (without firing hashchange).
      const hashAt = String(url).indexOf('#');
      window.location.hash = hashAt === -1 ? '' : String(url).slice(hashAt);
    },
  };
  window.printCalls = 0;
  window.print = () => { window.printCalls++; };
  window.promptCalls = [];
  window.prompt = (msg, def) => { window.promptCalls.push({ msg, def }); return def; };
  const dataCtx = vm.createContext({ window, console });
  const grantsSrc = opts.emptyBundled
    ? 'window.SHORTLIST_GRANTS = [];'
    : fs.readFileSync(path.join(here, '..', 'grants.js'), 'utf8');
  vm.runInContext(grantsSrc, dataCtx, { filename: 'grants.js' });

  const els = {};
  ['rows', 'closing-rows', 'closing-count', 'closing-empty', 'closing', 'count', 'empty', 'hint', 'picked-count', 'picked-list',
   'export-csv', 'export-ics', 'copy-share', 'clear-picked', 'export-status',
   'filter-status', 'clear-filter', 'copy-summary', 'ticked-count', 'print-summary', 'printArea']
    .forEach((id) => {
      els[id] = makeElement(id.split('-').pop());
    });
  // The real page has a <select> and a sector <input> for the filter bar;
  // the stub creates the same shapes so the wiring code runs against them.
  els['filter-region'] = makeElement('select');
  els['filter-sector'] = makeElement('input');
  els['filter-sector'].type = 'search';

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
  { id: 'due-today', title: 'Due today, with a comma', funder: 'EU "quoted" Funder', region: 'EU', deadline: shift(0), url: 'https://ec.europa.eu/today', sectors: ['health', 'research'] },
  { id: 'due-week', title: 'Due in a week', funder: 'GCC Funder', region: 'GCC', deadline: shift(7), url: 'https://example.org/week', sectors: ['energy'] },
  { id: 'due-far', title: 'Due far ahead', funder: 'Nordic Funder', region: 'Denmark', deadline: shift(120), url: 'https://example.org/far', sectors: ['Climate', 'innovation'] },
  { id: 'due-edge-30', title: 'Due on day thirty', funder: 'Edge Funder', region: 'EU', deadline: shift(30), url: 'https://example.org/edge30', sectors: ['health'] },
  { id: 'due-edge-31', title: 'Due on day thirty-one', funder: 'Edge Funder', region: 'EU', deadline: shift(31), url: 'https://example.org/edge31', sectors: ['ai'] },
  { id: 'past-1', title: 'Closed yesterday', funder: 'Old Funder', region: 'EU', deadline: shift(-1), url: 'https://ec.europa.eu/old', sectors: ['health'] },
  { id: 'rolling-1', title: 'Rolling grant', funder: 'EU Funder', region: 'EU', deadline: 'rolling', url: 'https://ec.europa.eu/rolling' },
  { id: 'evil-1', title: 'Evil grant', funder: 'Evil Funder', region: 'EU', deadline: shift(3), url: 'javascript:alert(1)', sectors: ['security'] },
  { id: 'userinfo-1', title: 'Credentialed grant', funder: 'EU Funder', region: 'EU', deadline: shift(5), url: 'https://user:pass@evil.example/x', sectors: [' AI ', 'ai', 7, ''] },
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

test('foldIcsLine keeps multibyte lines within 75 octets and never splits a character', () => {
  const { api } = boot(liveResponse(LIVE), { storage: {} });
  // 2-octet é, 3-octet em dash / CJK, 4-octet emoji: the old folding counted
  // every non-ASCII char as 2 octets, so 3-octet chars overflowed the line
  // and a surrogate pair could be split across the fold.
  const title = 'Réunir — cohésion territoriale € 🚀 中文标题与能源转型伙伴关系计划';
  const folded = api.foldIcsLine('SUMMARY:' + title.repeat(6));
  folded.split('\r\n').forEach((l) => {
    assert.ok(Buffer.byteLength(l, 'utf8') <= 75, 'folded line over 75 octets: ' + l);
  });
  // Unfolding reconstructs the logical line byte for byte...
  assert.strictEqual(folded.replace(/\r\n /g, ''), 'SUMMARY:' + title.repeat(6));
  // ...and every physical line is valid UTF-8 (no split surrogate halves).
  folded.split('\r\n').forEach((l) => {
    assert.strictEqual(Buffer.from(l, 'utf8').toString('utf8'), l);
  });
  // The full ICS export stays within the limit for a multibyte title too.
  const ics = api.shortlistIcs([{
    id: 'mb-1', title, funder: 'Funder', region: 'EU',
    deadline: '2099-01-01', url: 'https://example.org/mb',
  }], '20261211T120000Z');
  ics.split('\r\n').forEach((l) => {
    assert.ok(Buffer.byteLength(l, 'utf8') <= 75, 'ICS line over 75 octets: ' + l);
  });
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

test('ticks keep the address-bar share hash in sync live, no Copy click needed', async () => {
  const booted = boot(liveResponse(LIVE), { storage: {} });
  const { els, api, replaceCalls } = booted;
  await api.ready;
  replaceCalls.length = 0;

  api.setPicked('due-week', true);
  assert.ok(replaceCalls.some((c) => c.url === '/labs/grant-shortlist/#shortlist=due-week'),
    'ticking writes the share hash immediately: ' + JSON.stringify(replaceCalls));
  assert.strictEqual(booted.window.location.hash, '#shortlist=due-week');

  api.setPicked('due-today', true);
  assert.strictEqual(booted.window.location.hash, '#shortlist=due-today,due-week',
    'the live hash carries every tick, in dataset order');
  assert.strictEqual(api.shareUrlFor(api.pickedIds()),
    'https://dulabx-company.github.io/labs/grant-shortlist/#shortlist=due-today,due-week',
    'copying the address bar URL shares the same ticks Copy share link sends');

  api.setPicked('due-week', false);
  assert.strictEqual(booted.window.location.hash, '#shortlist=due-today');

  api.setPicked('due-today', false);
  assert.strictEqual(booted.window.location.hash, '', 'unticking the last grant drops the param');
  assert.strictEqual(api.pickedGrants().length, 0);
  assert.strictEqual(els['copy-share'].disabled, true);

  // The live-synced URL opens the same shortlist in a fresh page.
  api.setPicked('due-far', true);
  const reopened = boot(liveResponse(LIVE), { storage: {}, hash: booted.window.location.hash });
  await reopened.api.ready;
  assert.strictEqual(reopened.api.pickedIds().join(','), 'due-far');
});

test('a hashchange while the page is open re-applies a pasted share link; anchors ignored', async () => {
  const booted = boot(liveResponse(LIVE), { storage: { 'grant-shortlist-ids': JSON.stringify(['due-far']) } });
  const { api, window, storage } = booted;
  await api.ready;
  assert.strictEqual(api.pickedIds().join(','), 'due-far', 'starts from the browser-local shortlist');

  // A plain in-page anchor must not clear or change the ticks.
  assert.strictEqual(api.applySharedHashChange('#picked'), null);
  window.location.hash = '#picked';
  window.fireEvent('hashchange');
  assert.strictEqual(api.pickedIds().join(','), 'due-far', 'an anchor hashchange leaves ticks alone');

  // A pasted share link applies its known ids (unknowns dropped), persists.
  window.location.hash = '#shortlist=due-week,ghost-id,due-today';
  window.fireEvent('hashchange');
  assert.strictEqual(api.pickedIds().join(','), 'due-today,due-week');
  assert.deepStrictEqual(JSON.parse(storage._dump()[api.SHORTLIST_KEY]).slice().sort(), ['due-today', 'due-week']);

  // The programmatic entry point agrees with the event listener.
  assert.strictEqual(JSON.stringify(api.applySharedHashChange('#shortlist=due-far')), '["due-far"]');
  assert.strictEqual(api.pickedIds().join(','), 'due-far');

  // Present-but-empty clears to empty (same law as on load), never to storage.
  assert.strictEqual(JSON.stringify(api.applySharedHashChange('#shortlist=')), '[]');
  assert.strictEqual(api.pickedGrants().length, 0);

  // No param at all is a no-op, not a clear.
  api.setPicked('due-week', true);
  assert.strictEqual(api.applySharedHashChange(''), null);
  assert.strictEqual(api.pickedIds().join(','), 'due-week');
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

test('closingWithin lists rows by days-to-deadline ascending; equal days tie-break by title (locale-pinned)', () => {
  const { api } = boot(null);
  const today = '2026-12-11';
  // Input is deliberately NOT in days order, so the assertion proves the sort.
  const items = [
    mkGrant('nine', shifted(today, 9)),    // in 9 days
    mkGrant('charlie', shifted(today, 4)), // in 4 days (tie)
    mkGrant('alpha', shifted(today, 4)),   // in 4 days (tie, alpha < charlie)
    mkGrant('now', today),                 // closes today (most urgent)
    mkGrant('week', shifted(today, 7)),    // in 7 days
  ];
  const out = api.closingWithin(items, 30, today);
  assert.strictEqual(out.map((g) => g.id).join(','), 'now,alpha,charlie,week,nine',
    'most urgent first; the day-4 tie breaks by title (alpha before charlie)');
  assert.strictEqual(out.map((g) => api.daysUntilFrom(g.deadline, today)).join(','), '0,4,4,7,9',
    'rows are listed in ascending days-to-deadline order');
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

test('filter predicate: region exact, sector case-insensitive substring, both must match', () => {
  const { api } = boot(null);
  const items = [
    { id: 'a', region: 'EU', sectors: ['health', 'research'] },
    { id: 'b', region: 'GCC', sectors: ['Energy'] },
    { id: 'c', region: 'EU', sectors: ['AI', 'Climate'] },
    { id: 'd', region: 'EU' },
    { id: 'e', region: 'eu', sectors: ['health'] },
  ];
  const ids = (list) => list.map((g) => g.id).join(',');
  assert.strictEqual(ids(api.filterGrants(items, {})), 'a,b,c,d,e', 'empty filter matches everything');
  assert.strictEqual(ids(api.filterGrants(items, null)), 'a,b,c,d,e');
  assert.strictEqual(ids(api.filterGrants(items, { region: 'EU' })), 'a,c,d', 'region matches exactly (case-sensitive: "eu" is a different region)');
  assert.strictEqual(ids(api.filterGrants(items, { region: ' EU ' })), 'a,c,d', 'region value is trimmed');
  assert.strictEqual(ids(api.filterGrants(items, { sector: 'HEALTH' })), 'a,e', 'sector match is case-insensitive');
  assert.strictEqual(ids(api.filterGrants(items, { sector: 'eal' })), 'a,e', 'sector match is a substring');
  assert.strictEqual(ids(api.filterGrants(items, { sector: 'climate' })), 'c');
  assert.strictEqual(ids(api.filterGrants(items, { region: 'EU', sector: 'health' })), 'a', 'region and sector combine (AND)');
  assert.strictEqual(ids(api.filterGrants(items, { region: 'Nowhere' })), '');
  assert.strictEqual(api.grantMatchesFilter(items[0], { sector: 'research' }), true);
  assert.strictEqual(api.grantMatchesFilter(items[0], { sector: 'zzz' }), false);
  assert.strictEqual(api.grantMatchesFilter(null, {}), false);
  assert.strictEqual(api.isFilterActive({}), false);
  assert.strictEqual(api.isFilterActive({ region: '', sector: '  ' }), false);
  assert.strictEqual(api.isFilterActive({ region: 'EU' }), true);
  assert.strictEqual(api.isFilterActive({ sector: 'ai' }), true);
  assert.strictEqual(api.isFilterActive(null), false);
  assert.strictEqual(JSON.stringify(api.normalizeFilter({ region: ' EU ', sector: ' Health ' })), '{"region":"EU","sector":"health"}');
  assert.strictEqual(JSON.stringify(api.normalizeFilter(null)), '{"region":"","sector":""}');
  assert.strictEqual(JSON.stringify(api.filterGrants(null, {})), '[]');
});

test('filterGrants + cleanSectors handle the feed sectors array shape safely', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { api } = booted;
  const grant = (id) => api.getData().find((g) => g.id === id);
  // digestItems keeps cleaned sectors: trimmed, deduped, strings only.
  assert.strictEqual(JSON.stringify(grant('due-today').sectors), '["health","research"]');
  assert.strictEqual(JSON.stringify(grant('userinfo-1').sectors), '["AI","ai"]', 'messy sector entries are cleaned, not trusted');
  assert.strictEqual(JSON.stringify(grant('rolling-1')), undefined, 'past/rolling grants never reach DATA');
  assert.strictEqual(JSON.stringify(api.cleanSectors(null)), '[]');
  assert.strictEqual(JSON.stringify(api.cleanSectors('health')), '["health"]');
  assert.strictEqual(JSON.stringify(api.cleanSectors([7, null, ' x ', 'x', ''])), '["x"]');
  assert.strictEqual(api.filterGrants(api.getData(), { sector: 'HEALTH' }).map((g) => g.id).join(','), 'due-today,due-edge-30');
  assert.strictEqual(api.filterGrants(api.getData(), { sector: 'climate' }).map((g) => g.id).join(','), 'due-far',
    'a grant sector stored as "Climate" matches a lowercase query');
  assert.strictEqual(api.filterGrants(api.getData(), { sector: 'ai' }).map((g) => g.id).join(','),
    'userinfo-1,due-edge-31', 'sector substring matches cleaned "AI" too');
});

test('regionCounts derives regions and counts from the dataset, biggest first', () => {
  const { api } = boot(null);
  const counts = api.regionCounts([
    { region: 'EU' }, { region: 'EU' }, { region: 'GCC' }, { region: 'Denmark' }, { region: 'EU' },
    { region: 'GCC' }, { region: '' }, { region: null }, {}, null,
  ]);
  assert.strictEqual(counts.map((c) => c.region + ':' + c.count).join(','), 'EU:3,GCC:2,Denmark:1',
    'count desc, then name asc; blank/missing regions skipped');
  assert.strictEqual(JSON.stringify(api.regionCounts(null)), '[]');
  assert.strictEqual(api.FILTER_ALL, '');
});

test('hiddenPickedCount and pickedStatusText count ticked grants hidden by the filter', () => {
  const { api } = boot(null);
  const items = [
    { id: 'a', region: 'EU', sectors: ['health'] },
    { id: 'b', region: 'GCC', sectors: ['energy'] },
    { id: 'c', region: 'EU', sectors: ['ai'] },
  ];
  const pickedMap = { a: true, b: true, 'ghost-id': true };
  assert.strictEqual(api.hiddenPickedCount(pickedMap, items, {}), 0);
  assert.strictEqual(api.hiddenPickedCount(pickedMap, items, { region: 'EU' }), 1, 'the GCC tick is hidden; the ghost id is inert, not hidden');
  assert.strictEqual(api.hiddenPickedCount(pickedMap, items, { sector: 'health' }), 1);
  assert.strictEqual(api.hiddenPickedCount(pickedMap, items, { region: 'EU', sector: 'ai' }), 2);
  assert.strictEqual(api.hiddenPickedCount({}, items, { region: 'EU' }), 0);
  assert.strictEqual(api.pickedStatusText(2, 0, {}), '2 picked grants', 'no filter: plain wording, unchanged');
  assert.strictEqual(api.pickedStatusText(1, 0, {}), '1 picked grant');
  assert.match(api.pickedStatusText(2, 1, { region: 'EU' }), /^2 picked grants \(1 hidden by the filter/);
  assert.match(api.pickedStatusText(1, 0, { sector: 'ai' }), /all visible under the current filter/);
  assert.strictEqual(api.pickedStatusText(2, 0, {}), '2 picked grants');
});

test('region select lists All regions plus live counts, rebuilt when the feed lands', async () => {
  // Bundled snapshot first (before the live promise settles): the menu is
  // built from the bundled dataset, never hardcoded.
  const sync = boot(null);
  const syncOpts = sync.els['filter-region'].children.map((o) => ({ value: o.value, text: o.textContent }));
  assert.strictEqual(syncOpts[0].value, '', 'first option is All regions');
  assert.match(syncOpts[0].text, /^All regions \(\d+\)$/);
  const bundledCounts = sync.api.regionCounts(sync.api.getData());
  assert.strictEqual(syncOpts.length, bundledCounts.length + 1);
  assert.strictEqual(syncOpts[1].value, bundledCounts[0].region);
  assert.strictEqual(syncOpts[1].text, bundledCounts[0].region + ' (' + bundledCounts[0].count + ')');

  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const opts = booted.els['filter-region'].children.map((o) => o.value + '|' + o.textContent);
  assert.deepStrictEqual(opts, [
    '|All regions (7)',
    'EU|EU (5)',
    'Denmark|Denmark (1)',
    'GCC|GCC (1)',
  ], 'live feed regions with counts, biggest first, All regions on top: ' + opts.join(' ; '));
  assert.strictEqual(booted.els['filter-region'].value, '', 'All regions stays selected after the rebuild');
});

test('filter narrows both tables; ticks, exports and share link keep hidden grants', async () => {
  const booted = boot(liveResponse(LIVE), { storage: {} });
  const { els, api, storage, downloads } = booted;
  await api.ready;
  const mainTitles = () => els.rows.children.map(rowTitleOf);
  const closingTitles = () => els['closing-rows'].children.map(rowTitleOf);

  api.setPicked('due-today', true); // EU / health, closing today
  api.setPicked('due-week', true);  // GCC / energy
  api.setPicked('due-far', true);   // Denmark / Climate (not in closing window)

  // Region filter applied to BOTH tables.
  api.setFilter({ region: 'EU' });
  assert.strictEqual(mainTitles().join('|'), 'Due today, with a comma|Evil grant|Credentialed grant|Due on day thirty|Due on day thirty-one');
  assert.strictEqual(closingTitles().join('|'), 'Due today, with a comma|Evil grant|Credentialed grant|Due on day thirty',
    'Closing-in-30-days narrows under the same filter');
  assert.match(els['picked-count'].textContent, /^3 picked grants \(2 hidden by the filter/, els['picked-count'].textContent);
  assert.match(els['filter-status'].textContent, /2 picked grants are hidden by this filter/);
  assert.match(els['filter-status'].textContent, /exports include them all/);
  assert.strictEqual(els['clear-filter'].hidden, false);
  assert.match(els.count.textContent, /^Showing 5 of 7 open grants/);
  // Status line says how many ticked grants are hidden (contract wording).
  assert.ok(els['picked-count'].textContent.includes('2 hidden by the filter') ||
            els['filter-status'].textContent.includes('2 picked grants are hidden'),
    'status line names the hidden ticked grants');
  // Ticks persist in storage and in the model while filtered out.
  assert.deepStrictEqual(JSON.parse(storage._dump()[api.SHORTLIST_KEY]).slice().sort(), ['due-far', 'due-today', 'due-week']);
  assert.strictEqual(api.pickedIds().join(','), 'due-today,due-week,due-far');
  // Exports include ALL ticked grants regardless of filter.
  const csv = api.shortlistCsv(api.pickedGrants());
  assert.ok(csv.includes('Due in a week') && csv.includes('Due far ahead'), 'CSV export includes hidden ticked grants');
  assert.strictEqual(csv.split('\r\n').filter(Boolean).length, 4, 'header + 3 picked rows');
  const ics = api.shortlistIcs(api.pickedGrants());
  assert.ok(ics.includes('UID:due-week@') && ics.includes('UID:due-far@'), 'ICS export includes hidden ticked grants');
  assert.strictEqual(api.shareUrlFor(api.pickedIds()),
    'https://dulabx-company.github.io/labs/grant-shortlist/#shortlist=due-today,due-week,due-far',
    'share link includes hidden ticked grants');
  const res = api.exportPicked('csv');
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.count, 3, 'downloaded CSV carries all 3 ticks, not just the visible one');
  assert.strictEqual(downloads.length, 1);
  const dlText = await downloads[0].blob.text();
  assert.ok(dlText.includes('Due far ahead'));

  // Sector filter is case-insensitive; combine with region.
  api.setFilter({ sector: 'HEALTH' });
  assert.strictEqual(mainTitles().join('|'), 'Due today, with a comma|Due on day thirty');
  assert.strictEqual(closingTitles().join('|'), 'Due today, with a comma|Due on day thirty');
  api.setFilter({ sector: 'climate' });
  assert.strictEqual(mainTitles().join('|'), 'Due far ahead', 'stored "Climate" sector matches lowercase query');
  assert.strictEqual(closingTitles().join('|'), '', 'far-ahead grant is outside the closing window anyway');
  assert.strictEqual(els['closing-empty'].hidden, false);
  assert.match(els['closing-empty'].textContent, /matches the current filter/);
  api.setFilter({ region: 'EU', sector: 'health' });
  assert.strictEqual(mainTitles().join('|'), 'Due today, with a comma|Due on day thirty');

  // A filter matching nothing still keeps ticks and says so.
  api.setFilter({ sector: 'no-such-sector-zzz' });
  assert.strictEqual(mainTitles().length, 0);
  assert.strictEqual(els.empty.hidden, false);
  assert.match(els.empty.textContent, /Clear the filter/);
  assert.match(els['filter-status'].textContent, /3 picked grants are hidden/);
  assert.strictEqual(api.pickedGrants().length, 3);

  // Clearing restores both tables and the plain status wording.
  api.clearFilter();
  assert.strictEqual(mainTitles().length, 7);
  assert.strictEqual(closingTitles().length, 5);
  assert.strictEqual(els['picked-count'].textContent, '3 picked grants');
  assert.strictEqual(els['filter-status'].textContent, '');
  assert.strictEqual(els['clear-filter'].hidden, true);
  assert.strictEqual(JSON.stringify(api.getFilter()), '{"region":"","sector":""}');
});

test('filter controls behave like the page: select change and sector input events', async () => {
  const booted = boot(liveResponse(LIVE), { storage: {} });
  const { els, api } = booted;
  await api.ready;
  const mainTitles = () => els.rows.children.map(rowTitleOf);

  // Region select: change event narrows both tables.
  els['filter-region'].value = 'GCC';
  els['filter-region'].fire('change');
  assert.strictEqual(mainTitles().join('|'), 'Due in a week');
  assert.strictEqual(els['closing-rows'].children.map(rowTitleOf).join('|'), 'Due in a week');
  assert.strictEqual(JSON.stringify(api.getFilter()), '{"region":"GCC","sector":""}');

  // Sector input: typing narrows live (input event), case-insensitively.
  els['filter-region'].value = '';
  els['filter-region'].fire('change');
  els['filter-sector'].value = 'AI';
  els['filter-sector'].fire('input');
  assert.strictEqual(mainTitles().join('|'), 'Credentialed grant|Due on day thirty-one',
    'typing "AI" matches the stored ai sectors case-insensitively');

  // Clear button (same path as clearFilter) restores everything.
  els['clear-filter'].fire('click');
  assert.strictEqual(mainTitles().length, 7);
  assert.strictEqual(els['filter-region'].value, '');
  assert.strictEqual(els['filter-sector'].value, '');

  // Ticking while filtered, then clearing, keeps the tick visible checked.
  api.setFilter({ region: 'Denmark' });
  api.setPicked('due-far', true);
  assert.strictEqual(els.rows.children.length, 1);
  const box = renderTree(els).filter((el) => el.tagName === 'input')[0];
  assert.strictEqual(box.checked, true);
  api.clearFilter();
  const boxes = renderTree(els).filter((el) => el.tagName === 'input');
  assert.strictEqual(boxes.filter((b) => b.checked).length, 1);
  assert.strictEqual(api.pickedIds().join(','), 'due-far');
});

test('summaryLine produces pipe-separated fields with safe URL', () => {
  const { api } = boot(null);
  const g = { id: 'x', title: 'Title, with comma', funder: 'Funder "quoted"', region: 'EU', deadline: '2026-12-15', url: 'https://ec.europa.eu/grant' };
  assert.strictEqual(api.summaryLine(g), 'Title, with comma | Funder "quoted" | EU | 2026-12-15 | https://ec.europa.eu/grant');
  // javascript: URL is dropped (safeHref returns null)
  const gBad = { ...g, url: 'javascript:alert(1)' };
  assert.strictEqual(api.summaryLine(gBad), 'Title, with comma | Funder "quoted" | EU | 2026-12-15 | ');
  // userinfo URL is dropped
  const gCreds = { ...g, url: 'https://user:pass@evil.example/x' };
  assert.strictEqual(api.summaryLine(gCreds), 'Title, with comma | Funder "quoted" | EU | 2026-12-15 | ');
  // missing/empty fields produce empty strings in place
  assert.strictEqual(api.summaryLine({}), ' |  |  |  | ');
});

test('shortlistSummary joins multiple rows with newline', () => {
  const { api } = boot(null);
  const rows = [
    { id: 'a', title: 'A', funder: 'F1', region: 'EU', deadline: '2026-12-10', url: 'https://a' },
    { id: 'b', title: 'B', funder: 'F2', region: 'GCC', deadline: '2026-12-20', url: 'https://b' },
  ];
  const sum = api.shortlistSummary(rows);
  assert.strictEqual(sum.split('\n').length, 2);
  assert.ok(sum.includes('A | F1 | EU | 2026-12-10 | https://a'));
  assert.ok(sum.includes('B | F2 | GCC | 2026-12-20 | https://b'));
  assert.strictEqual(api.shortlistSummary([]), '');
  assert.strictEqual(api.shortlistSummary(null), '');
});

test('tickedCountText returns "N ticked" for all N', () => {
  const { api } = boot(null);
  assert.strictEqual(api.tickedCountText(0), '0 ticked');
  assert.strictEqual(api.tickedCountText(1), '1 ticked');
  assert.strictEqual(api.tickedCountText(12), '12 ticked');
});

test('copyShortlistSummary copies ALL ticked grants (filter-proof) with clipboard API', async () => {
  const booted = boot(liveResponse(LIVE), { storage: {} });
  const { els, api, copied } = booted;
  await api.ready;
  // Tick two grants, one hidden by a region filter
  api.setPicked('due-today', true); // EU
  api.setPicked('due-week', true);  // GCC
  api.setFilter({ region: 'EU' });  // hides due-week
  assert.strictEqual(els['ticked-count'].textContent, '2 ticked');
  const res = await api.copyShortlistSummary();
  assert.strictEqual(res.ok, true);
  assert.strictEqual(copied.length, 1);
  const text = copied[0];
  // Both ticks present in summary (filter-proof)
  assert.ok(text.includes('Due today, with a comma | EU'));
  assert.ok(text.includes('Due in a week | GCC'));
  assert.match(els['export-status'].textContent, /Copied 2 grants to your clipboard/);
});

test('copyShortlistSummary refuses when empty', async () => {
  const booted = boot(liveResponse(LIVE), { storage: {} });
  const { els, api, copied } = booted;
  await api.ready;
  const res = await api.copyShortlistSummary();
  assert.strictEqual(res.ok, false);
  assert.strictEqual(copied.length, 0);
  assert.match(els['export-status'].textContent, /at least one grant to copy a summary/);
});

test('copyShortlistSummary fallback: execCommand path', async () => {
  const booted = boot(liveResponse(LIVE), { storage: {}, clipboard: false, execCopyOk: true });
  const { api, window: win } = booted;
  await api.ready;
  api.setPicked('due-today', true);
  const res = await api.copyShortlistSummary();
  assert.strictEqual(res.ok, true);
  assert.strictEqual(win.promptCalls.length, 0);
});

test('copyShortlistSummary fallback: prompt path', async () => {
  const booted = boot(liveResponse(LIVE), { storage: {}, clipboard: 'reject', execCopyOk: false });
  const { api, window: win } = booted;
  await api.ready;
  api.setPicked('due-today', true);
  const res = await api.copyShortlistSummary();
  assert.strictEqual(res.ok, false);
  assert.strictEqual(win.promptCalls.length, 1);
  assert.ok(win.promptCalls[0].def.includes('Due today, with a comma'));
});

test('copySummary button wiring triggers copy', async () => {
  const booted = boot(liveResponse(LIVE), { storage: {} });
  const { els, api, copied } = booted;
  await api.ready;
  api.setPicked('due-today', true);
  els['copy-summary'].dispatchEvent({ type: 'click' });
  assert.strictEqual(copied.length, 1);
});

test('printShortlist refuses with nothing ticked and never opens the print view', async () => {
  const booted = boot(liveResponse(LIVE), { storage: {} });
  const { els, api, window: win } = booted;
  await api.ready;
  assert.strictEqual(els['print-summary'].disabled, true, 'print button disabled while empty');
  const res = api.printShortlist();
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.rows, 0);
  assert.strictEqual(win.printCalls, 0);
  assert.match(els['export-status'].textContent, /at least one grant first — nothing to print/);
  const printText = [];
  walk(els.printArea, (el) => { if (el.textContent) printText.push(el.textContent); });
  assert.ok(printText.join(' ').includes('Nothing to print'), 'empty print area stays honest');
});

test('printSummaryText names total and ticked grants, safe links only', async () => {
  const booted = boot(liveResponse(LIVE), { storage: {} });
  const { api } = booted;
  await api.ready;
  const rows = [
    { id: 'a', title: 'Alpha grant', funder: 'EU Funder', region: 'EU', deadline: '2026-12-15', url: 'https://a.example/x' },
    { id: 'b', title: 'Beta grant', funder: 'GCC Funder', region: 'GCC', deadline: '2026-12-20', url: 'javascript:alert(1)' },
    { id: 'c', title: 'Gamma grant', funder: 'EU Funder', region: 'EU', deadline: '2026-12-21', url: 'https://user:pass@evil.example/x' },
  ];
  const text = api.printSummaryText(rows);
  assert.ok(text.startsWith('Grant shortlist'));
  assert.ok(text.includes('3 grants ticked'));
  assert.ok(text.includes('1. Alpha grant — EU Funder · EU · deadline 2026-12-15'));
  assert.ok(text.includes('   https://a.example/x'), 'https link kept');
  assert.ok(text.includes('2. Beta grant'));
  assert.ok(!text.includes('javascript:'), 'javascript: url dropped');
  assert.ok(!text.includes('evil.example'), 'userinfo url dropped');
  assert.ok(!text.includes('user:pass'), 'embedded credentials dropped');
  const one = api.printSummaryText([rows[0]]);
  assert.ok(one.includes('1 grant ticked'), 'singular honest');
  assert.strictEqual(api.printSummaryText([]).split('\n')[1], '0 grants ticked');
  assert.strictEqual(api.printSummaryText(null).split('\n')[1], '0 grants ticked');
});

test('print area renders ALL ticked grants (filter-proof) with links and source', async () => {
  const booted = boot(liveResponse(LIVE), { storage: {} });
  const { els, api, window: win } = booted;
  await api.ready;
  api.setPicked('due-today', true); // EU
  api.setPicked('due-week', true);  // GCC
  api.setFilter({ region: 'EU' });  // hides due-week from the tables
  assert.strictEqual(els['print-summary'].disabled, false, 'print enabled with ticks');
  const printNodes = [];
  walk(els.printArea, (el) => printNodes.push(el));
  const allText = printNodes.map((el) => el.textContent || '').join(' | ');
  assert.ok(allText.includes('Grant shortlist'));
  assert.ok(allText.includes('2 grants ticked'), 'filter-proof count');
  assert.ok(allText.includes('Due today, with a comma'), 'EU tick in print area');
  assert.ok(allText.includes('Due in a week'), 'hidden GCC tick still in print area (filter-proof)');
  assert.ok(allText.includes('EU "quoted" Funder'));
  assert.ok(allText.includes('Source: GrantScout'));
  assert.ok(allText.includes('Confirm every date with the funder'));
  const links = printNodes.filter((el) => el.tagName === 'a');
  assert.ok(links.length >= 1, 'https links render in print area');
  assert.ok(links.every((a) => String(a.href).startsWith('https://')), 'only https links');
  assert.ok(!links.some((a) => String(a.href).includes('evil.example')), 'no userinfo links');
  // Print action opens the print view exactly once.
  const res = api.printShortlist();
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.rows, 2);
  assert.strictEqual(win.printCalls, 1);
  assert.match(els['export-status'].textContent, /print view for your one-page summary/);
});

test('print button wiring triggers printShortlist', async () => {
  const booted = boot(liveResponse(LIVE), { storage: {} });
  const { els, api, window: win } = booted;
  await api.ready;
  api.setPicked('due-today', true);
  els['print-summary'].dispatchEvent({ type: 'click' });
  assert.strictEqual(win.printCalls, 1);
});

test('index.html carries the @media print stylesheet and print controls', () => {
  const html = fs.readFileSync(path.join(here, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('@media print'), 'print stylesheet present');
  assert.ok(html.includes('id="printArea"'), 'print area section present');
  assert.ok(html.includes('id="print-summary"'), 'print button present');
  assert.ok(html.includes('body>*{display:none}'), 'print hides the page chrome');
  assert.ok(html.includes('#list,#closing,#picked{display:none}'), 'print hides the working sections');
});
