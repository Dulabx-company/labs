'use strict';
// Regression tests for the grant-proposal outline generator
// (node --test proposal-outline-generator/tests/). Loads the real
// bundled templates.js and generator.js against a minimal DOM stub:
//   - every bundled template/section has a safe https official url on
//     an allowlisted host, and the five call types quoted on the live
//     research page (HE RI, EIC, Vinnova, SIDF, SME Bank) are bundled
//     with their stated limits;
//   - normalizeTemplates drops malformed/failing-closed entries (bad
//     url, off-allowlist host, duplicate ids, missing fields, empty
//     sections) and unknown template ids fall back to the first;
//   - rendering: sections are textContent-only, sources link only to
//     safe allowlisted https urls, conditional annexes are labelled,
//     and picking a template updates list, summary and print area;
//   - sharing: every pick writes the selection into the URL hash live
//     (and submit rewrites it too), opening a hash link reproduces the
//     pick, and a legacy query-string link still works as fallback;
//   - outlineText exports a plain-text outline naming the source urls;
//   - the copy/download export row copies the selected outline to the
//     clipboard (navigator.clipboard, execCommand fallback) and
//     downloads it as a .txt Blob named after the template.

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
    dispatchEvent(ev) { (this.listeners[ev].type || []).slice().forEach((fn) => fn(ev)); },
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
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'templates.js'), 'utf8'), dataCtx, { filename: 'templates.js' });

  const els = {};
  ['status', 'share', 'outline-form', 'template-picker', 'list', 'summary', 'printArea', 'copy-outline', 'download-outline'].forEach((id) => {
    els[id] = makeElement(id === 'outline-form' ? 'form' : 'div');
  });

  const document = {
    getElementById: (id) => els[id],
    createElement: (tag) => makeElement(tag),
    createTextNode: (t) => { const n = makeElement('#text'); n.textContent = String(t); return n; },
    body: makeElement('body'),
    execCommand: opts.execCommand || (() => true),
  };

  const history = {
    calls: [],
    replaceState(state, title, url) { this.calls.push(url); return null; },
  };
  const location = {
    search: opts.search || '',
    hash: opts.hash || '',
    pathname: '/labs/proposal-outline-generator/',
    href: 'https://dulabx-company.github.io/labs/proposal-outline-generator/',
  };

  const captured = { blobs: [], urls: [], timer: null, clipboard: [] };
  class FakeBlob {
    constructor(parts, options) {
      this.parts = parts;
      this.type = options && options.type;
      captured.blobs.push(this);
    }
  }
  const sandbox = {
    window, document, console, Date, history, location,
    Blob: FakeBlob,
    URL: {
      createObjectURL(blob) { captured.urls.push(blob); return 'blob:fake-outline'; },
      revokeObjectURL() {},
    },
    navigator: opts.clipboard
      ? { clipboard: { writeText(text) { captured.clipboard.push(text); return opts.clipboard(text); } } }
      : undefined,
    setTimeout(fn) { captured.timer = fn; return 1; },
    clearTimeout() {},
  };
  const appCtx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'generator.js'), 'utf8'), appCtx, { filename: 'generator.js' });

  return { window, els, api: window.ProposalOutlineGenerator, history, captured, document };
}

function nodes(els) {
  const out = [];
  walk(els.list, (el) => out.push(el));
  return out;
}

function allText(els) {
  const parts = [];
  walk(els.list, (el) => { if (el.textContent) parts.push(el.textContent); });
  walk(els.printArea, (el) => { if (el.textContent) parts.push(el.textContent); });
  return parts.join(' ');
}

function pickButton(els, templateId) {
  let found = null;
  walk(els['template-picker'], (el) => {
    if (!found && el.attrs && el.attrs['data-template'] === templateId) found = el;
  });
  return found;
}

function pick(els, templateId) {
  const btn = pickButton(els, templateId);
  assert.ok(btn, 'pick button ' + templateId + ' should exist');
  btn.fire('click');
}

const OFFICIAL = [
  'ec.europa.eu',
  'eic.ec.europa.eu',
  'www.vinnova.se',
  'www.sidf.gov.sa',
  'smebank.gov.sa',
];

