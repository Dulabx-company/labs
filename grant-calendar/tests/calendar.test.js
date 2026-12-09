'use strict';
// Regression tests for the grant-calendar (node --test grant-calendar/tests/).
// It loads the real bundled data files and calendar.js against a minimal DOM
// stub, with a stubbed fetch so the live-feed path is exercised offline:
//   - the live GrantScout feed replaces the bundled copy when it loads
//     (past-dated and dateless entries dropped, "rolling" kept in the list
//     but excluded from the ICS);
//   - if the fetch fails, the bundled arrays stay on screen;
//   - only absolute https grant urls become links (javascript:/data:/
//     protocol-relative/scheme-less/quote-bearing urls render as text);
//   - ICS title/funder text is escaped (commas, semicolons, newlines).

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
    className: '',
    href: '',
    rel: '',
    children: [],
    listeners: {},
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
    fire(ev) {
      (this.listeners[ev] || []).slice().forEach((fn) => fn({ target: this }));
    },
    click() {
      this.fire('click');
    },
    remove() {},
    setAttribute() {},
    style: {},
  };
  // Assigning textContent='' clears children, like a real DOM element.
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

// Boot calendar.js. fetchImpl: null = no fetch (bundled-only run),
// 'reject' = fetch fails, otherwise a (url) => Promise<response> stub.
function boot(fetchImpl) {
  const window = {};
  const dataFiles = ['grants.js', 'grants-gcc.js'];
  const dataCtx = vm.createContext({ window, console });
  dataFiles.forEach((f) => {
    vm.runInContext(fs.readFileSync(path.join(here, '..', f), 'utf8'), dataCtx, { filename: f });
  });

  const els = {};
  ['region', 'rows', 'count', 'empty', 'download', 'hint'].forEach((id) => {
    els[id] = makeElement(id === 'region' ? 'select' : 'div');
  });

  let lastBlob = null;
  const URL = {
    createObjectURL: (blob) => {
      lastBlob = blob;
      return 'blob:mock';
    },
    revokeObjectURL: () => {},
  };
  const Blob = class {
    constructor(parts, opts) {
      this._parts = parts.join('');
      this.type = (opts && opts.type) || '';
    }
  };

  const document = {
    getElementById: (id) => els[id],
    createElement: (tag) => makeElement(tag),
    body: makeElement('body'),
  };

  const sandbox = {
    window,
    document,
    URL,
    Blob,
    console,
    Date,
  };
  if (typeof fetchImpl === 'function') sandbox.fetch = fetchImpl;
  else if (fetchImpl === 'reject') sandbox.fetch = () => Promise.reject(new Error('offline'));
  const appCtx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'calendar.js'), 'utf8'), appCtx, {
    filename: 'calendar.js',
  });

  return { window, els, lastBlobRef: () => lastBlob, api: window.GrantCalendar };
}

function liveResponse(items) {
  return () => Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(items),
  });
}

function downloadForRegion(booted, region) {
  const { els, lastBlobRef } = booted;
  els.region.value = region;
  els.region.fire('change');
  els.download.fire('click');
  const blob = lastBlobRef();
  return { blob, countText: els.count.textContent };
}

function unfold(ics) {
  // RFC 5545: a line starting with a single space continues the previous line.
  return ics.split('\r\n').reduce((lines, line) => {
    if (line.charAt(0) === ' ') {
      lines[lines.length - 1] += line.slice(1);
    } else {
      lines.push(line);
    }
    return lines;
  }, []);
}

function renderTree(els) {
  const out = [];
  walk(els.rows, (el) => out.push(el));
  return out;
}

const LIVE = [
  { id: 'live-eu-1', title: 'Live EU, grant; one', funder: 'European Commission', region: 'EU', deadline: '2099-01-15', url: 'https://ec.europa.eu/live-1' },
  { id: 'live-gcc-1', title: 'Live GCC grant', funder: 'Gulf Funder', region: 'GCC', deadline: '2099-02-01', url: 'https://example.org/gcc' },
  { id: 'live-rolling-1', title: 'Rolling Saudi grant', funder: 'Saudi Funder', region: 'Saudi Arabia', deadline: 'rolling', url: 'https://example.org/rolling' },
  { id: 'live-past-1', title: 'Closed grant', funder: 'Old Funder', region: 'EU', deadline: '2000-01-01', url: 'https://example.org/old' },
  { id: 'live-evil-1', title: 'Evil grant', funder: 'Evil, Funder; Inc', region: 'EU', deadline: '2099-03-01', url: 'javascript:alert(1)' },
];

