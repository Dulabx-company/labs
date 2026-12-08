'use strict';
// Regression test: a stranger who picks a GCC region gets a well-formed ICS,
// and the region select defaults to "All regions". Run with:
//   node --test grant-calendar/tests/
// It loads the real data files and calendar.js against a minimal DOM stub.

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
    children: [],
    listeners: {},
    _parts: null,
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
  return el;
}

// Load the two data files into a shared `window`, then run calendar.js.
function boot(regionOverride) {
  const window = {};
  const dataFiles = ['grants.js', 'grants-gcc.js'];
  const dataCtx = vm.createContext({ window, console });
  dataFiles.forEach((f) => {
    vm.runInContext(fs.readFileSync(path.join(here, '..', f), 'utf8'), dataCtx, { filename: f });
  });

  const els = {};
  ['region', 'rows', 'count', 'empty', 'download'].forEach((id) => {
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

  const appCtx = vm.createContext({
    window,
    document,
    URL,
    Blob,
    console,
    Date,
  });
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'calendar.js'), 'utf8'), appCtx, {
    filename: 'calendar.js',
  });

  return { window, els, lastBlobRef: () => lastBlob, document };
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

test('region select defaults to "All regions" (first option, empty value)', () => {
  const { els } = boot();
  const first = els.region.children[0];
  assert.strictEqual(first.value, '');
  assert.match(first.textContent, /^All regions \(\d+\)$/);
});

test('a GCC region is offered in the select and the ICS for it is well-formed', () => {
  const booted = boot();
  const { els, window } = booted;

  // GCC must be an available region option.
  const gccOption = els.region.children.find((c) => c.value === 'GCC');
  assert.ok(gccOption, 'GCC should be an option in the region select');

  // Expected event count = grants whose region is "GCC".
  const all = (window.DEADLINE_GRANTS || []).concat(window.GCC_DEADLINE_GRANTS || []);
  const expected = all.filter((g) => g.region === 'GCC').length;
  assert.ok(expected > 0, 'there should be at least one GCC grant with an open deadline');

  const { blob, countText } = downloadForRegion(booted, 'GCC');
  assert.ok(blob, 'downloading the GCC region should build a Blob');
  assert.match(countText, /in GCC$/);

  const ics = blob._parts;
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'), 'ICS must open with BEGIN:VCALENDAR');
  assert.match(ics, /^VERSION:2\.0\r\n/m, 'ICS must declare VERSION:2.0');
  assert.match(ics, /PRODID:-\/\/Dulabx Labs/);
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
  assert.ok(lines.some((l) => /^URL:https?:\/\//.test(l)), 'event URL present');
});

test('an EU ICS downloads for the EU region too (parity with GCC)', () => {
  const booted = boot();
  const { window } = booted;
  const all = (window.DEADLINE_GRANTS || []).concat(window.GCC_DEADLINE_GRANTS || []);
  const expected = all.filter((g) => g.region === 'EU').length;
  assert.ok(expected > 0, 'there should be EU grants with open deadlines');

  const { blob } = downloadForRegion(booted, 'EU');
  const lines = unfold(blob._parts);
  const begin = lines.filter((l) => l === 'BEGIN:VEVENT').length;
  assert.strictEqual(begin, expected, `EU ICS should carry ${expected} VEVENTs`);
});
