'use strict';
// Guard the early-access / feedback footer CTA on the three Labs pages:
// grant-budget-checker, post-award-obligations, grant-proposal-outline.
// The footer must link (https only) to the early-access page and to a
// per-project GitHub feedback issue, inside <footer>, after the
// disclaimer paragraphs. Lives here (not a top-level tests/ folder:
// scripts/check.py treats every top-level folder as a project).
// Run: node --test grant-budget-checker/tests/cta-footer.match.js

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const PAGES = [
  { dir: 'grant-budget-checker', feedback: 'Grant Budget Checker' },
  { dir: 'post-award-obligations', feedback: 'Post-Award Obligations Tracker' },
  { dir: 'grant-proposal-outline', feedback: 'Grant Proposal Outline' },
];

const EARLY_ACCESS = 'https://dulabx-company.github.io/early-access/';
const FEEDBACK_BASE = 'https://github.com/Dulabx-company/dulabx-company.github.io/issues/new';

for (const page of PAGES) {
  test(page.dir + ': footer carries https early-access + per-project feedback CTA', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', '..', page.dir, 'index.html'), 'utf8');
    const footer = html.match(/<footer>([\s\S]*?)<\/footer>/);
    assert.ok(footer, 'footer present');
    const links = [...footer[1].matchAll(/<a\s+[^>]*href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
    assert.ok(links.includes(EARLY_ACCESS), 'early-access CTA link present');
    const fb = links.find((u) => u.startsWith(FEEDBACK_BASE));
    assert.ok(fb, 'GitHub feedback issue link present');
    assert.ok(fb.includes('title=' + encodeURIComponent('Feedback: ' + page.feedback)),
      'feedback link titled for ' + page.feedback + ': ' + fb);
    assert.ok(fb.includes('labels=feedback'), 'feedback link labelled');
    links.forEach((u) => assert.ok(u.startsWith('https://'), 'footer link https-only: ' + u));
    // Static HTML only: the CTA must not depend on (or alter) core logic.
    assert.ok(!/labs\.js|checker\.js|tracker\.js|outline\.js/.test(footer[1]),
      'footer CTA is plain markup, no script hooks');
  });
}