test('region select defaults to "All regions" (first option, empty value)', () => {
  const { els } = boot(null);
  const first = els.region.children[0];
  assert.strictEqual(first.value, '');
  assert.match(first.textContent, /^All regions \(\d+\)$/);
});

test('live feed replaces the bundled copy; past dropped, rolling kept, ICS dated-only', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api } = booted;

  // Live data is on screen, not the bundled arrays.
  // (Compared as a joined string: the array comes from the vm realm, so
  // deepStrictEqual would reject it on prototype identity alone.)
  assert.strictEqual(
    api.getData().map((g) => g.id).sort().join(','),
    'live-eu-1,live-evil-1,live-gcc-1,live-rolling-1');
  assert.match(els.region.children[0].textContent, /^All regions \(4\)$/);
  assert.ok(els.region.children.some((c) => c.value === 'Saudi Arabia'),
    'a rolling-only region (Saudi Arabia) must appear in the select');

  // Count text reflects the live rows.
  els.region.value = '';
  els.region.fire('change');
  assert.match(els.count.textContent, /^4 open deadlines across all regions$/);

  // GCC ICS carries exactly the one dated GCC grant; the rolling Saudi grant
  // has no date and must not become an event.
  const { blob, countText } = downloadForRegion(booted, 'GCC');
  assert.match(countText, /in GCC$/);
  const lines = unfold(blob._parts);
  assert.strictEqual(lines.filter((l) => l === 'BEGIN:VEVENT').length, 1);
  assert.ok(lines.some((l) => l === 'DTSTART;VALUE=DATE:20990201'));

  // EU ICS: two dated grants (evil included); the javascript: url never
  // becomes an ICS URL line, and title/funder punctuation is escaped.
  const eu = downloadForRegion(booted, 'EU');
  const euLines = unfold(eu.blob._parts);
  assert.strictEqual(euLines.filter((l) => l === 'BEGIN:VEVENT').length, 2);
  assert.ok(euLines.some((l) => l.startsWith('URL:https://ec.europa.eu/live-1')));
  assert.ok(!euLines.some((l) => l.startsWith('URL:javascript:')),
    'a javascript: url must not become an ICS URL line');
  assert.ok(euLines.some((l) => l.includes('Live EU\\, grant\\; one')),
    'commas/semicolons in titles must be ICS-escaped');
  assert.ok(euLines.some((l) => l.includes('Evil\\, Funder\\; Inc')),
    'commas/semicolons in funders must be ICS-escaped');
});

test('a javascript: grant url renders as plain text, never a link', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const nodes = renderTree(booted.els);
  const links = nodes.filter((el) => el.tagName === 'a');
  assert.ok(links.length >= 2, 'valid https grants still render as links');
  assert.ok(links.every((a) => String(a.href).startsWith('https://')),
    'no rendered link may leave https');
  assert.ok(!links.some((a) => a.textContent === 'Evil grant'),
    'the javascript: grant title must be plain text, not a link');
  const rowTexts = nodes.filter((el) => el.tagName === 'td').map((el) => el.textContent);
  assert.ok(rowTexts.includes('Evil grant'),
    'the javascript: grant title still shows as text');
});

test('safeHref allows only absolute https urls', () => {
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
  assert.strictEqual(api.safeHref('https://trusted.example@evil.example/x'), null);
  assert.strictEqual(api.safeHref('https://user:pass@evil.example/x'), null);
  assert.strictEqual(api.safeHref('https://'), null);
  assert.strictEqual(api.safeHref('https:///path'), null);
  assert.strictEqual(api.safeHref('   '), null);
  assert.strictEqual(api.safeHref(''), null);
  assert.strictEqual(api.safeHref(null), null);
});

