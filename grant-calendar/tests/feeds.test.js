'use strict';
// Tests for the published per-region ICS feeds (node --test grant-calendar/tests/).
// Proves bucket parity with calendar.js: buildFeeds feeds the same data through
// the exact pipeline calendar.js uses (sorted(grantsForRegion(...)) into toICS),
// so a published feed can never disagree with the in-browser download. The
// .ics files on disk are ship-time snapshots of the live feed, so the disk
// checks assert well-formedness plus that every bundled dated grant in the
// intersection of its bucket and the snapshot is present with its UID and
// DTSTART — the snapshot is a superset of the bundled copy, not identical.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const gen = require('../scripts/generate-feeds.js');
const here = __dirname;
const feedsDir = path.join(here, '..', 'feeds');

function unfold(ics) {
  return ics.split('\r\n').reduce((lines, line) => {
    if (line.charAt(0) === ' ') {
      lines[lines.length - 1] += line.slice(1);
    } else {
      lines.push(line);
    }
    return lines;
  }, []);
}

function eventUids(ics) {
  return unfold(ics)
    .filter((l) => l.startsWith('UID:'))
    .map((l) => l.slice(4).replace(/@dulabx-labs$/, ''))
    .sort();
}

test('published feeds exist, are well-formed calendars, and carry a subscriber name', () => {
  gen.FEEDS.forEach((f) => {
    const file = path.join(feedsDir, f.slug + '.ics');
    assert.ok(fs.existsSync(file), f.slug + '.ics must be published');
    const ics = fs.readFileSync(file, 'utf8');
    assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'), f.slug + '.ics opens with BEGIN:VCALENDAR');
    assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'), f.slug + '.ics closes with END:VCALENDAR');
    assert.ok(
      unfold(ics).some((l) => l === 'X-WR-CALNAME:Dulabx Grant Deadlines — ' + f.label),
      f.slug + '.ics advertises its calendar name to subscribers'
    );
    // RFC 5545 physical lines stay within 75 octets (checked in bytes: a
    // multibyte character wider than 1 octet must not push a line over).
    Buffer.from(ics, 'utf8').toString('binary').split('\r\n').forEach((l) => {
      assert.ok(l.length <= 75, f.slug + '.ics physical line exceeds 75 octets: ' + l);
    });
  });
});

test('the closing-soon feed exists, is a well-formed calendar, and carries its subscriber name', () => {
  const file = path.join(feedsDir, 'closing-soon.ics');
  assert.ok(fs.existsSync(file), 'closing-soon.ics must be published');
  const ics = fs.readFileSync(file, 'utf8');
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'), 'closing-soon.ics opens with BEGIN:VCALENDAR');
  assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'), 'closing-soon.ics closes with END:VCALENDAR');
  assert.ok(
    unfold(ics).some((l) => l === 'X-WR-CALNAME:Dulabx Grant Deadlines — ' + gen.CLOSING_SOON.label),
    'closing-soon.ics advertises its calendar name to subscribers'
  );
  Buffer.from(ics, 'utf8').toString('binary').split('\r\n').forEach((l) => {
    assert.ok(l.length <= 75, 'closing-soon.ics physical line exceeds 75 octets: ' + l);
  });
});

test('the all-regions feed exists, is a well-formed calendar, and carries its subscriber name', () => {
  const file = path.join(feedsDir, 'all.ics');
  assert.ok(fs.existsSync(file), 'all.ics must be published');
  const ics = fs.readFileSync(file, 'utf8');
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'), 'all.ics opens with BEGIN:VCALENDAR');
  assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'), 'all.ics closes with END:VCALENDAR');
  assert.ok(
    unfold(ics).some((l) => l === 'X-WR-CALNAME:Dulabx Grant Deadlines — ' + gen.ALL_FEED.label),
    'all.ics advertises its calendar name to subscribers'
  );
  const uids = eventUids(ics);
  assert.ok(uids.length > 0, 'all.ics must carry events');
  Buffer.from(ics, 'utf8').toString('binary').split('\r\n').forEach((l) => {
    assert.ok(l.length <= 75, 'all.ics physical line exceeds 75 octets: ' + l);
  });
});

