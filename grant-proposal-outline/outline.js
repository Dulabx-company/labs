'use strict';
// Grant Proposal Outline generator.
// Takes a funder call (a public call from GrantScout, or pasted text) and
// produces: a sectioned outline with suggested word counts, a required-evidence
// checklist, and an evaluation-criteria mapping. No API, no build, no tracking.

// 1) Outline template — a standard grant-proposal structure. Word counts are a
//    generic starting point, not a funder rule.
const OUTLINE = [
  ['Executive summary', '150–300', 'One-paragraph pitch: the problem, your solution, the ask, and the impact a funder should remember.'],
  ['Problem / need statement', '250–400', 'Define the problem with evidence and state who is affected.'],
  ['Proposed solution / project description', '500–800', 'What you will do, and what makes it innovative or different.'],
  ['Objectives & outcomes', '200–350', 'Specific, measurable objectives and the outcomes each delivers.'],
  ['Methodology / work plan', '400–700', 'How the work is done: approach, milestones and timeline.'],
  ['Impact & evaluation plan', '250–400', 'How you will measure impact: indicators, baselines and success criteria.'],
  ['Budget & cost narrative', '300–500', 'Costs mapped to activities; use the funder\u2019s budget template if one exists.'],
  ['Team & qualifications', '200–400', 'Relevant experience, track record and any partner organisations.'],
  ['Sustainability / viability', '150–300', 'How the work or impact continues beyond the award.'],
];

// 2) Evidence rules — keyword -> evidence item. Items matched by a keyword in the
//    call text are shown with the keyword; the ALWAYS items are always listed.
const EVIDENCE = [
  [['registration', 'incorporat', 'legal', 'tax'], 'Proof of registration / incorporation and tax status'],
  [['audited', 'audit', 'financial statement', 'financials', 'account'], 'Recent financial statements or audited accounts'],
  [['budget', 'cost', 'line item', 'spend'], 'Detailed budget / cost breakdown (often in the funder\u2019s template)'],
  [['match', 'co-fund', 'cofund', 'own contribution'], 'Evidence of matching or co-funding / own contribution'],
  [['cv', 'experience', 'track record', 'competenc', 'capability'], 'Team CVs and relevant track record'],
  [['letter', 'support', 'partn', 'mo u', 'commitment letter'], 'Letters of support / partnership or MOU documents'],
  [['sustain', 'long-term', 'long term', 'viab'], 'Sustainability or long-term viability plan'],
  [['governance', 'board', 'accountable', 'reporting'], 'Governance / board or reporting structure'],
  [['ethics', 'consent', 'human subject', 'data protection', 'gdpr'], 'Ethics approval, consent forms or data-protection plan'],
  [['compliance', 'regulat', 'permit', 'licence', 'license'], 'Relevant licences, permits or compliance statements'],
  [['work plan', 'milestone', 'timescale', 'gantt'], 'Work plan / milestone schedule'],
  [['impact', 'outcome', 'benefit'], 'Baseline data or prior results that evidence impact'],
];
const ALWAYS_EVIDENCE = [
  'Completed official application form',
  'Signed undertaking / declaration by the applicant',
  'Proof of eligibility (e.g. registration, sector, location) per the call',
];

// 3) Criteria rules — keyword -> (criterion, where to answer it).
const CRITERIA = [
  [['innovat', 'novel'], ['Novelty / innovation', 'Proposed solution']],
  [['impact', 'outcome', 'benefit'], ['Impact & outcomes', 'Objectives & impact plan']],
  [['feasib', 'work plan', 'method', 'approach', 'risk'], ['Feasibility', 'Methodology / work plan']],
  [['budget', 'value for money', 'cost', 'financial'], ['Financial feasibility / value for money', 'Budget & cost narrative']],
  [['sustain', 'viab'], ['Sustainability', 'Sustainability']],
  [['capac', 'competenc', 'track record', 'governance', 'experience'], ['Applicant capacity', 'Team & qualifications']],
  [['align', 'strategic', 'national', 'vision'], ['Strategic alignment', 'Problem / need & objectives']],
  [['scalab', 'replicat', 'diffusion', 'beyond'], ['Scalability', 'Impact & evaluation; sustainability']],
  [['partner', 'collaborat'], ['Partnerships / collaboration', 'Team & qualifications']],
  [['compliance', 'regulat'], ['Compliance / regulatory fit', 'Methodology; supporting evidence']],
];

const $ = (id) => document.getElementById(id);
const CALLS = window.PROP_OUTLINE_CALLS || [];

// populate the call picker
const callSel = $('call');
for (const c of CALLS) {
  const o = document.createElement('option');
  o.value = c.id;
  o.textContent = `${c.funder} — ${c.title} (${c.region}, ${c.deadline})`;
  callSel.appendChild(o);
}

