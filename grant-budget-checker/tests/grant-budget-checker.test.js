'use strict';
// Regression tests for the grant-budget checker
// (node --test grant-budget-checker/tests/). Loads the real bundled
// rules.js and checker.js against a minimal DOM stub:
//   - every bundled rule has a safe https official url on an
//     allowlisted host, and the four call types quoted on the live
//     research page (EU grant, SDB facility, SME Bank co-financing,
//     Vinnova) are bundled with their stated rules/limits;
//   - normalizeCallTypes drops malformed/failing-closed entries (bad
//     url, off-allowlist host, duplicate ids, missing fields, empty
//     rules) and unknown call-type ids fall back to the first;
//   - summaries: a failed gate blocks, failed non-gate checks do not,
//     an unmarked gate is 'notyet', all-pass is 'ready';
//   - rendering: rules are textContent-only, sources link only to
//     safe allowlisted https urls, picking a call type updates list,
//     summary and print area;
//   - sharing: every pick and tick writes into the URL hash live
//     (and submit rewrites it too), opening a hash link reproduces
//     the pick + ticks, and a legacy query-string link still works.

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
  const windowListeners = {};
  const window = {
    print() {},
    addEventListener(ev, fn) { (windowListeners[ev] = windowListeners[ev] || []).push(fn); },
    fireWindow(ev) { (windowListeners[ev] || []).slice().forEach((fn) => fn({ type: ev })); },
  };
  const dataCtx = vm.createContext({ window, console });
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'rules.js'), 'utf8'), dataCtx, { filename: 'rules.js' });

  const els = {};
  ['status', 'share', 'budget-form', 'calltype-picker', 'list', 'summary', 'printArea', 'print-summary'].forEach((id) => {
    els[id] = makeElement(id === 'budget-form' ? 'form' : 'div');
  });

  const document = {
    getElementById: (id) => els[id],
    createElement: (tag) => makeElement(tag),
    createTextNode: (t) => { const n = makeElement('#text'); n.textContent = String(t); return n; },
    body: makeElement('body'),
  };

  const history = {
    calls: [],
    replaceState(state, title, url) { this.calls.push(url); return null; },
  };
  const location = {
    search: opts.search || '',
    hash: opts.hash || '',
    pathname: '/labs/grant-budget-checker/',
    href: 'https://dulabx-company.github.io/labs/grant-budget-checker/',
  };

  const sandbox = { window, document, console, Date, history, location };
  const appCtx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'checker.js'), 'utf8'), appCtx, { filename: 'checker.js' });

  return { window, els, api: window.BudgetChecker, history, document, location };
}

function nodes(els, root) {
  const out = [];
  walk(root || els.list, (el) => out.push(el));
  return out;
}

function allText(els) {
  const parts = [];
  walk(els.list, (el) => { if (el.textContent) parts.push(el.textContent); });
  walk(els.printArea, (el) => { if (el.textContent) parts.push(el.textContent); });
  return parts.join(' ');
}

function pickButton(els, callTypeId) {
  let found = null;
  walk(els['calltype-picker'], (el) => {
    if (!found && el.attrs && el.attrs['data-calltype'] === callTypeId) found = el;
  });
  return found;
}

function pickCallType(els, callTypeId) {
  const btn = pickButton(els, callTypeId);
  assert.ok(btn, 'pick button ' + callTypeId + ' should exist');
  btn.fire('click');
}

function tickRule(els, ruleId, verdict) {
  let box = null;
  walk(els.list, (el) => {
    if (!box && el.type === 'radio' && el.name === 'rule-' + ruleId && el.value === verdict) box = el;
  });
  assert.ok(box, 'radio ' + ruleId + '=' + verdict + ' should exist');
  box.checked = true;
  box.fire('change');
}

const OFFICIAL = [
  'ec.europa.eu',
  'www.sdb.gov.sa',
  'smebank.gov.sa',
  'www.vinnova.se',
];