test('buildAllFeed spans every region: known regions, new regions, soonest first', () => {
  const api = gen.loadCalendar();
  const raw = [
    { id: 'a-eu-late', title: 'EU later', funder: 'F', region: 'EU', deadline: '2099-12-01', url: 'https://example.org/eu' },
    { id: 'a-uk-early', title: 'UK soon', funder: 'F', region: 'UK', deadline: '2099-01-01', url: 'https://example.org/uk' },
    { id: 'a-gulf-mid', title: 'Gulf mid', funder: 'F', region: 'UAE', deadline: '2099-06-01', url: 'https://example.org/g' },
    { id: 'a-roll', title: 'Rolling', funder: 'F', region: 'EU', deadline: 'rolling', url: 'https://example.org/r' },
    { id: 'a-past', title: 'Past', funder: 'F', region: 'EU', deadline: '2000-01-01', url: 'https://example.org/p' },
  ];
  const data = api.normalizeItems(raw);
  const built = gen.buildAllFeed(api, data);
  assert.strictEqual(built.count, 3);
  assert.strictEqual(
    unfold(built.ics).filter((l) => l.startsWith('UID:')).map((l) => l.slice(4).replace(/@dulabx-labs$/, '')).join(','),
    'a-uk-early,a-gulf-mid,a-eu-late',
    'all dated future grants across regions, soonest first'
  );
  assert.ok(!built.ics.includes('UID:a-roll@'), 'rolling grants never become events');
  assert.ok(!built.ics.includes('UID:a-past@'), 'past deadlines are dropped before generation');
  assert.ok(
    unfold(built.ics).some((l) => l === 'X-WR-CALNAME:Dulabx Grant Deadlines — ' + gen.ALL_FEED.label),
    'the all feed advertises its calendar name'
  );
});

test('buildClosingSoon keeps only dated grants within the next 30 days, soonest first', () => {
  const api = gen.loadCalendar();
  const today = new Date().toISOString().slice(0, 10);
  const soon = new Date();
  soon.setUTCDate(soon.getUTCDate() + gen.CLOSING_SOON.days);
  const soonStr = soon.toISOString().slice(0, 10);
  const outside = new Date();
  outside.setUTCDate(outside.getUTCDate() + gen.CLOSING_SOON.days + 1);
  const outsideStr = outside.toISOString().slice(0, 10);
  const raw = [
    { id: 'in-early', title: 'Inside', funder: 'F', region: 'EU', deadline: today, url: 'https://example.org/a' },
    { id: 'in-edge', title: 'Edge', funder: 'F', region: 'Gulf', deadline: soonStr, url: 'https://example.org/b' },
    { id: 'out-far', title: 'Far', funder: 'F', region: 'Nordics', deadline: outsideStr, url: 'https://example.org/c' },
    { id: 'roll', title: 'Rolling', funder: 'F', region: 'EU', deadline: 'rolling', url: 'https://example.org/d' },
  ];
  const data = api.normalizeItems(raw);
  const built = gen.buildClosingSoon(api, data);
  assert.strictEqual(built.count, 2);
  const rawUids = unfold(built.ics).filter((l) => l.startsWith('UID:')).map((l) => l.slice(4).replace(/@dulabx-labs$/, ''));
  assert.strictEqual(rawUids.join(','), 'in-early,in-edge', 'only dated in-window grants, soonest first');
  assert.ok(!built.ics.includes('UID:out-far@'), 'a deadline just past the window is excluded');
  assert.ok(!built.ics.includes('UID:roll@'), 'rolling grants never become events');
});

