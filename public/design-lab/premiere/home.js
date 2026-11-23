// Premiere: home page
(function () {
  const { M, esc, img, ic } = PM, KEYS = PM.KEYS;
  const $ = (s, r) => (r || document).querySelector(s);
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
  const KLBL = { tomatometer: 'Critic reviews', popcornmeter: 'Audience ratings', imdb: 'IMDb votes' };
  const state = { services: new Set(), genres: new Set(), langs: new Set(['en']), min: { tomatometer: 0, popcornmeter: 0, imdb: 0 }, sort: 'new' };

  const featured = PM.FEATURED.map((k) => M.services.find((s) => s.key === k)).filter(Boolean);
  const others = M.services.filter((s) => !PM.FEATURED.includes(s.key));
  const svcByKey = {};
  M.services.forEach((s) => (svcByKey[s.key] = s));

  const genreCount = {}, langCount = {};
  M.movies.forEach((m) => { m.genres.forEach((g) => (genreCount[g] = (genreCount[g] || 0) + 1)); langCount[m.language] = (langCount[m.language] || 0) + 1; });
  const langs = M.languages.slice().sort((a, b) => (a.code === 'en' ? -1 : b.code === 'en' ? 1 : (langCount[b.code] || 0) - (langCount[a.code] || 0) || b.count - a.count));
  const fmtMin = (k, v) => (k === 'imdb' ? v.toFixed(1) : v + '%') + '+';
  const kfmt = (n) => (n >= 1000 ? n / 1000 + 'K' : String(n));

  // ---------- shell ----------
  $('#top').innerHTML = PM.header();
  $('#foot').innerHTML = PM.footer();
  $('#railPrev').innerHTML = ic.left;
  $('#railNext').innerHTML = ic.right;
  const pop = document.createElement('div');
  pop.className = 'pop'; pop.id = 'pop'; pop.setAttribute('role', 'dialog');
  const shade = document.createElement('div');
  shade.className = 'shade';
  document.body.append(shade, pop);
  let open = null; // { name, btn }

  const same = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
  const langDefault = () => same(state.langs, new Set(['en']));
  const minsDefault = () => KEYS.every((k) => PM.mins[k] === PM.DEFAULT_MINS[k]);
  const scoresActive = () => KEYS.some((k) => state.min[k] > 0) || !minsDefault();
  const anyActive = () => state.services.size || state.genres.size || !langDefault() || scoresActive();

  // ---------- services strip ----------
  function renderStrip() {
    const extras = [...state.services].filter((k) => !PM.FEATURED.includes(k)).map((k) => svcByKey[k]).filter(Boolean);
    const cnt = (s) => M.movies.filter((m) => passes(m, { noSvc: true }) && m.services.some((x) => x.key === s.key)).length;
    const t = (s) => {
      const on = state.services.has(s.key), n = cnt(s);
      return `<button class="svc${on ? ' on' : ''}" data-svc="${s.key}" aria-pressed="${on}" title="${esc(s.name)}"><img src="${img('w92', s.logo)}" alt=""><span class="nm"><b>${esc(s.name)}</b><small>${n === 0 ? 'No movies' : n + (n === 1 ? ' movie' : ' movies')}</small></span><i class="tick">${ic.check}</i></button>`;
    };
    const st = $('#strip');
    st.className = 'strip' + (extras.length ? ' extra' : '') + (state.services.size ? ' has-sel' : '');
    st.style.setProperty('--x', extras.length);
    st.innerHTML = featured.concat(extras).map(t).join('') +
      `<button class="svc more-t${open && open.name === 'more' ? ' open' : ''}" data-menu="more" aria-haspopup="dialog" aria-expanded="${!!(open && open.name === 'more')}"><span class="plus">${ic.plus}</span><span class="nm"><b>More</b><small>${others.length} services</small></span></button>`;
    $('#svcHint').textContent = state.services.size ? `${state.services.size} selected · showing movies on any of them` : 'Tap the ones you pay for';
    $('#svcClear').hidden = !state.services.size;
    if (open && open.name === 'more') open.btn = $('.more-t');
  }
  $('#strip').addEventListener('click', (e) => {
    const b = e.target.closest('[data-svc]');
    if (b) { toggle(state.services, b.dataset.svc); update(true); }
  });
  $('#svcClear').addEventListener('click', () => { state.services.clear(); update(true); });

  // ---------- toolbar ----------
  function renderBar() {
    const gen = [...state.genres];
    const ln = [...state.langs].map(PM.lang);
    const sc = KEYS.filter((k) => state.min[k] > 0);
    const btn = (name, on, icon, label, val) =>
      `<button class="mb${on ? ' on' : ''}${open && open.name === name ? ' open' : ''}" data-menu="${name}" aria-haspopup="dialog" aria-expanded="${!!(open && open.name === name)}">${icon}<span class="l">${label}</span>${val || ''}${ic.chev}</button>`;
    const langLabel = ln.length > 2 ? ln[0] + ' +' + (ln.length - 1) : ln.join(', ');
    $('#menus').innerHTML =
      btn('genre', gen.length, ic.genre, 'Genre', gen.length ? `<span class="v">${gen.length === 1 ? esc(gen[0]) : gen.length + ' selected'}</span>` : '') +
      btn('language', !langDefault(), ic.globe, 'Language', `<span class="v">${esc(langLabel)}</span>`) +
      btn('scores', scoresActive(), ic.sliders, 'Scores', sc.length ? `<span class="v">${sc.map((k) => `<i>${PM.SC[k].icon(100)}${fmtMin(k, state.min[k])}</i>`).join('')}</span>` : !minsDefault() ? '<span class="v">custom</span>' : '') +
      '<span class="sepv"></span>' +
      btn('sort', false, ic.sort, 'Sort', `<span class="v">${SORTS.find((s) => s[0] === state.sort)[1]}</span>`) +
      `<button class="rbtn" id="resetBtn"${anyActive() ? '' : ' hidden'}>${ic.reset}<span>Reset</span></button>`;
    if (open && open.name !== 'more') open.btn = $(`.mb[data-menu="${open.name}"]`);
  }

  // ---------- popovers ----------
  const row = (attr, val, label, on, count, tag) => `<button class="crow${on ? ' on' : ''}" ${attr}="${esc(val)}" role="checkbox" aria-checked="${on}"><i class="box">${ic.check}</i><span>${esc(label)}</span>${tag ? `<em class="tg" style="font-style:normal">${tag}</em>` : ''}${count != null ? `<small>${count}</small>` : ''}</button>`;
  const head = (t, clearAttr, show) => `<div class="ph"><b>${t}</b>${show ? `<button class="txt" ${clearAttr}>Clear</button>` : '<span></span>'}</div>`;

  function content(name) {
    if (name === 'more') {
      return head('More services', 'data-clear="more"', [...state.services].some((k) => !PM.FEATURED.includes(k))) +
        `<div class="pb"><label class="psearch">${ic.search}<input type="search" id="svcq" placeholder="Search ${others.length} services" aria-label="Search services" autocomplete="off"></label><div class="tiles">${others.map((s) => {
          const on = state.services.has(s.key);
          return `<button class="stile${on ? ' on' : ''}" data-svc="${s.key}" data-name="${esc(s.name.toLowerCase())}" aria-pressed="${on}"><img src="${img('w92', s.logo)}" alt=""><span>${esc(s.name)}</span><i class="ck">${ic.check}</i></button>`;
        }).join('')}</div></div>`;
    }
    if (name === 'genre') {
      return head('Genre', 'data-clear="genre"', state.genres.size) +
        `<div class="pb"><div class="cols">${M.genres.map((g) => row('data-genre', g, g, state.genres.has(g), genreCount[g] || 0)).join('')}</div></div>`;
    }
    if (name === 'language') {
      return head('Original language', 'data-clear="language"', !langDefault()) +
        `<div class="pb"><p class="note">Only movies originally made in a ticked language are shown. English is on by default.</p><div class="cols one">${langs.map((l) => row('data-lang', l.code, PM.lang(l.code), state.langs.has(l.code), langCount[l.code] || 0, l.code === 'en' ? 'Default' : '')).join('')}</div></div>`;
    }
    if (name === 'scores') {
      return head('Minimum scores', 'data-clear="scores"', scoresActive()) +
        `<div class="pb">${KEYS.map((k) => {
          const sl = SLIDER[k], v = state.min[k], p = (v / sl.max) * 100;
          return `<div class="srow" data-k="${k}"><div class="sl"><span class="sn">${PM.SC[k].icon(100)}${PM.SC[k].label}</span><output class="${v ? 'set' : ''}">${v ? fmtMin(k, v) : 'Any'}</output></div><input type="range" min="0" max="${sl.max}" step="${sl.step}" value="${v}" style="--p:${p}%" aria-label="Minimum ${PM.SC[k].label}"></div>`;
        }).join('')}
        <div class="trust"><p><b>Only trust scores with at least</b><span>Thinner scores are dimmed, and skipped when filtering or sorting.</span></p>
        ${KEYS.map((k) => `<div class="mrow" data-mk="${k}"><span class="sn">${PM.SC[k].icon(100)}${KLBL[k]}</span><div class="seg" role="radiogroup" aria-label="${KLBL[k]} minimum">${MIN_OPTS[k].map((n) => `<button role="radio" aria-checked="${n === PM.mins[k]}" class="${n === PM.mins[k] ? 'on' : ''}" data-minv="${n}">${n === 0 ? 'Any' : kfmt(n)}</button>`).join('')}</div></div>`).join('')}
        </div></div>`;
    }
    if (name === 'sort') {
      return `<div class="pb sortlist" role="radiogroup">${SORTS.map(([k, l]) => `<button class="srt${state.sort === k ? ' on' : ''}" role="radio" aria-checked="${state.sort === k}" data-sort="${k}"><span>${l}</span>${state.sort === k ? ic.check : ''}</button>`).join('')}</div>`;
    }
    return '';
  }
  const widths = { more: 500, genre: 380, language: 320, scores: 420, sort: 240 };
  function renderPop(keepScroll) {
    if (!open) return;
    const old = keepScroll ? $('.pb', pop) : null, sc = old ? old.scrollTop : 0;
    const q = $('#svcq', pop) ? $('#svcq', pop).value : '';
    const n = current().length;
    pop.innerHTML = '<div class="grab"></div>' + content(open.name) + `<button class="sheet-done" data-close>Show ${n} ${n === 1 ? 'movie' : 'movies'}</button>`;
    const nq = $('#svcq', pop);
    if (nq && q) { nq.value = q; filterTiles(q); }
    if (sc) $('.pb', pop).scrollTop = sc;
    place();
  }
  function filterTiles(q) {
    q = q.trim().toLowerCase();
    pop.querySelectorAll('.stile').forEach((t) => (t.hidden = !!q && !t.dataset.name.includes(q)));
  }
  pop.addEventListener('input', (e) => { if (e.target.id === 'svcq') filterTiles(e.target.value); });
  function place() {
    if (!open || innerWidth <= 700) return;
    const r = open.btn.getBoundingClientRect();
    const w = Math.min(widths[open.name], innerWidth - 20);
    pop.style.width = w + 'px';
    pop.style.top = Math.round(r.bottom + 10) + 'px';
    pop.style.maxHeight = Math.max(260, innerHeight - r.bottom - 26) + 'px';
    pop.style.left = Math.round(Math.min(Math.max(10, r.left), innerWidth - w - 10)) + 'px';
  }
  function openMenu(name, btn) {
    if (open && open.name === name) return closeMenu();
    PM.hideTip();
    open = { name, btn };
    pop.classList.add('on'); shade.classList.add('on');
    document.body.classList.add('pop-open');
    renderBar(); renderStrip(); renderPop();
  }
  function closeMenu() {
    open = null;
    pop.classList.remove('on'); shade.classList.remove('on');
    document.body.classList.remove('pop-open');
    renderBar(); renderStrip();
  }
  document.addEventListener('click', (e) => {
    const mb = e.target.closest('[data-menu]');
    if (mb) return openMenu(mb.dataset.menu, mb);
    if (e.target.closest('[data-close]') || e.target === shade) return closeMenu();
    if (open && !e.composedPath().includes(pop)) closeMenu();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { const b = open.btn; closeMenu(); b && b.focus(); } });
  addEventListener('resize', () => open && renderPop(true));
  addEventListener('scroll', () => { if (open) place(); }, { passive: true });

  const toggle = (set, v) => (set.has(v) ? set.delete(v) : set.add(v));
  pop.addEventListener('click', (e) => {
    const t = e.target.closest('[data-svc],[data-genre],[data-lang],[data-sort],[data-clear],[data-minv]');
    if (!t) return;
    if (t.dataset.svc) toggle(state.services, t.dataset.svc);
    else if (t.dataset.genre) toggle(state.genres, t.dataset.genre);
    else if (t.dataset.lang) { toggle(state.langs, t.dataset.lang); if (!state.langs.size) state.langs.add(t.dataset.lang); }
    else if (t.dataset.sort) { state.sort = t.dataset.sort; closeMenu(); return update(); }
    else if (t.dataset.minv != null) PM.mins[t.closest('[data-mk]').dataset.mk] = Number(t.dataset.minv);
    else if (t.dataset.clear) {
      const c = t.dataset.clear;
      if (c === 'more') others.forEach((s) => state.services.delete(s.key));
      if (c === 'genre') state.genres.clear();
      if (c === 'language') state.langs = new Set(['en']);
      if (c === 'scores') { state.min = { tomatometer: 0, popcornmeter: 0, imdb: 0 }; Object.assign(PM.mins, PM.DEFAULT_MINS); }
    }
    update(true);
  });
  pop.addEventListener('input', (e) => {
    const r = e.target.closest('input[type=range]'); if (!r) return;
    const rw = r.closest('.srow'), k = rw.dataset.k, v = Number(r.value);
    state.min[k] = v;
    r.style.setProperty('--p', (v / SLIDER[k].max) * 100 + '%');
    const o = $('output', rw); o.textContent = v ? fmtMin(k, v) : 'Any'; o.classList.toggle('set', !!v);
    update(false, true);
  });
  document.addEventListener('click', (e) => { if (e.target.closest('#resetBtn,#gridReset')) resetAll(); });
  function resetAll() {
    state.services.clear(); state.genres.clear(); state.langs = new Set(['en']);
    state.min = { tomatometer: 0, popcornmeter: 0, imdb: 0 };
    Object.assign(PM.mins, PM.DEFAULT_MINS);
    update(true);
  }

  // ---------- filtering ----------
  function passes(m, o) {
    o = o || {};
    if (!o.noLang && !state.langs.has(m.language)) return false;
    if (!o.noSvc && state.services.size && !m.services.some((s) => state.services.has(s.key))) return false;
    if (state.genres.size && !m.genres.some((g) => state.genres.has(g))) return false;
    for (const k of KEYS) if (state.min[k] > 0 && !(PM.trusted(m, k) && m.scores[k] >= state.min[k])) return false;
    return true;
  }
  function sorted(list) {
    const a = list.slice(), t = (x, y) => x.title.localeCompare(y.title);
    const by = (k) => (x, y) => (PM.trusted(y, k) ? y.scores[k] : -1) - (PM.trusted(x, k) ? x.scores[k] : -1) || t(x, y);
    switch (state.sort) {
      case 'theatrical': return a.sort((x, y) => (y.theatrical || '').localeCompare(x.theatrical || '') || t(x, y));
      case 'az': return a.sort(t);
      case 'new': return a.sort((x, y) => y.home.localeCompare(x.home) || t(x, y));
      default: return a.sort(by(state.sort));
    }
  }
  const current = () => sorted(M.movies.filter((m) => passes(m)));
  const REFT = new Date(PM.REF + 'T12:00:00');
  const daysAgo = (m) => Math.round((REFT - new Date(m.home + 'T12:00:00')) / 864e5);
  const isNew = (m) => daysAgo(m) <= 7;

  // ---------- render ----------
  function railCard(m) {
    const lead = m.tagline ? `<p class="lead">${esc(m.tagline)}</p>` : `<p class="lead ov">${esc(m.overview)}</p>`;
    const svcs = PM.orderServices(m, state.services);
    const shown = svcs.slice(0, 3), rest = svcs.length - shown.length;
    const meta = [PM.runtime(m.runtime), m.genres.slice(0, 3).join(', ')].filter(Boolean).join(' · ');
    return `<a class="rc" href="detail.html?id=${m.id}" data-id="${m.id}" style="--tone:${PM.tone(m.id)}">
      <div class="bd"><img src="${img('w780', m.backdrop)}" alt="" loading="lazy" onload="this.classList.add('ld')">
        <span class="when">${ic.cal}${PM.date(m.home)}<em>${PM.ago(m.home)}</em></span>
        <span class="on-svc">${shown.map((s) => `<img class="lg" src="${img('w92', s.logo)}" alt="${esc(s.name)}" title="${esc(s.name)}">`).join('')}${rest ? `<span class="lg more" title="${esc(svcs.slice(3).map((s) => s.name).join(', '))}">+${rest}</span>` : ''}</span></div>
      <div class="bdy"><h3>${esc(m.title)}</h3>${lead}<p class="meta">${m.certification ? `<span class="cert">${esc(m.certification)}</span>` : ''}${esc(meta)}</p>
        <div class="scs">${PM.scoresHTML(m) || '<span class="noscore" style="margin:0">No scores yet</span>'}</div></div></a>`;
  }

  function update(rerenderPop, keepPop) {
    renderBar(); renderStrip();
    const list = current();
    const hidden = M.movies.filter((m) => passes(m, { noLang: true }) && !state.langs.has(m.language)).length;
    const n = `${list.length} ${list.length === 1 ? 'movie' : 'movies'}`;
    const hint = hidden ? `<button class="lnk" data-act="alllang">+${hidden} in other languages</button>` : '';
    $('#tbCount').innerHTML = `<b>${n}</b>${hint ? ' ' + hint : ''}`;

    // rail
    const rail = list.filter(isNew).sort((a, b) => b.home.localeCompare(a.home) || a.title.localeCompare(b.title));
    $('#railSec').hidden = !rail.length;
    if (rail.length) {
      const since = rail.reduce((a, m) => (m.home < a ? m.home : a), '9999');
      $('#railSub').innerHTML = `<b>${rail.length}</b> landed at home since ${PM.date(since)}`;
      $('#rail').innerHTML = rail.map(railCard).join('');
      railBtns();
    }

    // grid
    const dedupe = state.sort === 'new' && rail.length;
    const items = dedupe ? list.filter((m) => !isNew(m)) : list;
    $('#gridH').textContent = dedupe ? 'Earlier' : 'All at home';
    $('#gridSub').innerHTML = `<b>${items.length}</b> ${items.length === 1 ? 'movie' : 'movies'}${hint ? ' · ' + hint : ''}`;
    $('#gridHead').hidden = !items.length && !!list.length;
    const gr = $('#gridReset'); gr.hidden = !anyActive(); gr.innerHTML = `${ic.reset}<span>Reset</span>`;
    const grid = $('#grid');
    if (items.length) {
      grid.innerHTML = items.map((m) => PM.card(m, { sel: state.services, sort: state.sort })).join(''); $('#empty').hidden = true;
    } else {
      grid.innerHTML = '';
      const e = $('#empty');
      e.hidden = !!list.length;
      if (!list.length) {
        e.innerHTML = `<svg viewBox="0 0 64 48" width="64" height="48" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="6" y="6" width="52" height="36" rx="4"/><path d="M6 15h52M6 33h52M16 6v9M26 6v9M36 6v9M46 6v9M16 33v9M26 33v9M36 33v9M46 33v9" opacity=".55"/></svg>
          <h3>Nothing in the dark matches</h3>
          <p>${hidden ? `${hidden} ${hidden === 1 ? 'movie matches' : 'movies match'} if you include other original languages.` : 'No movie passes every filter at once. Loosen a score, or clear a genre.'}</p>
          <div class="e-act">${hidden ? '<button class="btn" data-act="alllang">Include all languages</button>' : ''}<button class="btn" data-act="reset">Reset filters</button></div>`;
      }
    }
    if (open && rerenderPop && !keepPop) renderPop(true);
    else if (open && keepPop) { const b = $('.sheet-done', pop); if (b) b.textContent = `Show ${list.length} ${list.length === 1 ? 'movie' : 'movies'}`; }
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'reset') resetAll();
    if (a.dataset.act === 'alllang') { M.languages.forEach((l) => state.langs.add(l.code)); update(true); }
  });

  // ---------- rail arrows ----------
  const railEl = $('#rail');
  function railBtns() {
    $('#railPrev').disabled = railEl.scrollLeft <= 4;
    $('#railNext').disabled = railEl.scrollLeft + railEl.clientWidth >= railEl.scrollWidth - 4;
  }
  const step = () => { const c = railEl.querySelector('.rc'); return c ? (c.offsetWidth + 18) * 2 : 600; };
  $('#railPrev').addEventListener('click', () => railEl.scrollBy({ left: -step(), behavior: 'smooth' }));
  $('#railNext').addEventListener('click', () => railEl.scrollBy({ left: step(), behavior: 'smooth' }));
  railEl.addEventListener('scroll', railBtns, { passive: true });
  const bleed = () => document.documentElement.style.setProperty('--bleed', $('main').getBoundingClientRect().left + 'px');
  bleed(); addEventListener('resize', () => { bleed(); railBtns(); });

  update();
  const h = location.hash.slice(1);
  if (['more', 'genre', 'language', 'scores', 'sort'].includes(h)) openMenu(h, $(`[data-menu="${h}"]`));
})();