test('every bundled rule has a safe allowlisted official url; research-page call types are bundled', () => {
  const { api } = boot();
  const data = api.getData();
  assert.ok(data.length >= 4, 'bundled call types should not be empty');
  const seen = new Set();
  const hosts = new Set();
  data.forEach((ct) => {
    assert.ok(seen.add(ct.id), 'call type ids must be unique: ' + ct.id);
    assert.ok(ct.name.trim().length > 0, 'call type name non-empty: ' + ct.id);
    assert.ok(ct.summary.trim().length > 0, 'call type summary non-empty: ' + ct.id);
    assert.ok(Array.isArray(ct.rules) && ct.rules.length > 0, 'call type has rules: ' + ct.id);
    const ruleSeen = new Set();
    ct.rules.forEach((r) => {
      assert.strictEqual(api.safeHref(r.url), r.url, 'official url must pass safeHref: ' + r.id);
      assert.ok(api.isAllowedUrl(r.url), 'official url must be on an allowlisted host: ' + r.id);
      assert.ok(ruleSeen.add(r.id), 'rule ids unique within call type: ' + r.id);
      assert.ok(r.text.trim().length > 0, 'rule text non-empty: ' + r.id);
      assert.ok(r.source.trim().length > 0, 'rule source non-empty: ' + r.id);
      assert.ok(!/http:\/\//.test(r.url), 'no plain-http url: ' + r.id);
      hosts.add(r.url.slice(r.url.indexOf('://') + 3).split(/[/?#]/)[0]);
    });
  });
  OFFICIAL.forEach((h) => assert.ok(hosts.has(h), 'allowlisted host represented: ' + h));

  const byId = {};
  data.forEach((ct) => { byId[ct.id] = ct; });
  // EU grant-agreement rules.
  assert.ok(byId['eu-grant'], 'EU grant call type bundled');
  const euTexts = byId['eu-grant'].rules.map((r) => r.text).join(' | ');
  assert.match(euTexts, /Annotated Grant Agreement/);
  assert.match(euTexts, /detailed and accurate estimation/);
  assert.match(euTexts, /Keep your estimates on file/);
  assert.match(euTexts, /determined at the end of the project/);
  assert.match(euTexts, /pro forma invoice/);
  // SDB published ceilings.
  assert.ok(byId['sdb-facility'], 'SDB facility call type bundled');
  const sdbTexts = byId['sdb-facility'].rules.map((r) => r.text).join(' | ');
  assert.match(sdbTexts, /up to 4 million/);
  assert.match(sdbTexts, /up to 12 million/);
  assert.match(sdbTexts, /500,000 SAR/);
  assert.match(sdbTexts, /8\.5 million SAR/);
  // SME Bank co-financing.
  assert.ok(byId['sme-cofinancing'], 'SME Bank co-financing call type bundled');
  const smeTexts = byId['sme-cofinancing'].rules.map((r) => r.text).join(' | ');
  assert.match(smeTexts, /partner bank/);
  assert.match(smeTexts, /15,000,000/);
  assert.match(smeTexts, /up to 5 years/);
  // Vinnova stated overhead rule.
  assert.ok(byId['vinnova'], 'Vinnova call type bundled');
  const vinTexts = byId['vinnova'].rules.map((r) => r.text).join(' | ');
  assert.match(vinTexts, /maximum of 30% of eligible personnel costs/);
  assert.match(vinTexts, /Consulting costs must be stated/);

  // The index page carries the governing-call warning and print CSS hook.
  const html = fs.readFileSync(path.join(here, '..', 'index.html'), 'utf8');
  assert.match(html, /official call governs/i);
  assert.match(html, /@media print/);
  assert.match(html, /#printArea/);
});

test('safeHref allows only absolute https urls without embedded credentials; allowlist pins official hosts', () => {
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

  assert.ok(api.isAllowedUrl('https://ec.europa.eu/info/funding-tenders/opportunities/docs/2021-2027/common/guidance/om_en.pdf'));
  assert.ok(api.isAllowedUrl('https://ec.europa.eu/info/funding-tenders/opportunities/portal/screen/support/faq/82634'));
  assert.ok(api.isAllowedUrl('https://www.sdb.gov.sa/en/facilities-financing'));
  assert.ok(api.isAllowedUrl('https://smebank.gov.sa/en/services/programs/co-financing-model'));
  assert.ok(api.isAllowedUrl('https://www.vinnova.se/en/apply-for-funding/rules-for-our-funding/terms-and-conditions-for-our-funding/things-to-think-about-before-budgeting-and-reporting/'));
  assert.ok(!api.isAllowedUrl('https://evil.example/phish'));
  assert.ok(!api.isAllowedUrl('https://www.sdb.gov.sa.evil.example/x'));
  assert.ok(!api.isAllowedUrl('javascript:alert(1)'));
  assert.ok(!api.isAllowedUrl(null));
});

test('normalizeCallTypes drops malformed entries, duplicates, bad and off-allowlist urls, failing closed', () => {
  const { api } = boot();
  const rule = (over) => Object.assign(
    { id: 'r1', category: 'eligible costs', gate: true, text: 'Rule', source: 'S', url: 'https://ec.europa.eu/x' }, over);
  const ct = (over) => Object.assign(
    { id: 't1', name: 'T', summary: 'S', rules: [rule({})] }, over);
  const items = api.normalizeCallTypes([
    null,
    'not-an-object',
    { id: 'no-name', summary: 'S', rules: [rule({})] },
    { id: 'no-rules', name: 'T', summary: 'S' },
    { id: 'empty-rules', name: 'T', summary: 'S', rules: [] },
    ct({ id: 'bad-rule-url', rules: [rule({ url: 'javascript:alert(1)' })] }),
    ct({ id: 'off-host', rules: [rule({ url: 'https://evil.example/x' })] }),
    ct({ id: 'userinfo', rules: [rule({ url: 'https://u:p@ec.europa.eu/x' })] }),
    ct({ id: 'dup-rule', rules: [rule({}), rule({ text: 'dup rule id dropped' })] }),
    ct({ id: 'ok' }),
    ct({ id: 'ok', name: 'duplicate call type id must be dropped' }),
  ]);
  assert.strictEqual(items.length, 2);
  assert.strictEqual(items[0].id, 'dup-rule');
  assert.strictEqual(items[0].rules.length, 1);
  assert.strictEqual(items[1].id, 'ok');
  assert.strictEqual(api.normalizeCallTypes(null), null);
  assert.strictEqual(api.normalizeCallTypes({}), null);
  assert.strictEqual(api.normalizeCallTypes({ callTypes: [ct({ id: 'wrapped' })] }).length, 1);
});

test('callTypeById falls back to the first call type for unknown ids, failing closed', () => {
  const { api } = boot();
  const data = api.getData();
  assert.strictEqual(api.callTypeById(data, 'vinnova').id, 'vinnova');
  assert.strictEqual(api.callTypeById(data, 'not-a-call-type').id, data[0].id);
  assert.strictEqual(api.callTypeById(data, '').id, data[0].id);
  assert.strictEqual(api.callTypeById(data, null).id, data[0].id);
  assert.strictEqual(api.callTypeById([], 'x'), null);
  assert.strictEqual(api.callTypeById(null, 'x'), null);

  // Gate rules carry the Rule label; ceiling checks carry Check.
  const sme = api.callTypeById(data, 'sme-cofinancing');
  const gateRule = sme.rules.filter((r) => r.gate)[0];
  const checkRule = sme.rules.filter((r) => !r.gate)[0];
  assert.match(api.ruleStatusText(gateRule, 'fail'), /^Rule: fail/);
  assert.match(api.ruleStatusText(checkRule, 'fail'), /^Check: fail/);
});

test('summaries: failed gate blocks, failed check does not, unmarked gate is notyet, all-pass ready', () => {
  const { api } = boot();
  const data = api.getData();
  const sme = api.callTypeById(data, 'sme-cofinancing');

  // Nothing ticked: gate pending -> notyet.
  let s = api.summarizeRules(sme, {});
  assert.strictEqual(s.verdict, 'notyet');
  assert.match(api.summaryText(s), /Not through the budget gate yet/);

  // Gate failed -> blocked, even with the check passing.
  s = api.summarizeRules(sme, { 'sme-partner-bank-portfolio': 'fail', 'sme-max-limit': 'pass' });
  assert.strictEqual(s.verdict, 'blocked');
  assert.match(api.summaryText(s), /Blocked:/);
  assert.strictEqual(s.gaps.length, 1);

  // Gate passed, check failed -> nearly.
  s = api.summarizeRules(sme, { 'sme-partner-bank-portfolio': 'pass', 'sme-max-limit': 'fail' });
  assert.strictEqual(s.verdict, 'nearly');
  assert.match(api.summaryText(s), /checks remain/);
  assert.strictEqual(s.gaps.length, 1);
  assert.strictEqual(s.gaps[0].id, 'sme-max-limit');

  // Everything passed -> ready.
  s = api.summarizeRules(sme, { 'sme-partner-bank-portfolio': 'pass', 'sme-max-limit': 'pass' });
  assert.strictEqual(s.verdict, 'ready');
  assert.match(api.summaryText(s), /Clear on these budget rules/);
  assert.strictEqual(s.gaps.length, 0);

  // EU: every rule is a gate, so one fail blocks.
  const eu = api.callTypeById(data, 'eu-grant');
  const allPass = {};
  eu.rules.forEach((r) => { allPass[r.id] = 'pass'; });
  assert.strictEqual(api.summarizeRules(eu, allPass).verdict, 'ready');
  allPass['eu-keep-estimates'] = 'fail';
  assert.strictEqual(api.summarizeRules(eu, allPass).verdict, 'blocked');

  assert.strictEqual(api.summaryText(null), 'No rules loaded.');
  // summarizeRules(null) yields an empty total; summaryText guards it.
  assert.strictEqual(api.summarizeRules(null, {}).total, 0);
  assert.strictEqual(api.summarizeRules(null, {}).verdict, 'ready');
});

test('rendering: sources link only to safe allowlisted urls, picks update list, summary and print area', () => {
  const { els, api } = boot();
  api.render();

  const all = nodes(els);
  const links = all.filter((el) => el.tagName === 'a' && el.target === '_blank');
  assert.ok(links.length >= 5, 'each rule should link to its official source');
  assert.ok(links.every((a) => String(a.href).startsWith('https://')), 'no rendered link may leave https');
  assert.ok(links.every((a) => !String(a.href).includes('@')), 'no rendered link may carry credentials');
  assert.ok(links.every((a) => api.isAllowedUrl(a.href)), 'no rendered link may leave the allowlist');
  assert.match(allText(els), /official call governs/i);

  // Default call type (EU grant) renders its rules and AGA text.
  assert.match(allText(els), /Annotated Grant Agreement/);
  assert.match(els.summary.textContent, /Not through the budget gate yet/);

  // Pick Vinnova: list, summary and picker state all switch.
  pickCallType(els, 'vinnova');
  assert.match(allText(els), /maximum of 30% of eligible personnel costs/);
  assert.match(els.summary.textContent, /Not through the budget gate yet/);
  assert.strictEqual(pickButton(els, 'vinnova').attrs['aria-pressed'], 'true');
  assert.strictEqual(pickButton(els, 'eu-grant').attrs['aria-pressed'], 'false');

  // Tick a Vinnova gate fail: summary blocks and the gap is printable.
  tickRule(els, 'vinnova-overhead-cap', 'fail');
  assert.match(els.summary.textContent, /Blocked:/);
  assert.match(allText(els), /Gaps to fix/);
  assert.match(allText(els), /Indirect \(overhead\) costs/);

  // Pick SME Bank: the honest partner-bank route renders.
  pickCallType(els, 'sme-cofinancing');
  assert.match(allText(els), /partner bank/);
  assert.match(allText(els), /15,000,000/);
});

test('shareable hash links: every pick and tick writes the hash live and load reproduces it', () => {
  const { els, api, history } = boot();
  api.render();

  // Nothing submitted yet: submit writes the selected call-type hash.
  els['budget-form'].fire('submit');
  assert.strictEqual(history.calls.length, 1);
  assert.match(history.calls[0], /^\/labs\/grant-budget-checker\/#c=eu-grant$/);
  assert.ok(!history.calls[0].includes('?'), 'share link must not use a query string: ' + history.calls[0]);

  // Pick through the real buttons: each pick rewrites the URL hash live.
  pickCallType(els, 'vinnova');
  let last = history.calls[history.calls.length - 1];
  assert.match(last, /^\/labs\/grant-budget-checker\/#c=vinnova$/);
  assert.ok(!last.includes('?'), 'share link must not use a query string: ' + last);

  // Tick through the real radios: the hash gains the answer live.
  tickRule(els, 'vinnova-overhead-cap', 'fail');
  last = history.calls[history.calls.length - 1];
  assert.match(last, /c=vinnova.*a=vinnova-overhead-cap%3Af/);
  assert.match(els.share.textContent, /address bar/);

  // Submit still rewrites the same hash (idempotent).
  els['budget-form'].fire('submit');
  assert.strictEqual(history.calls[history.calls.length - 1], last);

  // The hash round-trips back to the same pick + answers.
  const parsed = api.parseShareQuery(last.slice(last.indexOf('#')));
  assert.strictEqual(parsed.callType, 'vinnova');
  assert.strictEqual(parsed.answers['vinnova-overhead-cap'], 'fail');

  // Malformed and unknown pairs are ignored, never fatal.
  assert.strictEqual(api.parseShareQuery('').callType, '');
  assert.strictEqual(api.parseShareQuery('#c=not-a-call-type').callType, '');
  assert.strictEqual(api.parseShareQuery('#junk=1&c=').callType, '');
  assert.strictEqual(api.parseShareQuery('#c=vinnova').callType, 'vinnova');
  const junk = api.parseShareQuery('#c=vinnova&a=nope:p&a=vinnova-overhead-cap:x&a=%E0%A4%A');
  assert.strictEqual(junk.callType, 'vinnova');
  assert.strictEqual(Object.keys(junk.answers).length, 0);

  // Opening the hash link pre-selects the call type and ticks on load.
  const rep = boot({ hash: '#c=vinnova&a=vinnova-overhead-cap:f' });
  rep.api.render();
  assert.strictEqual(rep.api.getSelectedId(), 'vinnova');
  assert.strictEqual(rep.api.getAnswers()['vinnova-overhead-cap'], 'fail');
  assert.match(rep.els.summary.textContent, /Blocked:/);
});

test('legacy query share links still reproduce when no hash is present', () => {
  const rep = boot({ search: 'c=sdb-facility&a=sdb-it-cap:p' });
  rep.api.render();
  assert.strictEqual(rep.api.getSelectedId(), 'sdb-facility');
  assert.strictEqual(rep.api.getAnswers()['sdb-it-cap'], 'pass');
  assert.match(rep.els.summary.textContent, /Not through the budget gate yet|SDB|pass/i);

  // The hash wins when both are present.
  const both = boot({ hash: '#c=vinnova', search: 'c=eu-grant' });
  both.api.render();
  assert.strictEqual(both.api.getSelectedId(), 'vinnova');
});

test('hashchange applies a pasted shared link live and ignores empty hashes', () => {
  const bootRes = boot();
  const { els, api, window, location } = bootRes;
  api.render();
  pickCallType(els, 'vinnova');
  tickRule(els, 'vinnova-overhead-cap', 'fail');
  assert.match(els.summary.textContent, /Blocked:/);

  // Pasting a different shared link into the same open page updates
  // the pick, ticks, summary and print area without a reload.
  location.hash = '#c=sdb-facility&a=sdb-it-cap:p';
  window.fireWindow('hashchange');
  assert.strictEqual(api.getSelectedId(), 'sdb-facility');
  assert.strictEqual(api.getAnswers()['sdb-it-cap'], 'pass');
  assert.strictEqual(api.getAnswers()['vinnova-overhead-cap'], undefined);
  assert.match(allText(els), /8\.5 million SAR/);
  // SDB has no gate rules, so its one passed check reads clear.
  assert.match(els.summary.textContent, /Clear on these budget rules/);
  api.renderPrintSummary();
  assert.match(allText(els), /SDB|8\.5 million/);

  // An empty / plain-anchor hash leaves the current state untouched.
  location.hash = '#section';
  window.fireWindow('hashchange');
  assert.strictEqual(api.getSelectedId(), 'sdb-facility');
  assert.strictEqual(api.getAnswers()['sdb-it-cap'], 'pass');
});

