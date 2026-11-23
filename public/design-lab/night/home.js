// Night: home page
(function () {
  const { M, esc, img, ic } = NT;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const KEYS = ['tomatometer', 'popcornmeter', 'imdb'];
  const SORTS = [
    ['new', 'Newest at home'],
    ['theatrical', 'Theatrical date'],
    ['tomatometer', 'Tomatometer'],
    ['popcornmeter', 'Popcornmeter'],
    ['imdb', 'IMDb rating'],
    ['az', 'A to Z'],
  ];
  const MIN_OPTS = { tomatometer: [0, 10, 20, 50, 100], popcornmeter: [0, 100, 250, 500, 1000, 2500], imdb: [0, 500, 1000, 5000, 10000] };
  const SLIDER = { tomatometer: { max: 95, step: 5 }, popcornmeter: { max: 95, step: 5 }, imdb: { max: 9, step: 0.5 } };
  const state = { services: new Set(), genres: new Set(), langs: new Set(['en']), min: { tomatometer: 0, popcornmeter: 0, imdb: 0 }, sort: 'new' };

  const featured = NT.FEATURED.map((k) => M.services.find((s) => s.key === k)).filter(Boolean);
  const others = M.services.filter((s) => !NT.FEATURED.includes(s.key));
  const svcByKey = {};
  M.services.forEach((s) => (svcByKey[s.key] = s));

  const genreCount = {}, langCount = {};
  M.movies.forEach((m) => { m.genres.forEach((g) => (genreCount[g] = (genreCount[g] || 0) + 1)); langCount[m.language] = (langCount[m.language] || 0) + 1; });
  const langs = M.languages.slice().sort((a, b) => (a.code === 'en' ? -1 : b.code === 'en' ? 1 : (langCount[b.code] || 0) - (langCount[a.code] || 0) || b.count - a.count));

  // ---------- shell ----------
  $('#bar').innerHTML = `
    <div class="bar-in">
      ${NT.header()}
      <div class="mwrap">
        <div class="menus" id="menus" role="toolbar" aria-label="Filters and sort"></div>
        <div class="bar-end"><span class="bcount" id="bcount"></span><button class="reset" id="resetBtn" hidden>${ic.reset}<span>Reset</span></button></div>
      </div>
    </div>`;
  const pop = document.createElement('div');
  pop.className = 'pop'; pop.id = 'pop'; pop.setAttribute('role', 'dialog');
  const shade = document.createElement('div');
  shade.className = 'shade';
  document.body.append(shade, pop);
  let open = null; // { name, btn }

  const same = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
  const langDefault = () => same(state.langs, new Set(['en']));
  const minsDefault = () => KEYS.every((k) => NT.mins[k] === NT.DEFAULT_MINS[k]);
  const scoresActive = () => KEYS.some((k) => state.min[k] > 0) || !minsDefault();
  const anyActive = () => state.services.size || state.genres.size || !langDefault() || scoresActive();
  const fmtMin = (k, v) => (k === 'imdb' ? v.toFixed(1) : v + '%') + '+';

  // ---------- bar ----------
  function chev() { return ic.chev; }
  function renderBar() {
    const sv = [...state.services].map((k) => svcByKey[k]).filter(Boolean);
    const gen = [...state.genres];
    const ln = [...state.langs].map(NT.lang);
    const sc = KEYS.filter((k) => state.min[k] > 0);
    const btn = (name, cls, label, val) =>
      `<button class="mb${cls ? ' ' + cls : ''}${open && open.name === name ? ' open' : ''}" data-menu="${name}" aria-haspopup="dialog" aria-expanded="${!!(open && open.name === name)}"><span class="l">${label}</span>${val || ''}${chev()}</button>`;
    $('#menus').innerHTML =
      btn('services', sv.length ? 'on' : '', 'Services', sv.length ? `<span class="v stack">${sv.slice(0, 3).map((s) => `<img src="${img('w92', s.logo)}" alt="${esc(s.name)}">`).join('')}${sv.length > 3 ? `<em>+${sv.length - 3}</em>` : ''}</span>` : '') +
      btn('genre', gen.length ? 'on' : '', 'Genre', gen.length ? `<span class="v">${gen.length === 1 ? esc(gen[0]) : gen.length}</span>` : '') +
      btn('language', langDefault() ? '' : 'on', 'Language', `<span class="v${langDefault() ? ' dflt' : ''}">${esc(ln.length > 2 ? ln[0] + ' +' + (ln.length - 1) : ln.join(', '))}</span>`) +
      btn('scores', scoresActive() ? 'on' : '', 'Scores', sc.length ? `<span class="v ic">${sc.map((k) => `<i>${NT.SC[k].icon(100)}${fmtMin(k, state.min[k])}</i>`).join('')}</span>` : !minsDefault() ? '<span class="v">custom</span>' : '') +
      '<span class="sep"></span>' +
      btn('sort', '', 'Sort', `<span class="v dflt">${SORTS.find((s) => s[0] === state.sort)[1]}</span>`);
    $('#resetBtn').hidden = !anyActive();
    if (open) open.btn = $(`.mb[data-menu="${open.name}"]`);
  }

  // ---------- popovers ----------
  const tile = (s, big) => {
    const on = state.services.has(s.key);
    return `<button class="stile${big ? ' big' : ''}${on ? ' on' : ''}" data-svc="${s.key}" aria-pressed="${on}"><img src="${img('w92', s.logo)}" alt=""><span>${esc(s.name)}</span><i class="ck">${ic.check}</i></button>`;
  };
  const row = (attr, val, label, on, count) => `<button class="crow${on ? ' on' : ''}" ${attr}="${esc(val)}" role="checkbox" aria-checked="${on}"><i class="box">${ic.check}</i><span>${esc(label)}</span>${count != null ? `<small>${count}</small>` : ''}</button>`;
  const head = (t, clearAttr, show) => `<div class="ph"><b>${t}</b>${show ? `<button class="txt" ${clearAttr}>Clear</button>` : '<span></span>'}</div>`;

  function content(name) {
    if (name === 'services') {
      return head('My services', 'data-clear="services"', state.services.size) +
        `<div class="pb"><div class="tiles">${featured.map((s) => tile(s, true)).join('')}</div><p class="sm">More services</p><div class="tiles2">${others.map((s) => tile(s)).join('')}</div></div>`;
    }
    if (name === 'genre') {
      return head('Genre', 'data-clear="genre"', state.genres.size) +
        `<div class="pb"><div class="cols">${NT.M.genres.map((g) => row('data-genre', g, g, state.genres.has(g), genreCount[g] || 0)).join('')}</div></div>`;
    }
    if (name === 'language') {
      return head('Original language', 'data-clear="language"', !langDefault()) +
        `<div class="pb"><p class="note">Only movies originally made in a ticked language are shown. English is the default.</p><div class="cols one">${langs.map((l) => row('data-lang', l.code, NT.lang(l.code), state.langs.has(l.code), langCount[l.code] || 0)).join('')}</div></div>`;
    }
    if (name === 'scores') {
      return head('Minimum scores', 'data-clear="scores"', scoresActive()) +
        `<div class="pb">${KEYS.map((k) => {
          const sl = SLIDER[k], v = state.min[k], p = (v / sl.max) * 100;
          return `<div class="srow" data-k="${k}"><div class="sl"><span class="sn">${NT.SC[k].icon(100)}<b>${NT.SC[k].label}</b></span><output>${v ? fmtMin(k, v) : 'Any'}</output></div><input type="range" min="0" max="${sl.max}" step="${sl.step}" value="${v}" style="--p:${p}%" aria-label="Minimum ${NT.SC[k].label}"></div>`;
        }).join('')}
        <div class="trust"><p><b>Only trust scores with at least</b><span>Thinner scores are dimmed and skipped when filtering or sorting.</span></p>
        <div class="mins">${KEYS.map((k) => `<label><span class="sn">${NT.SC[k].icon(100)}${{ tomatometer: 'critic reviews', popcornmeter: 'audience ratings', imdb: 'IMDb votes' }[k]}</span><span class="sel"><select data-min="${k}">${MIN_OPTS[k].map((n) => `<option value="${n}"${n === NT.mins[k] ? ' selected' : ''}>${n === 0 ? 'No minimum' : NT.num(n)}</option>`).join('')}</select>${ic.chev}</span></label>`).join('')}</div></div></div>`;
    }
    if (name === 'sort') {
      return `<div class="pb sortlist" role="radiogroup">${SORTS.map(([k, l]) => `<button class="srt${state.sort === k ? ' on' : ''}" role="radio" aria-checked="${state.sort === k}" data-sort="${k}"><span>${l}</span>${state.sort === k ? ic.check : ''}</button>`).join('')}</div>`;
    }
    return '';
  }
  const widths = { services: 440, genre: 360, language: 300, scores: 400, sort: 230 };
  function renderPop(keepScroll) {
    if (!open) return;
    const sc = keepScroll ? $('.pb', pop) && $('.pb', pop).scrollTop : 0;
    pop.innerHTML = content(open.name) + `<button class="sheet-done" data-close>Show ${current().length} ${current().length === 1 ? 'movie' : 'movies'}</button>`;
    if (sc) $('.pb', pop).scrollTop = sc;
    place();
  }
  function place() {
    if (!open) return;
    const r = open.btn.getBoundingClientRect();
    const w = Math.min(widths[open.name], innerWidth - 20);
    pop.style.width = w + 'px';
    pop.style.top = Math.round(r.bottom + 8) + 'px';
    pop.style.left = Math.round(Math.min(Math.max(10, r.left), innerWidth - w - 10)) + 'px';
  }
  function openMenu(name, btn) {
    if (open && open.name === name) return closeMenu();
    NT.hideTip();
    open = { name, btn };
    pop.classList.add('on'); shade.classList.add('on');
    document.body.classList.add('pop-open');
    renderBar(); renderPop();
  }
  function closeMenu() {
    open = null;
    pop.classList.remove('on'); shade.classList.remove('on');
    document.body.classList.remove('pop-open');
    renderBar();
  }
  document.addEventListener('click', (e) => {
    const mb = e.target.closest('.mb');
    if (mb) return openMenu(mb.dataset.menu, mb);
    if (e.target.closest('[data-close]') || e.target === shade) return closeMenu();
    if (open && !e.composedPath().includes(pop)) closeMenu();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { const b = open.btn; closeMenu(); b.focus(); } });
  addEventListener('resize', () => open && renderPop(true));
  addEventListener('scroll', () => { if (open && innerWidth > 700) place(); }, { passive: true });

  const toggle = (set, v) => (set.has(v) ? set.delete(v) : set.add(v));
  pop.addEventListener('click', (e) => {
    const t = e.target.closest('[data-svc],[data-genre],[data-lang],[data-sort],[data-clear]');
    if (!t) return;
    if (t.dataset.svc) toggle(state.services, t.dataset.svc);
    else if (t.dataset.genre) toggle(state.genres, t.dataset.genre);
    else if (t.dataset.lang) { toggle(state.langs, t.dataset.lang); if (!state.langs.size) state.langs.add(t.dataset.lang); }
    else if (t.dataset.sort) { state.sort = t.dataset.sort; update(); return closeMenu(); }
    else if (t.dataset.clear) {
      const c = t.dataset.clear;
      if (c === 'services') state.services.clear();
      if (c === 'genre') state.genres.clear();
      if (c === 'language') state.langs = new Set(['en']);
      if (c === 'scores') { state.min = { tomatometer: 0, popcornmeter: 0, imdb: 0 }; Object.assign(NT.mins, NT.DEFAULT_MINS); }
    }
    update(true);
  });
  pop.addEventListener('input', (e) => {
    const r = e.target.closest('input[type=range]'); if (!r) return;
    const row = r.closest('.srow'), k = row.dataset.k, v = Number(r.value);
    state.min[k] = v;
    r.style.setProperty('--p', (v / SLIDER[k].max) * 100 + '%');
    $('output', row).textContent = v ? fmtMin(k, v) : 'Any';
    update(false, true);
  });
  pop.addEventListener('change', (e) => {
    const s = e.target.closest('select[data-min]'); if (!s) return;
    NT.mins[s.dataset.min] = Number(s.value); update(true);
  });
  $('#resetBtn').addEventListener('click', resetAll);
  function resetAll() {
    state.services.clear(); state.genres.clear(); state.langs = new Set(['en']);
    state.min = { tomatometer: 0, popcornmeter: 0, imdb: 0 };
    Object.assign(NT.mins, NT.DEFAULT_MINS);
    update(true);
  }

  // ---------- filtering ----------
  function passes(m, skipLang) {
    if (!skipLang && !state.langs.has(m.language)) return false;
    if (state.services.size && !m.services.some((s) => state.services.has(s.key))) return false;
    if (state.genres.size && !m.genres.some((g) => state.genres.has(g))) return false;
    for (const k of KEYS) if (state.min[k] > 0 && !(NT.trusted(m, k) && m.scores[k] >= state.min[k])) return false;
    return true;
  }
  function sorted(list) {
    const a = list.slice(), t = (x, y) => x.title.localeCompare(y.title);
    const by = (k) => (x, y) => (NT.trusted(y, k) ? y.scores[k] : -1) - (NT.trusted(x, k) ? x.scores[k] : -1) || t(x, y);
    switch (state.sort) {
      case 'theatrical': return a.sort((x, y) => (y.theatrical || '').localeCompare(x.theatrical || '') || t(x, y));
      case 'az': return a.sort(t);
      case 'new': return a.sort((x, y) => y.home.localeCompare(x.home) || t(x, y));
      default: return a.sort(by(state.sort));
    }
  }
  const current = () => sorted(M.movies.filter((m) => passes(m)));

  // ---------- render ----------
  function tile2(m) {
    const d = state.sort === 'theatrical' ? (m.theatrical ? 'Theaters ' + NT.date(m.theatrical) : 'Streaming only') : NT.date(m.home);
    const sc = KEYS.map((k) => NT.scoreHTML(m, k).replace('class="sc ', `class="sc${state.sort === k ? ' key' : ''} `)).join('');
    return `<a class="t" href="detail.html?id=${m.id}" data-id="${m.id}" style="--tone:${NT.tone(m.id)};--tm:${NT.toneM(m.id)}">
      <div class="p"><img src="${img('w342', m.poster)}" alt="${esc(m.title)} poster" loading="lazy" decoding="async" onload="this.classList.add('ld')"><div class="ov">${sc || '<span class="noscore">No scores yet</span>'}</div></div>
      <div class="cap"><h3>${esc(m.title)}</h3><div class="row"><span class="dt">${d}</span><span class="svcs">${NT.servicesHTML(m, state.services, 4)}</span></div></div></a>`;
  }
  const REFT = new Date(NT.REF + 'T12:00:00');
  function bucket(m) {
    const d = new Date(m.home + 'T12:00:00'), days = Math.round((REFT - d) / 864e5);
    if (days <= 7) return 'New this week';
    if (d.getFullYear() === REFT.getFullYear() && d.getMonth() === REFT.getMonth()) return 'Earlier in ' + d.toLocaleDateString('en-US', { month: 'long' });
    return d.toLocaleDateString('en-US', { month: 'long', year: d.getFullYear() === REFT.getFullYear() ? undefined : 'numeric' });
  }

  function update(rerenderPop, keepPop) {
    renderBar();
    const list = current();
    const hidden = M.movies.filter((m) => passes(m, true) && !state.langs.has(m.language)).length;
    const n = `${list.length} ${list.length === 1 ? 'movie' : 'movies'}`;
    $('#bcount').textContent = n;
    $('#mcount').textContent = n;
    $('#mhint').innerHTML = hidden ? `<button class="lnk" data-act="alllang">+${hidden} in other languages</button>` : '';
    $('#mreset').hidden = !anyActive();

    const grid = $('#grid');
    if (list.length) {
      let html = '';
      list.forEach((m) => {
        html += tile2(m);
      });
      grid.innerHTML = html; $('#empty').hidden = true;
    } else {
      grid.innerHTML = ''; const e = $('#empty'); e.hidden = false;
      e.innerHTML = `<svg viewBox="0 0 64 48" width="64" height="48" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="6" y="6" width="52" height="36" rx="4"/><path d="M6 15h52M6 33h52M16 6v9M26 6v9M36 6v9M46 6v9M16 33v9M26 33v9M36 33v9M46 33v9" opacity=".55"/></svg>
        <h3>Nothing in the dark matches</h3>
        <p>${hidden ? `${hidden} ${hidden === 1 ? 'movie matches' : 'movies match'} if you include other original languages.` : 'No movie passes every filter at once. Loosen a score, or clear a genre.'}</p>
        <div class="e-act">${hidden ? '<button class="b2" data-act="alllang">Include all languages</button>' : ''}<button class="b2 ghost" data-act="reset">Reset filters</button></div>`;
    }
    if (open && rerenderPop && !keepPop) renderPop(true);
    else if (open && keepPop) { const b = $('.sheet-done', pop); if (b) b.textContent = `Show ${list.length} ${list.length === 1 ? 'movie' : 'movies'}`; }
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'reset') resetAll();
    if (a.dataset.act === 'alllang') { M.languages.forEach((l) => state.langs.add(l.code)); update(true); }
  });
  $('#mreset').addEventListener('click', resetAll);

  // brand dot picks up the colour of the poster under the pointer
  $('#grid').addEventListener('mouseover', (e) => { const t = e.target.closest('.t'); if (t) NT.live(t.style.getPropertyValue('--tone')); });
  $('#grid').addEventListener('mouseleave', () => NT.live(''));

  $('#page').insertAdjacentHTML('beforeend', NT.footer());
  update();
  const h = location.hash.slice(1);
  if (['services', 'genre', 'language', 'scores', 'sort'].includes(h)) openMenu(h, $(`.mb[data-menu="${h}"]`));
})();