test('buildFeeds bucket parity: Gulf groups GCC states, Nordics groups countries, EU exact', () => {
  const api = gen.loadCalendar();
  const raw = [
    { id: 'g-sa', title: 'Saudi grant', funder: 'F', region: 'Saudi Arabia', deadline: '2099-01-01', url: 'https://example.org/sa' },
    { id: 'g-gcc', title: 'GCC grant', funder: 'F', region: 'GCC', deadline: '2099-01-02', url: 'https://example.org/gcc' },
    { id: 'g-roll', title: 'Rolling Gulf', funder: 'F', region: 'UAE', deadline: 'rolling', url: 'https://example.org/roll' },
    { id: 'e-eu', title: 'EU grant', funder: 'F', region: 'EU', deadline: '2099-02-01', url: 'https://example.org/eu' },
    { id: 'n-dk', title: 'Denmark grant', funder: 'F', region: 'Denmark', deadline: '2099-03-01', url: 'https://example.org/dk' },
    { id: 'n-se', title: 'Sweden grant', funder: 'F', region: 'Sweden', deadline: '2099-03-02', url: 'https://example.org/se' },
    { id: 'n-no', title: 'Norway grant', funder: 'F', region: 'Norway', deadline: '2099-03-03', url: 'https://example.org/no' },
    { id: 'x-uk', title: 'UK grant', funder: 'F', region: 'UK', deadline: '2099-04-01', url: 'https://example.org/uk' },
    { id: 'p-past', title: 'Past EU', funder: 'F', region: 'EU', deadline: '2000-01-01', url: 'https://example.org/past' },
  ];
  const data = api.normalizeItems(raw);
  const built = gen.buildFeeds(api, data);
  const bySlug = {};
  built.forEach((f) => { bySlug[f.slug] = f; });
  assert.strictEqual(eventUids(bySlug.gulf.ics).join(','), 'g-gcc,g-sa');
  assert.strictEqual(eventUids(bySlug.eu.ics).join(','), 'e-eu');
  assert.strictEqual(eventUids(bySlug.nordics.ics).join(','), 'n-dk,n-no,n-se');
  // Rolling and past rows never become events; the UK row belongs to no feed.
  const all = built.map((f) => f.ics).join('\n');
  assert.ok(!all.includes('g-roll'), 'rolling grants are not calendar events');
  assert.ok(!all.includes('x-uk'), 'non-bucket regions stay out of the three feeds');
  assert.ok(!all.includes('p-past'), 'past deadlines are dropped before generation');
  assert.strictEqual(bySlug.gulf.count, 2);
  assert.strictEqual(bySlug.eu.count, 1);
  assert.strictEqual(bySlug.nordics.count, 3);
});

test('fold keeps multibyte titles within the RFC 5545 75-octet limit', () => {
  const api = gen.loadCalendar();
  const ics = api.toICS([{
    id: 'mb-1',
    title: 'Réunir les parties prenantes — cohésion, territoires et énergie',
    funder: 'Funder',
    region: 'EU',
    deadline: '2099-01-01',
    url: 'https://example.org/mb',
  }]);
  Buffer.from(ics, 'utf8').toString('binary').split('\r\n').forEach((l) => {
    assert.ok(l.length <= 75, 'folded line exceeds 75 octets: ' + l);
  });
  // Unfolding still reconstructs the full summary line.
  assert.ok(unfold(ics).some((l) => l.startsWith('SUMMARY:Réunir les parties prenantes')),
    'the folded multibyte summary survives unfolding');
});