test('every bundled template section has a safe allowlisted official url; research-page call types are bundled', () => {
  const { api } = boot();
  const data = api.getData();
  assert.ok(data.length >= 5, 'bundled templates should not be empty');
  const seen = new Set();
  const hosts = new Set();
  data.forEach((t) => {
    assert.ok(seen.add(t.id), 'template ids must be unique: ' + t.id);
    assert.ok(t.name.trim().length > 0, 'template name non-empty: ' + t.id);
    assert.ok(t.summary.trim().length > 0, 'template summary non-empty: ' + t.id);
    assert.ok(Array.isArray(t.sections) && t.sections.length > 0, 'template has sections: ' + t.id);
    const secSeen = new Set();
    t.sections.forEach((sec) => {
      assert.strictEqual(api.safeHref(sec.url), sec.url, 'official url must pass safeHref: ' + sec.id);
      assert.ok(api.isAllowedUrl(sec.url), 'official url must be on an allowlisted host: ' + sec.id);
      assert.ok(secSeen.add(sec.id), 'section ids unique within template: ' + sec.id);
      assert.ok(sec.title.trim().length > 0, 'section title non-empty: ' + sec.id);
      assert.ok(sec.note.trim().length > 0, 'section note non-empty: ' + sec.id);
      assert.ok(!/http:\/\//.test(sec.url), 'no plain-http url: ' + sec.id);
      hosts.add(sec.url.slice(sec.url.indexOf('://') + 3).split(/[/?#]/)[0]);
    });
  });
  OFFICIAL.forEach((h) => assert.ok(hosts.has(h), 'allowlisted host represented: ' + h));

  const byId = {};
  data.forEach((t) => { byId[t.id] = t; });
  // Horizon Europe HE RI Part A / Part B / conditional annexes.
  assert.ok(byId['horizon-europe'], 'Horizon Europe template bundled');
  const heTitles = byId['horizon-europe'].sections.map((s) => s.title).join(' | ');
  assert.match(heTitles, /Part A — general information/);
  assert.match(heTitles, /Part B — Excellence/);
  assert.match(heTitles, /Part B — Quality and efficiency of the implementation/);
  assert.match(heTitles, /Annex — clinical trials/);
  assert.ok(byId['horizon-europe'].sections
    .filter((s) => s.onlyIfCallAsks)
    .every((s) => /Annex/.test(s.title)), 'HE conditional items are annexes only');
  // EIC Accelerator stated limits.
  assert.ok(byId['eic-accelerator'], 'EIC Accelerator template bundled');
  const eic = {};
  byId['eic-accelerator'].sections.forEach((s) => { eic[s.id] = s; });
  assert.strictEqual(eic['eic-step1-short-proposal'].limit, '12 pages');
  assert.strictEqual(eic['eic-step2-full-proposal'].limit, '20 pages');
  assert.strictEqual(eic['eic-implementation-plan'].limit, '10 pages max');
  assert.match(eic['eic-step1-pitch-deck'].limit, /10 slides/);
  assert.match(eic['eic-step2-video-pitch'].limit, /3 minutes/);
  // Vinnova stated limits and call-template rule.
  assert.ok(byId['vinnova'], 'Vinnova template bundled');
  const vin = {};
  byId['vinnova'].sections.forEach((s) => { vin[s.id] = s; });
  assert.match(vin['vinnova-attachment-cvs'].limit, /one page per person/);
  assert.match(vin['vinnova-attachment-project-description'].limit, /unchanged/);
  assert.strictEqual(vin['vinnova-attachment-sme-declaration'].onlyIfCallAsks, true);
  // SIDF document list.
  assert.ok(byId['sidf'], 'SIDF template bundled');
  const sidfTitles = byId['sidf'].sections.map((s) => s.title).join(' | ');
  assert.match(sidfTitles, /Feasibility study/);
  assert.match(sidfTitles, /Financial model/);
  assert.match(sidfTitles, /Signed non-objection letter/);
  // SME Bank: honest single route item, no direct application.
  assert.ok(byId['sme-bank'], 'SME Bank template bundled');
  assert.strictEqual(byId['sme-bank'].sections.length, 1);
  assert.match(byId['sme-bank'].summary, /No direct application/);

  // The index page carries the governing-call warning and print CSS hook.
  const html = fs.readFileSync(path.join(here, '..', 'index.html'), 'utf8');
  assert.match(html, /official call text governs/i);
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

  assert.ok(api.isAllowedUrl('https://eic.ec.europa.eu/eic-funding-opportunities/eic-accelerator_en'));
  assert.ok(api.isAllowedUrl('https://ec.europa.eu/info/funding-tenders/opportunities/docs/2021-2027/horizon/temp-form/af/af_he-ri_en.pdf'));
  assert.ok(api.isAllowedUrl('https://www.vinnova.se/en/apply-for-funding/how-to-complete-your-application/'));
  assert.ok(api.isAllowedUrl('https://www.sidf.gov.sa/en/FinancialSolutions/financialSolutionsServices/ProjectFinancing'));
  assert.ok(api.isAllowedUrl('https://smebank.gov.sa/en/services/programs/co-financing-model'));
  assert.ok(!api.isAllowedUrl('https://evil.example/phish'));
  assert.ok(!api.isAllowedUrl('https://eic.ec.europa.eu.evil.example/x'));
  assert.ok(!api.isAllowedUrl('javascript:alert(1)'));
  assert.ok(!api.isAllowedUrl(null));
});

test('normalizeTemplates drops malformed entries, duplicates, bad and off-allowlist urls, failing closed', () => {
  const { api } = boot();
  const sec = (over) => Object.assign(
    { id: 's1', title: 'Section', limit: '', onlyIfCallAsks: false, note: 'n', url: 'https://eic.ec.europa.eu/x' }, over);
  const tpl = (over) => Object.assign(
    { id: 't1', name: 'T', summary: 'S', sections: [sec({})] }, over);
  const items = api.normalizeTemplates([
    null,
    'not-an-object',
    { id: 'no-name', summary: 'S', sections: [sec({})] },
    { id: 'no-sections', name: 'T', summary: 'S' },
    { id: 'empty-sections', name: 'T', summary: 'S', sections: [] },
    tpl({ id: 'bad-sec-url', sections: [sec({ url: 'javascript:alert(1)' })] }),
    tpl({ id: 'off-host', sections: [sec({ url: 'https://evil.example/x' })] }),
    tpl({ id: 'userinfo', sections: [sec({ url: 'https://u:p@eic.ec.europa.eu/x' })] }),
    tpl({ id: 'dup-sec', sections: [sec({}), sec({ title: 'dup section id dropped' })] }),
    tpl({ id: 'ok' }),
    tpl({ id: 'ok', name: 'duplicate template id must be dropped' }),
  ]);
  assert.strictEqual(items.length, 2);
  assert.strictEqual(items[0].id, 'dup-sec');
  assert.strictEqual(items[0].sections.length, 1);
  assert.strictEqual(items[1].id, 'ok');
  assert.strictEqual(api.normalizeTemplates(null), null);
  assert.strictEqual(api.normalizeTemplates({}), null);
  assert.strictEqual(api.normalizeTemplates({ templates: [tpl({ id: 'wrapped' })] }).length, 1);
});

test('templateById falls back to the first template for unknown ids, failing closed', () => {
  const { api } = boot();
  const data = api.getData();
  assert.strictEqual(api.templateById(data, 'eic-accelerator').id, 'eic-accelerator');
  assert.strictEqual(api.templateById(data, 'not-a-template').id, data[0].id);
  assert.strictEqual(api.templateById(data, ''), data[0]);
  assert.strictEqual(api.templateById(data, null), data[0]);
  assert.strictEqual(api.templateById([], 'x'), null);
  assert.strictEqual(api.templateById(null, 'x'), null);

  // Conditional annexes carry the only-if label; stated limits are kept.
  const he = api.templateById(data, 'horizon-europe');
  const annex = he.sections.filter((s) => s.onlyIfCallAsks)[0];
  assert.match(api.sectionLine(annex), /only if the current call asks/);
  const eic = api.templateById(data, 'eic-accelerator');
  const short = eic.sections.filter((s) => s.id === 'eic-step1-short-proposal')[0];
  assert.match(api.sectionLine(short), /12 pages/);
});

test('rendering: sources link only to safe allowlisted urls, picks update list, summary and print area', () => {
  const { els, api } = boot();
  api.render();

  const all = nodes(els);
  const links = all.filter((el) => el.tagName === 'a' && el.target === '_blank');
  assert.ok(links.length >= 5, 'each section should link to its official source');
  assert.ok(links.every((a) => String(a.href).startsWith('https://')), 'no rendered link may leave https');
  assert.ok(links.every((a) => !String(a.href).includes('@')), 'no rendered link may carry credentials');
  assert.ok(links.every((a) => api.isAllowedUrl(a.href)), 'no rendered link may leave the allowlist');
  assert.match(allText(els), /official call text governs/i);

  // Default template renders its sections and named limits.
  assert.match(allText(els), /Part B — Excellence/);
  assert.match(els.summary.textContent, /sections for/);

  // Pick EIC: list, summary and print area all switch; limits appear.
  pick(els, 'eic-accelerator');
  assert.match(allText(els), /12-page form/);
  assert.match(allText(els), /20-page form/);
  assert.match(els.summary.textContent, /EIC Accelerator/);
  assert.strictEqual(pickButton(els, 'eic-accelerator').attrs['aria-pressed'], 'true');
  assert.strictEqual(pickButton(els, 'horizon-europe').attrs['aria-pressed'], 'false');

  // Pick SME Bank: the honest partner-bank route renders.
  pick(els, 'sme-bank');
  assert.match(allText(els), /partner bank co-financing portfolio/);
});

test('shareable hash links: every pick writes the hash live and load reproduces it', () => {
  const { els, api, history } = boot();
  api.render();

  // Nothing submitted yet: submit writes the selected template hash.
  els['outline-form'].fire('submit');
  assert.strictEqual(history.calls.length, 1);
  assert.match(history.calls[0], /^\/labs\/proposal-outline-generator\/#t=/);
  assert.ok(!history.calls[0].includes('?'), 'share link must not use a query string: ' + history.calls[0]);

  // Pick through the real buttons: each pick rewrites the URL hash live.
  pick(els, 'vinnova');
  let last = history.calls[history.calls.length - 1];
  assert.match(last, /^\/labs\/proposal-outline-generator\/#t=vinnova$/);
  assert.ok(!last.includes('?'), 'share link must not use a query string: ' + last);
  pick(els, 'sidf');
  last = history.calls[history.calls.length - 1];
  assert.match(last, /^\/labs\/proposal-outline-generator\/#t=sidf$/);
  assert.match(els.share.textContent, /address bar/);

  // Submit still rewrites the same hash (idempotent).
  els['outline-form'].fire('submit');
  assert.strictEqual(history.calls[history.calls.length - 1], last);

  // The hash round-trips back to the same selection.
  assert.strictEqual(api.parseTemplateQuery(last.slice(last.indexOf('#'))), 'sidf');

  // Malformed and unknown pairs are ignored, never fatal.
  assert.strictEqual(api.parseTemplateQuery(''), '');
  assert.strictEqual(api.parseTemplateQuery('#t=not-a-template'), '');
  assert.strictEqual(api.parseTemplateQuery('#junk=1&t='), '');
  assert.strictEqual(api.parseTemplateQuery('#t=eic-accelerator'), 'eic-accelerator');

  // Opening the hash link pre-selects the template on load.
  const rep = boot({ hash: '#t=vinnova' });
  rep.api.render();
  assert.strictEqual(rep.api.getSelectedId(), 'vinnova');
  assert.match(rep.els.summary.textContent, /Vinnova/);
});

test('legacy query share links still reproduce when no hash is present', () => {
  const rep = boot({ search: 't=eic-accelerator' });
  rep.api.render();
  assert.strictEqual(rep.api.getSelectedId(), 'eic-accelerator');
  assert.match(rep.els.summary.textContent, /EIC Accelerator/);

  // The hash wins when both are present.
  const both = boot({ hash: '#t=sidf', search: 't=eic-accelerator' });
  both.api.render();
  assert.strictEqual(both.api.getSelectedId(), 'sidf');
  assert.match(both.els.summary.textContent, /SIDF/);
});

test('outlineText exports a plain-text outline with limits, conditions and source urls', () => {
  const { api } = boot();
  const data = api.getData();
  const eic = api.templateById(data, 'eic-accelerator');
  const text = api.outlineText(eic);
  assert.match(text, /EIC Accelerator/);
  assert.match(text, /Step 1 — short proposal \(12-page form\) \(12 pages\)/);
  assert.match(text, /Implementation plan \(10 pages max\)/);
  assert.match(text, /https:\/\/eic\.ec\.europa\.eu\//);
  assert.match(text, /official call text governs/i);

  const heText = api.outlineText(api.templateById(data, 'horizon-europe'));
  assert.match(heText, /Annex — clinical trials — include only if the current call asks for it/);
  assert.match(heText, /https:\/\/ec\.europa\.eu\//);
});

test('copy export: copies the selected outline to the clipboard and labels the button', async () => {
  const tick = () => new Promise((r) => setImmediate(r));

  // navigator.clipboard path: the selected outline text is what gets copied.
  const good = boot({ clipboard: () => Promise.resolve() });
  good.api.render();
  pick(good.els, 'eic-accelerator');
  good.els['copy-outline'].fire('click');
  await tick();
  assert.strictEqual(good.captured.clipboard.length, 1);
  assert.strictEqual(good.captured.clipboard[0],
    good.api.outlineText(good.api.templateById(good.api.getData(), 'eic-accelerator')));
  assert.ok(good.captured.clipboard[0].includes('official call text governs'));
  assert.strictEqual(good.els['copy-outline'].textContent, 'Copied');
  // The revert timer restores the button label.
  assert.ok(good.captured.timer, 'revert timer should be armed');
  good.captured.timer();
  assert.strictEqual(good.els['copy-outline'].textContent, 'Copy outline as text');

  // Permission denied: falls back to textarea+execCommand, which succeeds.
  const denied = boot({ clipboard: () => Promise.reject(new Error('denied')) });
  denied.api.render();
  pick(denied.els, 'vinnova');
  denied.els['copy-outline'].fire('click');
  await tick();
  assert.strictEqual(denied.els['copy-outline'].textContent, 'Copied');
  const ta = denied.document.body.children.find((c) => c.tagName === 'textarea');
  assert.ok(ta, 'fallback copy should create a textarea');
  assert.ok(ta.value.includes('Vinnova'));
  assert.ok(ta.value.includes('official call text governs'));

  // No clipboard API at all: execCommand failure labels the button, no throw.
  const none = boot({ execCommand: () => false });
  none.api.render();
  none.els['copy-outline'].fire('click');
  await tick();
  assert.ok(none.els['copy-outline'].textContent.includes('Copy failed'));
});

test('download export: downloads the selected outline as a .txt file', () => {
  const { els, api, captured, document } = boot();
  api.render();
  pick(els, 'sidf');
  els['download-outline'].fire('click');

  assert.strictEqual(captured.blobs.length, 1);
  assert.ok(captured.blobs[0].type.startsWith('text/plain'));
  assert.strictEqual(captured.blobs[0].parts[0],
    api.outlineText(api.templateById(api.getData(), 'sidf')));
  assert.ok(captured.blobs[0].parts[0].includes('SIDF'));
  assert.ok(captured.urls.includes(captured.blobs[0]), 'blob URL should be created for the download');

  const a = document.body.children.find((c) => c.tagName === 'a');
  assert.ok(a, 'download anchor should be appended to the body');
  assert.strictEqual(a.download, 'proposal-outline-sidf.txt');
  assert.strictEqual(a.href, 'blob:fake-outline');
  // Revoke timer armed so the object URL is released.
  assert.ok(captured.timer, 'revoke timer should be armed');
});
