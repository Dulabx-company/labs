// Regression guards for the caption builder in outline.js: no innerHTML sink,
// every value rendered as text, and only http(s) links become hrefs.
// Run: node --test grant-proposal-outline/tests.match.js
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const code = fs.readFileSync(__dirname + '/outline.js', 'utf8');

// DOM stub: only the elements outline.js touches. textContent is an accessor
// because, as in the real DOM, setting it removes the child nodes.
function el() {
  const e = {
    value: '', _text: '', hidden: false, target: '', rel: '', href: '',
    children: [],
    appendChild(c) { this.children.push(c); },
    append(...cs) { cs.forEach((c) => this.children.push(c)); },
    handlers: {},
    addEventListener(type, fn) { (this.handlers[type] = this.handlers[type] || []).push(fn); },
    dispatchEvent(ev) { (this.handlers[ev.type] || []).forEach((fn) => fn(ev)); },
  };
  Object.defineProperty(e, 'textContent', {
    get() { return e._text; },
    set(v) { e._text = String(v); e.children.length = 0; },
  });
  return e;
}
const els = {};
const document = {
  getElementById: (id) => els[id] || (els[id] = el()),
  createElement: () => el(),
};

const calls = [{
  id: 'evil-1',
  title: 'Evil <img src=x onerror=alert(1)> Grant',
  funder: 'F&nder <script>alert(2)</script>',
  region: 'UAE',
  sectors: ['health'],
  deadline: '2027-01-01',
  url: "javascript:alert('x')",
  summary: 'A summary',
}, {
  id: 'good-1',
  title: 'Good Grant',
  funder: 'Good Funder',
  region: 'UAE',
  sectors: ['health'],
  deadline: '2027-02-01',
  url: 'https://example.org/call',
  summary: 'A summary',
}];

const ctx = vm.createContext({ window: { PROP_OUTLINE_CALLS: calls }, document, navigator: {}, console });
vm.runInContext(code, ctx);

test('outline.js never assigns an innerHTML sink', () => {
  assert.ok(!/\.innerHTML\s*=/.test(code), 'innerHTML assignment found in outline.js');
});

// A stub whose `children` mirror is a read-only accessor, like the real DOM:
// writing to it must throw a TypeError in strict mode.
function makeReadOnlyChildrenStub() {
  const stub = el();
  const arr = [];
  Object.defineProperty(stub, 'children', {
    get() { return arr; },
    set() { throw new TypeError('Cannot set property children of #<Element> which has only a getter'); },
  });
  stub.append = (...cs) => cs.forEach((c) => arr.push(c));
  return { stub, read: () => arr };
}

test('change handler never writes a read-only DOM accessor (children)', () => {
  const { stub, read } = makeReadOnlyChildrenStub();
  Object.defineProperty(stub, 'children', { get() { return read(); } });
  els.captionBackup = stub;
  // Run the handler against the read-only stub instead of the real caption.
  const origGet = document.getElementById;
  document.getElementById = (id) => (id === 'caption' ? stub : origGet(id));
  try {
    els.call.value = 'evil-1';
    assert.doesNotThrow(() => els.call.dispatchEvent({ type: 'change' }),
      'change handler threw — it wrote a read-only DOM property');
    assert.equal(stub.hidden, false, 'caption still shown after the change');
  } finally {
    document.getElementById = origGet;
    delete els.captionBackup;
  }
});

test('caption renders hostile values as text, not markup', () => {
  els.call.value = 'evil-1';
  els.call.dispatchEvent({ type: 'change' });
  const cap = els.caption;
  assert.equal(cap.hidden, false);
  const text = cap.children.map((c) => c.textContent).join('');
  assert.ok(text.includes('Evil <img src=x onerror=alert(1)> Grant'), 'title present as text');
  assert.ok(text.includes('F&nder <script>alert(2)</script>'), 'funder present as text');
  assert.ok(text.includes('Official call page'), 'link label present');
  // No element keeps a raw hostile href; javascript: URLs never reach an href.
  const all = [cap, ...cap.children];
  assert.ok(!all.some((e) => String(e.href).indexOf('javascript:') === 0), 'no javascript: href');
  const link = cap.children.find((c) => c.textContent === 'Official call page');
  assert.equal(link.href, '');
});

test('caption keeps a good http(s) link', () => {
  els.call.value = 'good-1';
  els.call.dispatchEvent({ type: 'change' });
  const link = els.caption.children.find((c) => c.textContent === 'Official call page');
  assert.equal(link.href, 'https://example.org/call');
  assert.equal(link.rel, 'noopener');
  assert.equal(link.target, '_blank');
});

test('a missing call hides the caption', () => {
  els.call.value = 'no-such-call';
  els.call.dispatchEvent({ type: 'change' });
  assert.equal(els.caption.hidden, true);
});