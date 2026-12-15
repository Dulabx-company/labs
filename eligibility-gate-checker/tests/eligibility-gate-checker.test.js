'use strict';
// Regression tests for the EU/GCC eligibility-gate checker
// (node --test eligibility-gate-checker/tests/). Loads the real bundled
// gates.js and checker.js against a minimal DOM stub:
//   - every bundled gate has a safe https official url (no userinfo, no
//     javascript:), a known category, and a source; the Khalifa, KFAS,
//     SME Bank and Vinnova gates quoted on the live research page are
//     bundled, and all four categories (eligibility, consortium, budget,
//     deadline) are represented;
//   - normalizeGates drops malformed/failing-closed entries (bad url,
//     duplicate id, missing fields) and ignores unknown verdicts;
//   - scoring: a failed gate blocks outright; all gates pass with a
//     failed check reads nearly; everything passing reads ready; an
//     unchecked gate reads not-yet; status text names pass/fail/not yet;
//   - rendering: cards are textContent-only, sources link only to safe
//     https urls, each gate exposes pass/fail radios, and answering
//     updates the card status, the summary and the print area;
//   - sharing: every answer writes the answers into the URL hash live
//     (and submit rewrites it too), opening a hash link reproduces the
//     answers, and a legacy query-string link still works as fallback.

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
    target: '',
    type: '',
    name: '',
    checked: false,
    disabled: false,
    children: [],
    listeners: {},
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k]; },
    append(...kids) { this.children.push(...kids); },
    appendChild(k) { this.children.push(k); return k; },
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
    dispatchEvent(ev) { (this.listeners[ev.type] || []).slice().forEach((fn) => fn(ev)); },
    fire(ev) { (this.listeners[ev] || []).slice().forEach((fn) => fn({ target: this })); },
  };
  Object.defineProperty(el, 'textContent', {
    get() { return this._text || ''; },
    set(v) { this._text = v; if (v === '') this.children.length = 0; },
  });
  return el;
}

function walk(el, fn) {
  fn(el);
  (el.children || []).forEach((c) => walk(c, fn));
}

function boot(options) {
  const opts = options || {};
  const window = { print() {} };
  const dataCtx = vm.createContext({ window, console });
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'gates.js'), 'utf8'), dataCtx, { filename: 'gates.js' });

  const els = {};
  ['status', 'share', 'gate-form', 'list', 'summary', 'printArea', 'print-summary'].forEach((id) => {
    els[id] = makeElement(id === 'gate-form' || id === 'print-summary' ? 'button' : 'div');
  });

  const document = {
    getElementById: (id) => els[id],
    createElement: (tag) => makeElement(tag),
    createTextNode: (t) => { const n = makeElement('#text'); n.textContent = String(t); return n; },
  };

  const history = {
    calls: [],
    replaceState(state, title, url) { this.calls.push(url); return null; },
  };
  const location = {
    search: opts.search || '',
    hash: opts.hash || '',
    pathname: '/labs/eligibility-gate-checker/',
    href: 'https://dulabx-company.github.io/labs/eligibility-gate-checker/',
  };

  const sandbox = { window, document, console, Date, history, location };
  const appCtx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'checker.js'), 'utf8'), appCtx, { filename: 'checker.js' });

  return { window, els, api: window.EligGateChecker, history };
}

function nodes(els) {
  const out = [];
  walk(els.list, (el) => out.push(el));
  return out;
}

function cardFor(els, gateId) {
  let found = null;
  walk(els.list, (el) => {
    if (!found && el.attrs && el.attrs['data-gate'] === gateId) found = el;
  });
  return found;
}

function radioFor(els, gateId, value) {
  const card = cardFor(els, gateId);
  if (!card) return null;
  let found = null;
  walk(card, (el) => {
    if (el.type === 'radio' && el.value === value && el.name === 'gate-' + gateId) found = el;
  });
  return found;
}

function statusTextFor(els, gateId) {
  const card = cardFor(els, gateId);
  if (!card) return '';
  let found = '';
  walk(card, (el) => {
    if (el.className === 'score' && el.attrs['data-gate-status'] === gateId) found = el.textContent;
  });
  return found;
}

function answer(els, gateId, value) {
  const box = radioFor(els, gateId, value);
  assert.ok(box, 'radio ' + gateId + '=' + value + ' should exist');
  box.checked = true;
  box.fire('change');
}

function answerAll(api, els, verdict) {
  api.getData().forEach((g) => answer(els, g.id, verdict));
}

const CATS = ['eligibility', 'consortium', 'budget', 'deadline'];

