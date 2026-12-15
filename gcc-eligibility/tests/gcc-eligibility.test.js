'use strict';
// Regression tests for the GCC eligibility checker (node --test gcc-eligibility/tests/).
// Loads the real bundled programmes.js and checker.js against a minimal
// DOM stub:
//   - every bundled programme has an https-only official URL (no
//     userinfo, no javascript:) and a non-empty checklist; official-page
//     ids match the GrantScout data/gulf ids;
//   - normalizeProgrammes drops malformed entries (bad deadline, empty
//     checklist, http/userinfo urls, missing fields);
//   - scoring: an unticked gate blocks outright; all gates + >= 60%
//     reads eligible; below reads partly; verdict text names the gate;
//   - rendering: cards are textContent-only, official links use safeHref,
//     ticking a checkbox updates the card score; region/programme selects
//     are populated from the data and filtering works;
//   - sharing: every tick writes the answers into the URL hash live
//     (and submit rewrites it too), opening a hash link reproduces the
//     ticks, and a legacy query-string link still works as fallback;
//   - printing: the printable readiness summary lists only ticked
//     programmes with score + gate gaps, and the print button needs
//     at least one tick.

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
    checked: false,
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
  const window = {};
  const dataCtx = vm.createContext({ window, console });
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'programmes.js'), 'utf8'), dataCtx, { filename: 'programmes.js' });

  const els = {};
  ['programme', 'region', 'list', 'count', 'status', 'share', 'eligibility-form', 'printArea', 'print-summary'].forEach((id) => {
    els[id] = makeElement(id === 'eligibility-form' || id === 'print-summary' ? 'button' : 'div');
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
    pathname: '/labs/gcc-eligibility/',
    href: 'https://dulabx-company.github.io/labs/gcc-eligibility/',
  };

  const sandbox = { window, document, console, Date, history, location };
  const appCtx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'checker.js'), 'utf8'), appCtx, { filename: 'checker.js' });

  return { window, els, api: window.GccEligibility, history };
}

function nodes(els) {
  const out = [];
  walk(els.list, (el) => out.push(el));
  return out;
}

function checkboxFor(els, programmeTitle, itemText) {
  let found = null;
  walk(els.list, (card) => {
    if (found || card.className !== 'programme-card') return;
    const titles = [];
    walk(card, (el) => { if (el.tagName === 'a' || el.tagName === 'h3') titles.push(el.textContent); });
    if (!titles.includes(programmeTitle)) return;
    walk(card, (el) => {
      if (el.type === 'checkbox' && el.value === itemText) found = el;
    });
  });
  return found;
}

function scoreTextFor(els, id) {
  let found = '';
  walk(els.list, (el) => {
    if (el.className === 'score' && el.attrs['data-programme'] === id) found = el.textContent;
  });
  return found;
}

const SYNTH = {
  id: 'synth', title: 'Synthetic Grant', funder: 'Synthetic Funder',
  region: 'Oman', deadline: 'rolling', url: 'https://example.org/synth',
  checklist: [
    { text: 'gate item', gate: true },
    { text: 'normal item 1', gate: false },
    { text: 'normal item 2', gate: false },
    { text: 'normal item 3', gate: false },
    { text: 'normal item 4', gate: false },
  ],
};

