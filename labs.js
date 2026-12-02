'use strict';
// Lists projects.json; every value is set with textContent, never as HTML.
fetch('projects.json').then((r) => r.json()).then((projects) => {
  const list = document.getElementById('list');
  list.textContent = '';
  if (!projects.length) { list.textContent = 'The first project is on its way.'; return; }
  for (const p of projects) {
    const card = document.createElement('article');
    card.className = 'card';
    const h = document.createElement('h3');
    const a = document.createElement('a');
    a.href = encodeURIComponent(p.slug) + '/';
    a.textContent = p.name;
    h.append(a);
    const s = document.createElement('p');
    s.textContent = p.summary + ' (' + p.status + ')';
    card.append(h, s);
    list.append(card);
  }
}).catch(() => { document.getElementById('list').textContent = 'Could not load projects.'; });