function callText(c) {
  return [c.title, c.funder, c.region, 'Deadline: ' + c.deadline, (c.sectors || []).join(', '), c.summary || ''].join('\n');
}

callSel.addEventListener('change', () => {
  const c = CALLS.find((x) => x.id === callSel.value);
  const cap = $('caption');
  if (!c) { cap.hidden = true; return; }
  $('caltext').value = callText(c);
  cap.textContent = '';
  cap.children = [];              // emulate DOM textContent = '' clearing child nodes
  const intro = document.createElement('span');
  intro.textContent = 'Working from the public call: ' + c.title + ' — ' + c.funder +
    ', deadline ' + c.deadline + '. ';
  const a = document.createElement('a');
  a.href = safeLink(c.url);
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = 'Official call page';
  cap.append(intro, a);
  cap.hidden = false;
});

// Links come from public call data, so only http(s) URLs may become an href.
function safeLink(v) {
  const s = String(v || '').trim();
  const m = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(s);
  if (m && m[1].toLowerCase() !== 'http' && m[1].toLowerCase() !== 'https') return '';
  return s;
}

function has(text, keys) {
  return keys.find((k) => text.includes(k));
}

function generate() {
  const text = ($('caltext').value || '').toLowerCase();
  // outline is always the full template
  const ol = $('outline');
  ol.textContent = '';
  for (const [name, wc, guide] of OUTLINE) {
    const div = document.createElement('div');
    div.className = 'sec';
    const h = document.createElement('h3');
    h.textContent = name;
    const wcspan = document.createElement('span');
    wcspan.className = 'wc';
    wcspan.textContent = ' ' + wc + ' words';
    h.appendChild(wcspan);
    const p = document.createElement('p');
    p.textContent = guide;
    div.appendChild(h);
    div.appendChild(p);
    ol.appendChild(div);
  }
  // evidence: always-required + keyword-matched
  const ev = $('evidence');
  ev.textContent = '';
  const addLi = (txt, why, isAlways) => {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = txt;
    if (isAlways) {
      const badge = document.createElement('span');
      badge.className = 'always';
      badge.textContent = ' always';
      li.appendChild(badge);
      li.appendChild(span);
    } else {
      li.appendChild(span);
      const whyEl = document.createElement('div');
      whyEl.className = 'why';
      whyEl.textContent = why ? 'matched by \u201C' + why + '\u201D' : '';
      li.appendChild(whyEl);
    }
    ev.appendChild(li);
  };
  for (const a of ALWAYS_EVIDENCE) addLi(a, null, true);
  for (const [keys, item] of EVIDENCE) {
    const hit = has(text, keys);
    if (hit) addLi(item, hit, false);
  }
  // criteria mapping
  const crit = $('criteria');
  crit.textContent = '';
  let critCount = 0;
  for (const [keys, [name, where]] of CRITERIA) {
    const hit = has(text, keys);
    if (!hit) continue;
    critCount++;
    const tr = document.createElement('tr');
    const c1 = document.createElement('td'); c1.textContent = name;
    const c2 = document.createElement('td'); c2.textContent = where;
    const c3 = document.createElement('td'); c3.textContent = '\u201C' + hit + '\u201D';
    tr.append(c1, c2, c3);
    crit.appendChild(tr);
  }
  $('critnote').hidden = critCount > 0;
  $('results').hidden = false;
  $('copy').hidden = false;
  $('print').hidden = false;
}

$('print').addEventListener('click', () => window.print());

function outlineMarkdown() {
  const lines = ['# Grant proposal outline', ''];
  for (const [name, wc, guide] of OUTLINE) {
    lines.push('## ' + name + ' (' + wc + ' words)', guide, '');
  }
  lines.push('## Required evidence & attachments', '');
  for (const a of ALWAYS_EVIDENCE) lines.push('- [ ] ' + a + ' (always)');
  const text = ($('caltext').value || '').toLowerCase();
  for (const [keys, item] of EVIDENCE) {
    const hit = has(text, keys);
    if (hit) lines.push('- [ ] ' + item + ' (matched by \u201C' + hit + '\u201D)');
  }
  lines.push('## Evaluation criteria mapping', '');
  for (const [keys, [name, where]] of CRITERIA) {
    const hit = has(text, keys);
    if (hit) lines.push('- ' + name + ' \u2192 ' + where + ' (matched by \u201C' + hit + '\u201D)');
  }
  return lines.join('\n');
}

$('generate').addEventListener('click', generate);
$('copy').addEventListener('click', () => {
  navigator.clipboard.writeText(outlineMarkdown())
    .then(() => { $('copy').textContent = 'Copied \u2713'; setTimeout(() => { $('copy').textContent = 'Copy outline as Markdown'; }, 1500); })
    .catch(() => { window.prompt('Copy the outline below:', outlineMarkdown()); });
});