test('every bundled gate has a safe https url, a known category and a source; research-page gates are bundled', () => {
  const { api } = boot();
  const data = api.getData();
  assert.ok(data.length >= 10, 'bundled gates should not be empty');
  const seen = new Set();
  data.forEach((g) => {
    assert.strictEqual(api.safeHref(g.url), g.url, 'official url must pass safeHref: ' + g.id);
    assert.ok(seen.add(g.id), 'gate ids must be unique: ' + g.id);
    assert.ok(typeof g.text === 'string' && g.text.trim().length > 0, 'gate text non-empty: ' + g.id);
    assert.ok(g.source.trim().length > 0, 'source non-empty: ' + g.id);
    assert.ok(CATS.includes(g.category), 'known category for ' + g.id + ': ' + g.category);
    assert.ok(!/http:\/\//.test(g.url), 'no plain-https-breaking url: ' + g.id);
  });
  CATS.forEach((c) => assert.ok(data.some((g) => g.category === c), 'category represented: ' + c));
  const byId = {};
  data.forEach((g) => { byId[g.id] = g; });
  // Khalifa Fund gates quoted on the research page.
  assert.ok(byId['khalifa-national-ownership'], 'Khalifa 100% UAE-national gate bundled');
  assert.strictEqual(byId['khalifa-national-ownership'].gate, true);
  assert.match(byId['khalifa-national-ownership'].text, /100% owned by UAE nationals/);
  assert.ok(byId['khalifa-abu-dhabi-established'], 'Khalifa Abu Dhabi establishment gate bundled');
  assert.ok(byId['khalifa-owner-age-no-cases'], 'Khalifa owner age/no-cases gate bundled');
  // KFAS gates.
  assert.ok(byId['kfas-young-age-under-33'], 'KFAS under-33 gate bundled');
  assert.ok(byId['kfas-international-via-kuwait'], 'KFAS international-via-Kuwaiti gate bundled');
  assert.ok(byId['kfas-private-registered-kuwait'], 'KFAS private registration gate bundled');
  assert.ok(byId['kfas-private-cofund-capacity'], 'KFAS co-fund-capacity gate bundled');
  assert.ok(byId['kfas-private-eligible-costs'], 'KFAS eligible-costs gate bundled');
  // Saudi SME Bank co-financing.
  assert.ok(byId['sme-bank-partner-bank-portfolio'], 'SME Bank portfolio gate bundled');
  assert.ok(byId['sme-bank-published-limits'], 'SME Bank published limits check bundled');
  // Vinnova EU gates.
  assert.ok(byId['vinnova-consortium-form'], 'Vinnova consortium gate bundled');
  assert.strictEqual(byId['vinnova-consortium-form'].category, 'consortium');
  assert.match(byId['vinnova-consortium-form'].text, /at least two participants/);
  assert.ok(byId['vinnova-funding-rate-cap'], 'Vinnova rate-cap gate bundled');
  assert.strictEqual(byId['vinnova-funding-rate-cap'].category, 'budget');
  assert.match(byId['vinnova-funding-rate-cap'].text, /maximum of 50 percent/);
  assert.ok(byId['vinnova-duration-12-24-months'], 'Vinnova duration gate bundled');
  assert.strictEqual(byId['vinnova-duration-12-24-months'].category, 'deadline');

  // The index page carries the required disclaimer and print CSS hook.
  const html = fs.readFileSync(path.join(here, '..', 'index.html'), 'utf8');
  assert.match(html, /not legal advice, check the official call/i);
  assert.match(html, /@media print/);
  assert.match(html, /#printArea/);
});

test('safeHref allows only absolute https urls without embedded credentials', () => {
  const { api } = boot();
  assert.strictEqual(api.safeHref('https://example.org/a?b=1'), 'https://example.org/a?b=1');
  assert.strictEqual(api.safeHref('  https://example.org/x  '), 'https://example.org/x');
  assert.strictEqual(api.safeHref('http://example.org/x'), null);
  assert.strictEqual(api.safeHref('javascript:alert(1)'), null);
  assert.strictEqual(api.safeHref('data:text/html;base64,x'), null);
  assert.strictEqual(api.safeHref('//evil.example/x'), null);
  assert.strictEqual(api.safeHref('https://user:pass@evil.example/x'), null);
  assert.strictEqual(api.safeHref('https://'), null);
  assert.strictEqual(api.safeHref(''), null);
  assert.strictEqual(api.safeHref(null), null);
});

test('normalizeGates drops malformed entries, duplicates and bad urls, failing closed', () => {
  const { api } = boot();
  const ok = { id: 'ok', category: 'eligibility', gate: true, text: 'must', source: 'S', url: 'https://example.org/ok' };
  const items = api.normalizeGates([
    null,
    'not-an-object',
    { id: 'no-text', category: 'eligibility', source: 'S', url: 'https://example.org/x' },
    { id: 'no-source', category: 'eligibility', text: 'x', url: 'https://example.org/x' },
    { id: 'no-category', text: 'x', source: 'S', url: 'https://example.org/x' },
    { id: 'http-url', category: 'eligibility', text: 'x', source: 'S', url: 'http://example.org/x' },
    { id: 'js-url', category: 'eligibility', text: 'x', source: 'S', url: 'javascript:alert(1)' },
    { id: 'userinfo', category: 'eligibility', text: 'x', source: 'S', url: 'https://u:***@evil.example/x' },
    ok,
    { ...ok, text: 'duplicate id must be dropped' },
  ]);
  assert.strictEqual(items.length, 1);
  assert.strictEqual(items[0].id, 'ok');
  assert.strictEqual(items[0].gate, true);
  assert.strictEqual(api.normalizeGates(null), null);
  assert.strictEqual(api.normalizeGates({}), null);
  assert.strictEqual(api.normalizeGates({ gates: [ok] }).length, 1);
});

test('scoring: a failed gate blocks, all-pass is ready, failed check alone is nearly, unchecked is not-yet', () => {
  const { api } = boot();
  const gates = [
    { id: 'g1', category: 'eligibility', gate: true, text: 'gate one', source: 'S', url: 'https://example.org/1' },
    { id: 'g2', category: 'budget', gate: true, text: 'gate two', source: 'S', url: 'https://example.org/2' },
    { id: 'c1', category: 'budget', gate: false, text: 'a check', source: 'S', url: 'https://example.org/3' },
  ];
  const norm = api.normalizeGates(gates);

  // Nothing answered: gates pending, never blocked, never ready.
  let s = api.summarizeGates(norm, {});
  assert.strictEqual(s.verdict, 'notyet');
  assert.strictEqual(s.gatesPending, 2);
  assert.strictEqual(api.gateStatus(norm[0], undefined), 'notyet');
  assert.match(api.gateStatusText(norm[0], undefined), /not yet checked/);
  assert.match(api.summaryText(s), /Not through the gate yet/);

  // A failed gate blocks outright, even with everything else passing.
  s = api.summarizeGates(norm, { g1: 'fail', g2: 'pass', c1: 'pass' });
  assert.strictEqual(s.verdict, 'blocked');
  assert.strictEqual(s.failedGateTexts.length, 1);
  assert.match(api.summaryText(s), /Blocked/);
  assert.match(api.gateStatusText(norm[0], 'fail'), /^Gate: fail/);

  // All gates pass, the one non-gate check fails: nearly.
  s = api.summarizeGates(norm, { g1: 'pass', g2: 'pass', c1: 'fail' });
  assert.strictEqual(s.verdict, 'nearly');
  assert.match(api.summaryText(s), /Gates pass, checks remain/);

  // Everything passes: ready.
  s = api.summarizeGates(norm, { g1: 'pass', g2: 'pass', c1: 'pass' });
  assert.strictEqual(s.verdict, 'ready');
  assert.match(api.summaryText(s), /Clear on these gates/);
  assert.match(api.gateStatusText(norm[2], 'pass'), /^Check: pass/);

  // Unknown verdicts are treated as unanswered, never as a pass.
  s = api.summarizeGates(norm, { g1: 'maybe', g2: 'pass', c1: 'pass' });
  assert.strictEqual(s.verdict, 'notyet');
});

test('rendering: sources link only to safe https urls, radios update status, summary and print area', () => {
  const { els, api } = boot();
  api.render();

  const all = nodes(els);
  const links = all.filter((el) => el.tagName === 'a' && el.target === '_blank');
  assert.ok(links.length >= 10, 'each gate card should link to its official source');
  assert.ok(links.every((a) => String(a.href).startsWith('https://')), 'no rendered link may leave https');
  assert.ok(links.every((a) => !String(a.href).includes('@')), 'no rendered link may carry credentials');
  assert.ok(all.some((el) => el.textContent && /not legal advice, check the official call/.test(el.textContent)),
    'cards carry the disclaimer next to the source');

  // Every gate starts not-yet; the summary says so.
  assert.match(statusTextFor(els, 'khalifa-national-ownership'), /not yet checked/);
  assert.match(els.summary.textContent, /Not through the gate yet/);

  // Fail one gate: card status, summary and print area all reflect it.
  answer(els, 'khalifa-national-ownership', 'fail');
  assert.match(statusTextFor(els, 'khalifa-national-ownership'), /^Gate: fail/);
  assert.match(els.summary.textContent, /Blocked/);

  // Pass everything (incl. flipping that gate): ready summary, print on.
  answerAll(api, els, 'pass');
  assert.match(els.summary.textContent, /Clear on these gates/);
  assert.match(statusTextFor(els, 'vinnova-consortium-form'), /^Gate: pass/);
  assert.strictEqual(els['print-summary'].disabled, false);
  const areaText = [];
  walk(els.printArea, (el) => { if (el.textContent) areaText.push(el.textContent); });
  const joined = areaText.join(' ');
  assert.match(joined, /Eligibility-gate readiness summary/);
  assert.match(joined, /not legal or application advice/);
  assert.match(joined, /50 percent of the project/);
});

test('shareable hash links: every answer writes the hash live and load reproduces it', () => {
  const { els, api, history } = boot();
  api.render();

  // Nothing answered: submit keeps the page path, no hash, no query.
  els['gate-form'].fire('submit');
  assert.strictEqual(history.calls.length, 1);
  assert.strictEqual(history.calls[0], '/labs/eligibility-gate-checker/');

  // Answer two gates through the real radios: each answer must rewrite
  // the URL hash immediately (no submit needed), never a query string.
  answer(els, 'khalifa-national-ownership', 'pass');
  let last = history.calls[history.calls.length - 1];
  assert.match(last, /^\/labs\/eligibility-gate-checker\/#a=/,
    'first answer should write the hash live: ' + last);
  assert.ok(!last.includes('?'), 'share link must not use a query string: ' + last);
  answer(els, 'vinnova-consortium-form', 'fail');
  last = history.calls[history.calls.length - 1];
  assert.match(last, /^\/labs\/eligibility-gate-checker\/#a=/);
  assert.match(last, /khalifa-national-ownership%3Ap/);
  assert.match(last, /vinnova-consortium-form%3Af/);
  assert.match(els.share.textContent, /address bar/);

  // Submit still rewrites the same hash (idempotent).
  els['gate-form'].fire('submit');
  assert.strictEqual(history.calls[history.calls.length - 1], last);

  // The hash round-trips back to the same answers (JSON compare: the
  // parse result lives in the test's vm realm).
  const back = api.parseShareQuery(last.slice(last.indexOf('#')));
  assert.strictEqual(JSON.stringify(back),
    JSON.stringify({ 'khalifa-national-ownership': 'pass', 'vinnova-consortium-form': 'fail' }));

  // Malformed, unknown and unknown-verdict pairs are ignored, never fatal.
  assert.strictEqual(JSON.stringify(api.parseShareQuery('')), '{}');
  assert.strictEqual(
    JSON.stringify(api.parseShareQuery('#a=not-a-gate:p&a=&junk=1&a=khalifa-national-ownership:x')),
    '{}');
  assert.strictEqual(
    JSON.stringify(api.parseShareQuery('#a=khalifa-national-ownership:P&a=khalifa-national-ownership:p')),
    JSON.stringify({ 'khalifa-national-ownership': 'pass' }));

  // Opening the hash link pre-answers the radios on load.
  const rep = boot({ hash: last.slice(last.indexOf('#') + 1).replace(/^/, '#') });
  rep.api.render();
  assert.strictEqual(radioFor(rep.els, 'khalifa-national-ownership', 'pass').checked, true);
  assert.strictEqual(radioFor(rep.els, 'vinnova-consortium-form', 'fail').checked, true);
  assert.match(statusTextFor(rep.els, 'vinnova-consortium-form'), /^Gate: fail/);
});

test('legacy query share links still reproduce when no hash is present', () => {
  const url = '/labs/eligibility-gate-checker/?a=' +
    encodeURIComponent('khalifa-national-ownership:p');
  const rep = boot({ search: url.split('?')[1] });
  rep.api.render();
  assert.strictEqual(radioFor(rep.els, 'khalifa-national-ownership', 'pass').checked, true,
    'legacy query answers should still pre-tick on load');

  // The hash wins when both are present.
  const both = boot({
    hash: '#a=' + encodeURIComponent('khalifa-national-ownership:f'),
    search: 'a=' + encodeURIComponent('khalifa-national-ownership:p'),
  });
  both.api.render();
  assert.strictEqual(radioFor(both.els, 'khalifa-national-ownership', 'fail').checked, true,
    'hash answers should win over legacy query answers');
  assert.strictEqual(radioFor(both.els, 'khalifa-national-ownership', 'pass').checked, false);
});

test('printable summary starts in the honest empty state until something is answered', () => {
  const { els, api } = boot();
  api.render();
  assert.match(els.printArea.textContent, /No gates marked yet/);
  assert.strictEqual(els['print-summary'].disabled, true);
});
