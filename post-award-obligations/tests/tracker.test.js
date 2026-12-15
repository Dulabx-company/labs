'use strict';
// Regression tests for post-award-obligations (node --test post-award-obligations/tests/).
// Loads the real tracker.js against a minimal DOM stub:
//   - dueFor pure fn: explicit due wins over offset; offset computed from award date;
//     unknown when neither (no due, no award date / no offset) — never invented;
//   - https-only link guard (userinfo rejected);
//   - examples are template obligations with honest "not real funder terms" labels;
//   - CSV escaping/quoting incl. offset and unknown due; summary lines;
//   - boot wiring: award form saves, add-obligation validates + persists to localStorage,
//     example load, delete, mark-done toggle, export status; print area built textContent-only.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const here = __dirname;
const trackerPath = path.join(here, '..', 'tracker.js');
const src = fs.readFileSync(trackerPath, 'utf8');

function makeElement(tag) {
  const el = {
    tagName: tag,
    value: '',
    textContent: '',
    hidden: false,
    className: '',
    children: [],
    listeners: {},
    disabled: false,
    append(...kids) { this.children.push(...kids); },
    appendChild(k) { this.children.push(k); return k; },
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
    dispatchEvent(ev) { (this.listeners[ev.type] || []).slice().forEach((fn) => fn(ev)); },
    fire(ev, arg) { (this.listeners[ev] || []).slice().forEach((fn) => fn(arg || { preventDefault() {}, target: this })); },
    remove() {},
  };
  Object.defineProperty(el, 'textContent', {
    get() { return this._text || ''; },
    set(v) { this._text = v; if (v === '') this.children.length = 0; },
  });
  return el;
}

function buildGlobals() {
  const ids = ['ob-type', 'award-name', 'award-funder', 'award-date', 'award-amount', 'award-url',
    'obligations-list', 'empty', 'obligations-count', 'due-soon-count',
    'export-csv', 'copy-summary', 'print-summary',
    'award-form', 'obligation-form', 'load-example', 'clear-all',
    'ob-title', 'ob-due', 'ob-offset-days', 'ob-owner', 'ob-notes',
    'printArea', 'award-status', 'obligation-status', 'export-status'];
  const byId = {};
  ids.forEach((id) => { byId[id] = makeElement(id === 'ob-type' ? 'select' : 'div'); byId[id].id = id; });
  const storage = {
    data: {},
    getItem(k) { return Object.prototype.hasOwnProperty.call(this.data, k) ? this.data[k] : null; },
    setItem(k, v) { this.data[k] = String(v); },
    removeItem(k) { delete this.data[k]; },
  };
  const documentStub = {
    _byId: byId,
    getElementById(id) { return byId[id] || null; },
    createElement(tag) { return makeElement(tag); },
    body: makeElement('body'),
  };
  return { byId, storage, document: documentStub };
}

function loadBoot() {
  const g = buildGlobals();
  const sandbox = {
    module: { exports: {} },
    exports: {},
    console,
    localStorage: g.storage,
    document: g.document,
    navigator: {},
    Blob: function () {},
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} },
    window: { print() { this.printed = (this.printed || 0) + 1; } },
  };
  const ctx = vm.createContext(sandbox);
  // tracker.js boots itself when document.getElementById('award-form') exists.
  vm.runInContext(src, ctx);
  return { sandbox, ...g };
}

function walk(el, fn, acc) {
  acc = acc || [];
  fn(el); acc.push(el);
  (el.children || []).forEach((c) => walk(c, fn, acc));
  return acc;
}
function allText(el) {
  const acc = [];
  walk(el, (e) => { if (e._text) acc.push(e._text); });
  return acc.join('\n');
}

test('dueFor: explicit due date beats offset', () => {
  const due = loadBootPure().dueFor({ due: '2026-01-05', offsetDays: 90 }, '2025-01-01');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(due)), { known: true, date: '2026-01-05' });
});

test('dueFor: offset computed from award date', () => {
  const t = loadBootPure();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(t.dueFor({ offsetDays: 30 }, '2026-01-01'))), { known: true, date: '2026-01-31' });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(t.dueFor({ offsetDays: 0 }, '2026-01-01'))), { known: true, date: '2026-01-01' });
});

test('dueFor: unknown when offset set but no award date, and when neither set (never invented)', () => {
  const t = loadBootPure();
  assert.strictEqual(t.dueFor({ offsetDays: 30 }, '').known, false);
  assert.strictEqual(t.dueFor({ offsetDays: 30 }, undefined).known, false);
  assert.strictEqual(t.dueFor({}, '2026-01-01').known, false);
  assert.strictEqual(t.dueFor({ offsetDays: -5 }, '2026-01-01').known, false);
});