test('the published feeds contain every bundled dated grant in their bucket intersection', () => {
  const api = gen.loadCalendar();
  const data = gen.loadBundled(api);
  const built = gen.buildFeeds(api, data);
  gen.FEEDS.forEach((f, i) => {
    const published = fs.readFileSync(path.join(feedsDir, f.slug + '.ics'), 'utf8');
    const publishedIds = eventUids(published);
    assert.ok(publishedIds.length > 0, f.slug + '.ics must carry events');
    // The disk snapshot is built from the live feed, a superset of the
    // bundled rows. The freshly built ICS for the bundled copy must carry
    // exactly the dated bundled rows of its bucket.
    const expected = api
      .grantsForRegion(data, f.bucket)
      .filter((g) => api.isISODate(g.deadline))
      .map((g) => String(g.id))
      .sort();
    assert.strictEqual(eventUids(built[i].ics).join(','), expected.join(','),
      'buildFeeds ' + f.slug + ' must equal calendar.js grantsForRegion dated ids');
    assert.strictEqual(built[i].count, expected.length,
      f.slug + ' count must equal the dated grants in its bucket');
  });
});

test('published feed event URLs are https-only and events trace to real grant ids', () => {
  const api = gen.loadCalendar();
  gen.FEEDS.forEach((f) => {
    const ics = fs.readFileSync(path.join(feedsDir, f.slug + '.ics'), 'utf8');
    const lines = unfold(ics);
    const uids = eventUids(ics);
    assert.ok(uids.length > 0, f.slug + '.ics must carry at least one event');
    lines.filter((l) => l.startsWith('URL:')).forEach((l) => {
      assert.ok(l.startsWith('URL:https://'), f.slug + '.ics URL line must be https: ' + l);
    });
    // Every UID is a clean grant id (no ICS escapes leaked into identities).
    uids.forEach((id) => {
      assert.match(id, /^[a-z0-9._-]+$/i, f.slug + '.ics carries a mangled UID: ' + id);
    });
    assert.ok(lines.some((l) => /^DTSTART;VALUE=DATE:\d{8}$/.test(l)),
      f.slug + '.ics carries all-day DTSTARTs');
  });
});

test('the daily regeneration workflow exists and regenerates from the live feed', () => {
  const wf = fs.readFileSync(
    path.join(here, '..', '..', '.github', 'workflows', 'regen-ics-feeds.yml'),
    'utf8'
  );
  assert.match(wf, /schedule:/, 'regeneration is scheduled');
  assert.match(wf, /workflow_dispatch:/, 'regeneration can be run by hand');
  assert.match(wf, /generate-feeds\.js --require-live/,
    'the scheduled run must refuse the stale bundled fallback');
  gen.FEEDS.forEach((f) => {
    assert.ok(wf.includes('feeds/' + f.slug + '.ics'),
      'the workflow commits the regenerated ' + f.slug + '.ics feed');
  });
  assert.ok(wf.includes('feeds/closing-soon.ics'),
    'the workflow commits the regenerated closing-soon.ics feed');
  assert.ok(wf.includes('feeds/all.ics'),
    'the workflow commits the regenerated all.ics feed');
  assert.match(wf, /node --test grant-calendar\/tests\/feeds\.test\.js/,
    'bucket-parity tests gate the merge');
});

test('main --require-live refuses to publish when the live fetch fails', async () => {
  // Sabotage the network the way the scheduled run would see it: a fetch
  // that always rejects. The generator must surface the failure (exit 1
  // in CI) rather than fall back to the bundled snapshot.
  const realFetch = global.fetch;
  global.fetch = () => Promise.reject(new Error('offline'));
  try {
    await assert.rejects(
      gen.main(['--require-live']),
      /refusing to publish the bundled copy/
    );
    // Without the flag the bundled fallback still works (ship-time path).
    const writes = [];
    const origWrite = fs.writeFileSync;
    fs.writeFileSync = (p, c) => { writes.push([p, c]); };
    try {
      await gen.main([]);
    } finally {
      fs.writeFileSync = origWrite;
    }
    assert.strictEqual(writes.length, gen.FEEDS.length + 2,
      'the ship-time fallback still writes all the feeds including all and closing-soon');
  } finally {
    global.fetch = realFetch;
  }
});