test('every bundled programme has an https official url and a checklist; ids match GrantScout gulf files', () => {
  const { api } = boot();
  const data = api.getData();
  assert.ok(data.length >= 3, 'bundled programmes should not be empty');
  const gulfDir = path.join(here, '..', '..', '..', 'grantscout', 'data', 'gulf');
  data.forEach((p) => {
    assert.strictEqual(api.safeHref(p.url), p.url, 'official url must pass safeHref: ' + p.id);
    assert.ok(p.checklist.length > 0, 'checklist must be non-empty: ' + p.id);
    p.checklist.forEach((c) => assert.ok(c.text.trim().length > 0, 'item text must be non-empty: ' + p.id));
    if (fs.existsSync(gulfDir)) {
      assert.ok(fs.existsSync(path.join(gulfDir, p.id + '.json')),
        'programme id must exist in grantscout data/gulf: ' + p.id);
    }
  });
  assert.ok(data.some((p) => p.region === 'Kuwait'), 'a Kuwait programme is required (KFAS/IBK)');
  assert.ok(data.some((p) => p.region === 'UAE'), 'a UAE programme is required');
  assert.ok(data.some((p) => p.region === 'Oman'), 'an Oman programme is required');
  assert.ok(data.some((p) => p.region === 'Bahrain'), 'a Bahrain programme is required (BDB Sanad)');
  assert.ok(data.some((p) => p.region === 'Qatar'), 'a Qatar programme is required (QDB)');
  assert.ok(data.some((p) => p.region === 'Saudi Arabia'), 'a Saudi programme is required (Kafalah)');
  const byId = {};
  data.forEach((p) => { byId[p.id] = p; });
  assert.ok(byId['bdb-sanad-financing'], 'BDB Sanad checklist is bundled');
  assert.ok(byId['qdb-direct-financing'], 'QDB Direct checklist is bundled');
  assert.ok(byId['qrdi-small-business-innovation-grant'], 'QRDI SBIG checklist is bundled');
  assert.ok(byId['kafalah-loan-guarantee'], 'Kafalah checklist is bundled');
  assert.ok(byId['bdb-sanad-financing'].checklist.some((c) => c.gate && /36 months/.test(c.text)),
    'Sanad 36-month CR rule is a gate');
  assert.ok(byId['qdb-direct-financing'].checklist.some((c) => c.gate && /Qatari citizen/.test(c.text)),
    'QDB Qatari-ownership rule is a gate');
  assert.ok(byId['qrdi-small-business-innovation-grant'].checklist.some((c) => c.gate && /250 employees/.test(c.text)),
    'SBIG SME size cap is a gate');
  // 2026-12-12 expansion: five more Bahrain/Qatar/Saudi checklists from
  // official pages fetched HTTP 200 that day.
  assert.ok(byId['bdb-riyadat-women-business-finance'], 'Riyadat checklist is bundled');
  assert.ok(byId['export-bahrain-export-financing'], 'Export Bahrain export-financing checklist is bundled');
  assert.ok(byId['qdb-go-digital-program'], 'QDB Go Digital checklist is bundled');
  assert.ok(byId['monshaat-tomoh-fast-growing-smes'], 'Monshaat Tomoh checklist is bundled');
  assert.ok(byId['saudi-exim-pre-export-financing'], 'Saudi EXIM pre-export checklist is bundled');
  assert.ok(byId['bdb-riyadat-women-business-finance'].checklist.some((c) => c.gate && /51% Bahraini women/.test(c.text)),
    'Riyadat ownership rule is a gate');
  assert.ok(byId['qdb-go-digital-program'].checklist.some((c) => c.gate && /Qatar-based/.test(c.text)),
    'Go Digital Qatar-based rule is a gate');
  assert.ok(byId['monshaat-tomoh-fast-growing-smes'].checklist.some((c) => c.gate && /enterprise is Saudi/.test(c.text)),
    'Tomoh Saudi-enterprise rule is a gate');
  assert.ok(byId['monshaat-tomoh-fast-growing-smes'].checklist.some((c) => c.gate && /Absher/.test(c.text)),
    'Tomoh Absher rule is a gate');
  // 2026-12-15 v2 expansion seeded from the gcc-startup-eligibility
  // research page (site PR150): eight more checklists whose official
  // URLs were re-verified HTTP 200 that day; Khalifa tightened to the
  // official funding-scheme page. Tamkeen (403) and the Kuwait
  // National Fund (no published conditions) deliberately stay absent.
  ['difc-innovation-hub', 'in5-innovation-centres', 'rdia-taqadam',
   'rdia-sigp', 'qdb-startup-qatar-investment-program',
   'kfas-applied-research-grant', 'nbk-foundher',
   'oman-sme-fourth-financing-incubated'].forEach((id) => {
    assert.ok(byId[id], 'v2 checklist is bundled: ' + id);
    assert.ok(byId[id].url.startsWith('https://'), 'v2 url is https: ' + id);
  });
  assert.ok(byId['khalifa-fund'].checklist.some((c) => c.gate && /100% owned by UAE nationals/.test(c.text)),
    'Khalifa 100% UAE-national ownership rule is a gate');
  assert.ok(byId['khalifa-fund'].checklist.some((c) => c.gate && /Abu Dhabi/.test(c.text)),
    'Khalifa Abu Dhabi establishment rule is a gate');
  assert.ok(byId['khalifa-fund'].checklist.some((c) => c.gate && /18-65/.test(c.text)),
    'Khalifa owner age rule is a gate');
  assert.ok(byId['qf-innovation-coupon'].checklist.some((c) => /Tier 2: 25% matching/.test(c.text)),
    'QF Tier 2 matching is the research-page 25% figure');
  assert.ok(byId['rdia-taqadam'].checklist.some((c) => c.gate && /at least two founders/.test(c.text)),
    'TAQADAM two-founder rule is a gate');
  assert.ok(byId['rdia-taqadam'].checklist.some((c) => c.gate && /within one year/.test(c.text)),
    'TAQADAM expansion-plan rule is a gate');
  assert.ok(byId['nbk-foundher'].checklist.some((c) => c.gate && /at least 50% ownership/.test(c.text)),
    'FoundHER female-ownership rule is a gate');
  assert.ok(byId['kfas-applied-research-grant'].checklist.some((c) => c.gate && /not for standalone companies/.test(c.text)),
    'KFAS institutional-applicant rule is a gate');
  assert.ok(!byId['tamkeen-sme-fund'], 'Tamkeen stays absent (official page 403 on 2026-12-15)');
  assert.ok(!byId['national-fund-sme'], 'National Fund stays absent (no published conditions)');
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

test('normalizeProgrammes drops malformed entries and keeps honest ones', () => {
  const { api } = boot();
  const items = api.normalizeProgrammes([
    null,
    'not-an-object',
    { id: 'no-title', funder: 'F', region: 'Oman', deadline: 'rolling', url: 'https://example.org/x', checklist: [{ text: 'x' }] },
    { id: 'bad-date', title: 'T', funder: 'F', region: 'Oman', deadline: '09/12/2026', url: 'https://example.org/x', checklist: [{ text: 'x' }] },
    { id: 'http-url', title: 'T', funder: 'F', region: 'Oman', deadline: 'rolling', url: 'http://example.org/x', checklist: [{ text: 'x' }] },
    { id: 'js-url', title: 'T', funder: 'F', region: 'Oman', deadline: 'rolling', url: 'javascript:alert(1)', checklist: [{ text: 'x' }] },
    { id: 'userinfo', title: 'T', funder: 'F', region: 'Oman', deadline: 'rolling', url: 'https://u:p@evil.example/x', checklist: [{ text: 'x' }] },
    { id: 'no-checklist', title: 'T', funder: 'F', region: 'Oman', deadline: 'rolling', url: 'https://example.org/x', checklist: [] },
    { id: 'bad-item', title: 'T', funder: 'F', region: 'Oman', deadline: 'rolling', url: 'https://example.org/x', checklist: [{ noText: 1 }] },
    { id: 'ok', title: 'OK Grant', funder: 'F', region: 'Oman', deadline: '2027-01-31', url: 'https://example.org/ok', checklist: [{ text: 'must', gate: true }, { text: 'may' }] },
  ]);
  assert.strictEqual(items.length, 1);
  assert.strictEqual(items[0].id, 'ok');
  assert.strictEqual(items[0].checklist[0].gate, true);
  assert.strictEqual(items[0].checklist[1].gate, false);
  assert.strictEqual(api.normalizeProgrammes(null), null);
  assert.strictEqual(api.normalizeProgrammes({}), null);
});

test('scoring: unticked gate blocks, gates + 60% is eligible, below is partly', () => {
  const { api } = boot();
  // Nothing ticked: the gate blocks even though other items could be ticked.
  let s = api.scoreProgramme(SYNTH, {});
  assert.strictEqual(s.verdict, 'blocked');
  assert.strictEqual(s.blocked.join(','), 'gate item');
  assert.match(api.verdictText(s), /Blocked/);
  assert.match(api.verdictText(s), /gate item/);

  // Gate ticked, 2 of 5 ticked (40%) -> partly.
  s = api.scoreProgramme(SYNTH, { 0: true, 1: true });
  assert.strictEqual(s.verdict, 'partly');
  assert.strictEqual(s.ticked, 2);
  assert.match(api.verdictText(s), /Partly ready \(2 of 5/);

  // Gate + 2 more = 3 of 5 (60%, threshold inclusive) -> eligible.
  s = api.scoreProgramme(SYNTH, { 0: true, 1: true, 2: true });
  assert.strictEqual(s.verdict, 'eligible');
  assert.match(api.verdictText(s), /Likely eligible/);

  // Everything ticked -> eligible.
  s = api.scoreProgramme(SYNTH, { 0: true, 1: true, 2: true, 3: true, 4: true });
  assert.strictEqual(s.verdict, 'eligible');
  assert.strictEqual(s.ratio, 1);

  // No gate in checklist and nothing ticked -> partly, never blocked.
  const noGate = { ...SYNTH, checklist: SYNTH.checklist.map((c) => ({ text: c.text, gate: false })) };
  s = api.scoreProgramme(noGate, {});
  assert.strictEqual(s.verdict, 'partly');
});

test('rendering: cards link only to safe https urls, ticking updates the score, filters work', () => {
  const { els, api } = boot();
  api.render();

  const all = nodes(els);
  const links = all.filter((el) => el.tagName === 'a' && el.target === '_blank');
  assert.ok(links.length >= 1, 'programme titles should link to official pages');
  assert.ok(links.every((a) => String(a.href).startsWith('https://')), 'no rendered link may leave https');
  assert.ok(links.every((a) => !String(a.href).includes('@')), 'no rendered link may carry credentials');

  // Region filter: Dubai/Kuwait/Oman programmes only for their region.
  els.region.value = 'Oman';
  els.region.fire('change');
  const omanLinks = nodes(els).filter((el) => el.tagName === 'a' && el.target === '_blank');
  assert.ok(omanLinks.length >= 1);
  assert.match(els.count.textContent, /programme/);

  // Tick every Riyada item, one click at a time; the score must move.
  const boxes = nodes(els).filter((el) => el.type === 'checkbox');
  assert.ok(boxes.length >= 3, 'Riyada card should expose its checklist');
  boxes.forEach((b) => { b.checked = true; b.fire('change'); });
  assert.match(scoreTextFor(els, 'oman-sme-third-financing-working-capital'), /Likely eligible/);

  // Untick the nationality gate: blocked again.
  const gate = boxes.find((b) => b.value.includes('Omani national'));
  assert.ok(gate, 'the nationality gate checkbox should exist');
  gate.checked = false;
  gate.fire('change');
  assert.match(scoreTextFor(els, 'oman-sme-third-financing-working-capital'), /Blocked/);

  // Programme select narrows to one card.
  els.region.value = '';
  els.region.fire('change');
  els.programme.value = 'kfas-fundamental-research-grant';
  els.programme.fire('change');
  const one = nodes(els).filter((el) => el.tagName === 'a' && el.target === '_blank');
  assert.strictEqual(one.length, 1);
  assert.strictEqual(one[0].textContent, 'KFAS Fundamental Research Grant');
});

test('shareable hash links: every tick writes the hash live and load reproduces it', () => {
  const { els, api, history } = boot();
  api.render();

  // Nothing ticked yet: submit keeps the page path, no hash, no query.
  els['eligibility-form'].fire('submit');
  assert.strictEqual(history.calls.length, 1);
  assert.strictEqual(history.calls[0], '/labs/gcc-eligibility/');

  // Tick two KFAS items through the real checkboxes: each tick must
  // rewrite the URL hash immediately (no submit needed), and the
  // hash must never use a query string.
  const b0 = checkboxFor(els, 'KFAS Fundamental Research Grant',
    'The project is curiosity-driven fundamental research advancing scientific knowledge');
  const b1 = checkboxFor(els, 'KFAS Fundamental Research Grant',
    'The project sits in a priority domain: health, STEAM education, energy, environment, food & water security, or future economies');
  assert.ok(b0 && b1, 'both KFAS checkboxes should exist');
  b0.checked = true; b0.fire('change');
  let last = history.calls[history.calls.length - 1];
  assert.match(last, /^\/labs\/gcc-eligibility\/#answers=/,
    'first tick should write the hash live: ' + last);
  assert.ok(!last.includes('?'), 'share link must not use a query string: ' + last);
  b1.checked = true; b1.fire('change');
  last = history.calls[history.calls.length - 1];
  assert.match(last, /^\/labs\/gcc-eligibility\/#answers=/);
  const decoded = decodeURIComponent(last.split('answers=')[1].split('&')[0]);
  assert.strictEqual(decoded, 'kfas-fundamental-research-grant:0,1');
  assert.match(els.share.textContent, /address bar/);

  // Submit still rewrites the same hash (idempotent).
  els['eligibility-form'].fire('submit');
  assert.strictEqual(history.calls[history.calls.length - 1], last);

  // The hash round-trips through parseShareQuery back to the same set
  // (JSON compare: parseShareQuery's result lives in the test's vm realm).
  const back = api.parseShareQuery(last.slice(last.indexOf('#')));
  assert.strictEqual(JSON.stringify(back),
    JSON.stringify({ 'kfas-fundamental-research-grant': { 0: true, 1: true } }));

  // Malformed, unknown and out-of-range pairs are ignored, never fatal.
  assert.strictEqual(JSON.stringify(api.parseShareQuery('')), '{}');
  assert.strictEqual(
    JSON.stringify(api.parseShareQuery('#answers=not-a-programme:0,1&answers=&junk=1')),
    '{}');
  assert.strictEqual(
    JSON.stringify(api.parseShareQuery('#answers=kfas-fundamental-research-grant:99,xx,-1,0')),
    JSON.stringify({ 'kfas-fundamental-research-grant': { 0: true } }));

  // Opening a hash link pre-ticks the checkboxes on load and the
  // score already reflects the reproduced answers (all 3 incl. gate
  // = eligible).
  const hashValue = 'answers=' +
    encodeURIComponent('kfas-fundamental-research-grant:0,1,2');
  const rep = boot({ hash: '#' + hashValue });
  rep.api.render();
  const repBoxes = nodes(rep.els).filter((el) => el.type === 'checkbox');
  // Filter to the Fundamental card only: the v2 KFAS Applied card
  // shares 'priority domain'/'Kuwaiti institution' wording.
  const repKf = repBoxes.filter((b) =>
    b.value.includes('curiosity-driven')
    || (b.value.includes('priority domain') && b.value.includes('STEAM'))
    || (b.value.includes('Kuwaiti institution') && b.value.includes('International researchers apply through'))).slice(0, 3);
  assert.ok(repKf.length === 3 && repKf.every((b) => b.checked),
    'hash answers should pre-tick the three KFAS items on load');
  assert.match(scoreTextFor(rep.els, 'kfas-fundamental-research-grant'), /Likely eligible/);
});

test('legacy query share links still reproduce when no hash is present', () => {
  const url = '/labs/gcc-eligibility/?answers=' +
    encodeURIComponent('kfas-fundamental-research-grant:0,1,2');
  const rep = boot({ search: url.split('?')[1] });
  rep.api.render();
  const repKf = nodes(rep.els).filter((el) => el.type === 'checkbox')
    .filter((b) =>
      b.value.includes('curiosity-driven')
      || (b.value.includes('priority domain') && b.value.includes('STEAM'))
      || (b.value.includes('Kuwaiti institution') && b.value.includes('International researchers apply through'))).slice(0, 3);
  assert.ok(repKf.length === 3 && repKf.every((b) => b.checked),
    'legacy query answers should still pre-tick on load');
  assert.match(scoreTextFor(rep.els, 'kfas-fundamental-research-grant'), /Likely eligible/);

  // The hash wins when both are present.
  const both = boot({
    hash: '#answers=' + encodeURIComponent('kfas-fundamental-research-grant:0'),
    search: 'answers=' + encodeURIComponent('kfas-fundamental-research-grant:0,1,2'),
  });
  both.api.render();
  const bothKf = nodes(both.els).filter((el) => el.type === 'checkbox')
    .filter((b) =>
      b.value.includes('curiosity-driven')
      || (b.value.includes('priority domain') && b.value.includes('STEAM'))
      || (b.value.includes('Kuwaiti institution') && b.value.includes('International researchers apply through'))).slice(0, 3);
  assert.strictEqual(bothKf.filter((b) => b.checked).length, 1,
    'hash answers should win over legacy query answers');
});

test('printable readiness summary lists ticked programmes with score and gate gaps', () => {
  const { els, api } = boot();
  api.render();

  // Nothing ticked: honest empty state, print button disabled.
  assert.match(els.printArea.textContent, /No criteria ticked yet/);
  assert.strictEqual(els['print-summary'].disabled, true);

  // Tick one gate item only: blocked verdict + the other gate listed
  // as still needed, and the print button enables.
  const b0 = checkboxFor(els, 'KFAS Fundamental Research Grant',
    'The project is curiosity-driven fundamental research advancing scientific knowledge');
  assert.ok(b0, 'KFAS checkbox should exist');
  b0.checked = true; b0.fire('change');
  api.renderPrintSummary();
  const areaText = [];
  walk(els.printArea, (el) => { if (el.textContent) areaText.push(el.textContent); });
  const joined = areaText.join(' ');
  assert.match(joined, /GCC readiness summary/);
  assert.match(joined, /KFAS Fundamental Research Grant/);
  assert.match(joined, /Blocked/);
  assert.match(joined, /Still needed \(required by the funder\):/);
  assert.strictEqual(els['print-summary'].disabled, false);

  // Unticked programmes must not appear in the summary.
  assert.ok(!joined.includes('Khalifa Fund'), 'unticked programmes stay out of the summary');

  // The index page carries the print CSS hook.
  const html = fs.readFileSync(path.join(here, '..', 'index.html'), 'utf8');
  assert.match(html, /@media print/);
  assert.match(html, /#printArea/);
});