test('ICS escaping neutralises newlines and backslashes in grant text', () => {
  const { api } = boot(null);
  assert.strictEqual(api.icsEscape('a,b;c\\d\ne\r\nf'), 'a\\,b\\;c\\\\d\\ne\\nf');
  const ics = api.toICS([{
    id: 'x-1',
    title: 'Line one\nSUMMARY:injected',
    funder: 'Funder',
    region: 'EU',
    deadline: '2099-01-01',
    url: 'https://example.org/x',
  }]);
  const lines = unfold(ics);
  assert.ok(!lines.some((l) => l === 'SUMMARY:injected'),
    'a newline in a title must not forge an ICS line');
  assert.ok(lines.some((l) => l.startsWith('SUMMARY:Line one')),
    'the escaped title still appears as a SUMMARY');
});

test('fetch failure keeps the bundled GCC/EU copy on screen', async () => {
  const booted = boot('reject');
  await booted.api.ready;
  const { els, window } = booted;
  const bundled = (window.DEADLINE_GRANTS || []).concat(window.GCC_DEADLINE_GRANTS || []);
  assert.ok(bundled.length > 0, 'bundled grants file should not be empty');
  // The bundled copy is a snapshot the live feed replaces; on screen it is
  // the normalized bundled data (deduped, past deadlines dropped).
  assert.match(els.count.textContent, new RegExp('^' + booted.api.getData().length + ' open deadlines'));
  assert.ok(els.hint.textContent.includes('bundled'),
    'the fallback should be signposted to the reader');
});

test('a GCC region is offered in the select and the ICS for it is well-formed', () => {
  const booted = boot(null);
  const { els, window } = booted;

  // GCC must be an available region option.
  const gccOption = els.region.children.find((c) => c.value === 'GCC');
  assert.ok(gccOption, 'GCC should be an option in the region select');

  // Expected event count = dated grants on screen (the normalized bundled
  // data: deduped by id, past deadlines dropped) whose region is "GCC".
  const all = booted.api.getData();
  const expected = all.filter((g) => g.region === 'GCC' && /^\d{4}-\d{2}-\d{2}$/.test(g.deadline)).length;
  assert.ok(expected > 0, 'there should be at least one GCC grant with an open deadline');

  const { blob, countText } = downloadForRegion(booted, 'GCC');
  assert.ok(blob, 'downloading the GCC region should build a Blob');
  assert.match(countText, /in GCC$/);

  const ics = blob._parts;
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'), 'ICS must open with BEGIN:VCALENDAR');
  assert.match(ics, /^VERSION:2\.0\r\n/m, 'ICS must declare VERSION:2.0');
  assert.ok(ics.includes('PRODID:-//Dulabx Labs/'));
  assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'), 'ICS must close with END:VCALENDAR');

  const lines = unfold(ics);
  const begin = lines.filter((l) => l === 'BEGIN:VEVENT').length;
  const end = lines.filter((l) => l === 'END:VEVENT').length;
  assert.strictEqual(begin, expected, `GCC ICS should carry ${expected} VEVENTs`);
  assert.strictEqual(end, begin, 'every VEVENT must be closed');

  // Every physical line (after folding) must stay within the RFC 5545
  // 75-octet limit; logical lines may be longer and are folded onto
  // continuation lines that start with a space.
  ics.split('\r\n').forEach((l) => {
    assert.ok(l.length <= 75, 'ICS physical line exceeds 75 octets: ' + l);
  });

  // Events must be all-day (DTSTART;VALUE=DATE) and carry the funder link,
  // checked against the unfolded logical lines.
  assert.ok(lines.some((l) => /^DTSTART;VALUE=DATE:\d{8}$/.test(l)), 'all-day DTSTART present');
  assert.ok(lines.some((l) => /^URL:https:\/\//.test(l)), 'event URL present');
});

test('an EU ICS downloads for the EU region too (parity with GCC)', () => {
  const booted = boot(null);
  const all = booted.api.getData();
  const expected = all.filter((g) => g.region === 'EU' && /^\d{4}-\d{2}-\d{2}$/.test(g.deadline)).length;
  assert.ok(expected > 0, 'there should be EU grants with open deadlines');

  const { blob } = downloadForRegion(booted, 'EU');
  const lines = unfold(blob._parts);
  const begin = lines.filter((l) => l === 'BEGIN:VEVENT').length;
  assert.strictEqual(begin, expected, `EU ICS should carry ${expected} VEVENTs`);
});