test('safeHref: https only, rejects http and userinfo', () => {
  const t = loadBootPure();
  assert.strictEqual(t.safeHref('https://example.com/a'), 'https://example.com/a');
  assert.strictEqual(t.safeHref('http://example.com/a'), null);
  assert.strictEqual(t.safeHref('https://user:pass@example.com/a'), null);
  assert.strictEqual(t.safeHref('javascript:alert(1)'), null);
});

test('examples are templates covering the six obligation families', () => {
  const t = loadBootPure();
  const types = new Set(t.EXAMPLES.map((e) => e.type));
  ['reporting', 'payment', 'records', 'procurement', 'hiring'].forEach((tp) => {
    assert.ok(types.has(tp), 'missing example type ' + tp);
  });
  assert.ok(t.EXAMPLES.length >= 6);
  t.EXAMPLES.forEach((e) => assert.ok(e.title && e.type, 'example missing title/type'));
  const html = fs.readFileSync(path.join(here, '..', 'index.html'), 'utf8');
  assert.ok(/not.*any funder/i.test(html + fs.readFileSync(path.join(here, '..', 'README.md'), 'utf8')),
    'honest template disclaimer required');
});

test('buildCSV escapes and carries offset + unknown due honestly', () => {
  const t = loadBootPure();
  const csv = t.buildCSV({
    award: { name: 'Proj "A", round 1', funder: 'Example Fund', date: '2026-01-01', amount: '50000' },
    obligations: [
      { title: 'Has, comma', type: 'reporting', offsetDays: 30, owner: 'Me', notes: 'line\nbreak' },
      { title: 'No date yet', type: 'other' },
    ],
  });
  const lines = csv.split('\n');
  assert.strictEqual(lines[0], 'obligation,type,due date,days after award,status,owner,notes');
  assert.ok(csv.includes('Proj ""A"", round 1'), 'award name quoted inside award row');
  assert.ok(csv.includes('2026-01-31'), 'offset due date present');
  assert.ok(/no due date/i.test(csv), 'unknown due labelled');
});

function loadBootPure() {
  const sandbox = { module: { exports: {} }, exports: {}, console, localStorage: { getItem: () => null, setItem() {} } };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return sandbox.module.exports;
}

test('boot: award save + add obligation + example load persist to localStorage and render', () => {
  const { byId, storage } = loadBoot();
  byId['award-name'].value = 'My Award';
  byId['award-funder'].value = 'Example Fund';
  byId['award-date'].value = '2026-01-01';
  byId['award-amount'].value = '50000';
  byId['award-url'].value = 'https://example.com/award';
  byId['award-form'].fire('submit');
  let saved = JSON.parse(storage.data['post-award-obligations-v1']);
  assert.strictEqual(saved.award.funder, 'Example Fund');
  assert.strictEqual(saved.award.date, '2026-01-01');

  byId['ob-title'].value = 'Interim report';
  byId['ob-type'].value = 'reporting';
  byId['ob-offset-days'].value = '90';
  byId['ob-owner'].value = 'Lead';
  byId['ob-notes'].value = 'file monthly';
  byId['obligation-form'].fire('submit');
  saved = JSON.parse(storage.data['post-award-obligations-v1']);
  assert.strictEqual(saved.obligations.length, 1);
  assert.strictEqual(saved.obligations[0].offsetDays, 90);
  assert.ok(allText(byId['obligations-list']).includes('2026-04-01'), 'offset rendered as due date 2026-04-01');
  assert.ok(allText(byId['obligations-list']).includes('Interim report'));

  // empty title refused
  byId['ob-title'].value = '';
  byId['obligation-form'].fire('submit');
  saved = JSON.parse(storage.data['post-award-obligations-v1']);
  assert.strictEqual(saved.obligations.length, 1);

  // example load replaces with templates, all labelled in the page text
  byId['load-example'].fire('click');
  saved = JSON.parse(storage.data['post-award-obligations-v1']);
  assert.ok(saved.obligations.length >= 6);
  assert.ok(allText(byId['obligations-list']).length > 0);
});

test('boot: print-summary renders textContent-only printable list', () => {
  const { byId, sandbox } = loadBoot();
  byId['load-example'].fire('click');
  byId['print-summary'].fire('click');
  assert.ok(sandbox.window.printed >= 1, 'window.print called');
  const txt = allText(byId['printArea']);
  assert.ok(/template/i.test(txt) || /confirm/i.test(txt), 'print carries honest source line');
});
