// Guard: the short address grant-outline/ must always forward to the real
// tool at ../grant-proposal-outline/ — meta refresh, canonical, and a
// human-readable fallback link, all with safe relative https targets.
// Run: node --test grant-outline/tests.match.js
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const readme = fs.readFileSync(path.join(__dirname, 'README.md'), 'utf8');

function metaRefresh(html) {
  const m = html.match(/http-equiv="refresh"\s+content="([^"]*)"/i);
  return m ? m[1] : '';
}

test('meta refresh forwards to the real tool, immediately', () => {
  const content = metaRefresh(html);
  assert.ok(content, 'refresh meta present');
  const [delay, rest] = content.split(';').map((s) => s.trim());
  assert.equal(delay, '0', 'redirect is immediate');
  const url = rest.replace(/^url=/i, '');
  assert.equal(url, '../grant-proposal-outline/');
});

test('canonical link points at the live tool page', () => {
  assert.ok(html.includes(
    'rel="canonical" href="https://dulabx-company.github.io/labs/grant-proposal-outline/"'));
});

test('a plain fallback link works when refresh is off', () => {
  assert.ok(html.includes('href="../grant-proposal-outline/"'));
});

test('no script-based or javascript: redirect except location.search query preservation', () => {
  assert.ok(!/href="javascript:/i.test(html), 'no javascript: href');
  assert.ok(!/window\.open/i.test(html), 'no window.open');
});

test('script-based redirect preserves location.search if present', () => {
  assert.ok(html.includes("location.replace('../grant-proposal-outline/' + location.search)"));
});

test('README names the canonical project', () => {
  assert.ok(readme.includes('../grant-proposal-outline/README.md'));
});

test('projects.json lists both the short address and the real tool', () => {
  const projects = JSON.parse(
    fs.readFileSync(path.join(__dirname, '..', 'projects.json'), 'utf8'));
  const bySlug = new Map(projects.map((p) => [p.slug, p]));
  assert.ok(bySlug.has('grant-outline'), 'short address listed');
  assert.ok(bySlug.has('grant-proposal-outline'), 'real tool listed');
  assert.match(bySlug.get('grant-outline').summary, /redirect/i);
  assert.equal(bySlug.get('grant-outline').status, 'alpha');
});
