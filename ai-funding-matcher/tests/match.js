'use strict';
// Regression tests for the ai-funding-matcher (node --test ai-funding-matcher/tests/).
// Loads the real matcher.js in a vm realm against a minimal DOM stub:
//   - country/stage/focus filtering and keyword-hit ranking;
//   - every bundled programme carries a verbatim quote and an https official url;
//   - hash round-trip (writeHash -> parseHash) and malformed hash values dropped;
//   - rendering: textContent-only output, links only for https urls, honest empty state;
//   - hashchange re-applies selections to the controls.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'matcher.js'), 'utf8');

// Minimal DOM stub element.
function el(tag) {
  const node = {
    tagName: tag,
    value: '',
    textContent: '',
    href: '',
    target: '',
    rel: '',
    className: '',
    firstChild: null,
    listeners: {},
    children: [],
    addEventListener(type, fn) { node.listeners[type] = fn; },
    dispatchEvent() { return true; },
    appendChild(k) { node.children.push(k); node.firstChild = node.children[0] || null; return k; },
    removeChild(k) { const i = node.children.indexOf(k); if (i >= 0) node.children.splice(i, 1); node.firstChild = node.children[0] || null; return k; },
    cloneNode() { return el(tag); }
  };
  return node;
}

function load() {
  const ids = {};
  for (const id of ['country', 'stage', 'focus', 'matchbtn', 'copylink', 'printbtn', 'shareurl', 'results', 'print-area']) {
    ids[id] = el(id);
  }
  const window_ = {
    location: { href: 'https://dulabx-company.github.io/labs/ai-funding-matcher/', hash: '' },
    navigator: {},
    listeners: {},
    addEventListener(type, fn) { this.listeners[type] = fn; },
    print() {}
  };
  const document_ = {
    getElementById: id => ids[id],
    createElement: tag => el(tag)
  };
  const sandbox = { document: document_, window: window_, module: { exports: {} } };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'matcher.js' });
  return { ids, window_, document_, exports: sandbox.module.exports };
}

test('matchProgrammes filters by country and stage', () => {
  const { exports: m } = load();
  const uaeMvp = m.matchProgrammes({ country: 'UAE', stage: 'mvp' }).map(p => p.id);
  assert.ok(uaeMvp.includes('dcai') && uaeMvp.includes('hub71') && uaeMvp.includes('mbrif'));
  assert.ok(!uaeMvp.includes('sigp') && !uaeMvp.includes('startup-qatar'));
  const poc = m.matchProgrammes({ stage: 'poc' }).map(p => p.id);
  assert.strictEqual(JSON.stringify(poc), JSON.stringify(['ntdp-mvplab', 'qrdi', 'tamkeen']));
});

test('focus keywords rank strong fits first', () => {
  const { exports: m } = load();
  const all = m.matchProgrammes({ focus: 'agentic' });
  assert.strictEqual(all[0].id, 'dcai');
  assert.ok(all[0].hits.includes('agentic'));
});

test('unknown country or stage is dropped, not trusted', () => {
  const { exports: m } = load();
  assert.strictEqual(m.matchProgrammes({ country: 'Atlantis', stage: 'mvp' }).length, m.matchProgrammes({ stage: 'mvp' }).length);
  assert.strictEqual(m.normalise({ country: 'UAE', stage: 'bogus' }).stage, '');
});

test('every bundled programme has a quote, https url and known country', () => {
  const { exports: m } = load();
  assert.strictEqual(m.PROGRAMMES.length, 12);
  for (const p of m.PROGRAMMES) {
    assert.ok(p.quote.length > 20, p.id + ' quote too short');
    assert.ok(/^https:\/\/(www\.)?/.test(p.url), p.id + ' url not https: ' + p.url);
    assert.ok(m.COUNTRIES.includes(p.country), p.id + ' unknown country');
    assert.ok(p.stages.length > 0, p.id + ' has no stages');
  }
});

test('hash round-trip and malformed values dropped', () => {
  const { exports: m } = load();
  const h = m.writeHash({ country: 'UAE', stage: 'mvp', focus: 'agentic ai' });
  const back = m.parseHash(h);
  assert.strictEqual(back.country, 'UAE');
  assert.strictEqual(back.stage, 'mvp');
  assert.strictEqual(back.focus, 'agentic ai');
  const bad = m.parseHash('#c=Atlantis&s=bogus&f=x');
  assert.strictEqual(bad.country, '');
  assert.strictEqual(bad.stage, '');
});

test('rendering: textContent output, https-only links, empty state', () => {
  const { ids, exports: m } = load();
  m.render(m.matchProgrammes({ country: 'Oman' }), {}, { document: { getElementById: id => ids[id], createElement: el }, window: { location: { href: 'https://x/' } } });
  const texts = ids['results'].children.map(c => c.textContent);
  assert.ok(texts.some(t => t.includes('No programme on the research page')), 'honest empty state missing');
  m.render(m.matchProgrammes({ country: 'UAE', stage: 'mvp' }), {}, { document: { getElementById: id => ids[id], createElement: el }, window: { location: { href: 'https://x/' } } });
  const anchors = [];
  const walk = list => list.forEach(n => { if (n.tagName === 'a') anchors.push(n); walk(n.children || []); });
  walk(ids['results'].children);
  assert.ok(anchors.length > 0, 'programme links missing');
  assert.ok(anchors.every(a => /^https:\/\//.test(a.href)));
  assert.ok(anchors.every(a => a.target === '_blank' && a.rel === 'noopener'));
  assert.ok(ids['results'].children.some(c => c.className === 'result-card'));
});

test('init wires controls and re-applies on hashchange', () => {
  const { ids, window_ } = load();
  window_.location.hash = '#c=Qatar&s=mvp&f=robotics';
  window_.listeners.hashchange();
  assert.strictEqual(ids['country'].value, 'Qatar');
  assert.strictEqual(ids['stage'].value, 'mvp');
  assert.strictEqual(ids['focus'].value, 'robotics');
  assert.ok(ids['results'].children.length > 1, 'results not rendered');
  assert.ok(ids['results'].children.some(c => c.className === 'result-card'));
  // a manual match writes the current controls back into the hash
  ids['stage'].value = 'scaleup';
  ids['matchbtn'].listeners.click();
  assert.strictEqual(window_.location.hash, '#c=Qatar&s=scaleup&f=robotics');
});
