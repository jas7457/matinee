// Daylight: home page
(function () {
  const { M, esc, img, ic, KEYS } = NT;
  const $ = (s, r) => (r || document).querySelector(s);
  const SORTS = [
    ['new', 'Newest at home', 'Most recent arrivals first'],
    ['theatrical', 'Theatrical date', 'By cinema release'],
    ['tomatometer', 'Tomatometer', 'Critics, best first'],
    ['popcornmeter', 'Popcornmeter', 'Audience, best first'],
    ['imdb', 'IMDb rating', 'Highest rated first'],
    ['az', 'A to Z', 'Alphabetical'],
  ];
  const SORT_NOTE = { new: 'Newest at home first', theatrical: 'Latest theatrical release first', tomatometer: 'Best Tomatometer first, thin scores last', popcornmeter: 'Best Popcornmeter first, thin scores last', imdb: 'Highest IMDb rating first, thin scores last', az: 'A to Z' };
  const TRUST_OPTS = { tomatometer: [0, 10, 20, 50, 100], popcornmeter: [0, 100, 250, 500, 1000], imdb: [0, 500, 1000, 5000, 10000] };
  const TRUST_LBL = { tomatometer: 'Critic reviews', popcornmeter: 'Audience ratings', imdb: 'IMDb votes' };
  const SLIDER = { tomatometer: { max: 95, step: 5 }, popcornmeter: { max: 95, step: 5 }, imdb: { max: 9, step: 0.5 } };
  const state = { services: new Set(), genres: new Set(), langs: new Set(['en']), min: { tomatometer: 0, popcornmeter: 0, imdb: 0 }, sort: 'new' };
  let advOpen = false;

  const featured = NT.FEATURED.map((k) => M.services.find((s) => s.key === k)).filter(Boolean);
  const others = M.services.filter((s) => !NT.FEATURED.includes(s.key));
  const svcByKey = {};
  M.services.forEach((s) => (svcByKey[s.key] = s));
  const langCount = {};
  M.movies.forEach((m) => (langCount[m.language] = (langCount[m.language] || 0) + 1));
  const langs = M.languages.slice().sort((a, b) => (a.code === 'en' ? -1 : b.code === 'en' ? 1 : (langCount[b.code] || 0) - (langCount[a.code] || 0) || b.count - a.count));
  const ALL = M.languages.map((l) => l.code);

  // ---------- shell ----------
  $('#top').innerHTML = NT.header();
  $('#rl').innerHTML = ic.left; $('#rr').innerHTML = ic.right;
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
  const kfmt = (n) => (n >= 1000 ? (n / 1000) + 'K' : String(n));

  // ---------- filtering ----------
  function passes(m, skip) {
    skip = skip || '';
    if (!skip.includes('lang') && !state.langs.has(m.language)) return false;
    if (!skip.includes('svc') && state.services.size && !m.services.some((s) => state.services.has(s.key))) return false;
    if (!skip.includes('genre') && state.genres.size && !m.genres.some((g) => state.genres.has(g))) return false;
    if (!skip.includes('scores')) for (const k of KEYS) if (state.min[k] > 0 && !(NT.trusted(m, k) && m.scores[k] >= state.min[k])) return false;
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

  // ---------- services strip ----------
  const tile = (s, cls) => {
    const on = state.services.has(s.key);
    const n = M.movies.filter((m) => passes(m, 'svc') && m.services.some((x) => x.key === s.key)).length;
    return `<button class="tile${cls ? ' ' + cls : ''}${on ? ' on' : ''}${n === 0 ? ' zero' : ''}" data-svc="${s.key}" aria-pressed="${on}"><img class="tl" src="${img('w154', s.logo)}" alt=""><span class="tn"><b>${esc(s.name)}</b><small>${n} ${n === 1 ? 'movie' : 'movies'}</small></span><i class="ck">${ic.check}</i></button>`;
  };
  function renderTiles() {
    const extra = [...state.services].map((k) => svcByKey[k]).filter((s) => s && !NT.FEATURED.includes(s.key));
    $('#tiles').innerHTML =
      featured.map((s) => tile(s)).join('') +
      `<button class="tile more${open && open.name === 'more' ? ' open' : ''}" data-menu="more" aria-haspopup="dialog" aria-expanded="${!!(open && open.name === 'more')}"><span class="tl">${ic.grid}</span><span class="tn"><b>More</b><small>${others.length} services</small></span></button>` +
      extra.map((s) => tile(s, 'xtra')).join('');
    $('#svcClear').hidden = !state.services.size;
    if (open && open.name === 'more') open.btn = $('.tile.more');
  }

  // ---------- toolbar ----------
  function renderBar(list) {
    const gen = [...state.genres];
    const ln = [...state.langs].map(NT.lang);
    const sc = KEYS.filter((k) => state.min[k] > 0);
    const isOpen = (n) => open && open.name === n;
    const btn = (name, ci, label, cls, val, last) =>
      `<button class="ctl${cls ? ' ' + cls : ''}${isOpen(name) ? ' open' : ''}${last ? ' last' : ''}" data-menu="${name}" aria-haspopup="dialog" aria-expanded="${isOpen(name)}"><span class="ci">${ci}</span><span class="lb">${label}</span>${val}<span class="cv">${ic.chev}</span></button>`;
    let langVal = ln.length === ALL.length ? 'All languages' : ln.length > 2 ? ln[0] + ' +' + (ln.length - 1) : ln.join(', ');
    const n = list.length;
    $('#tb').innerHTML =
      btn('genre', ic.genre, 'Genre', gen.length ? 'act' : '', `<span class="vl">${gen.length ? esc(gen.length === 1 ? gen[0] : gen[0] + ' +' + (gen.length - 1)) : 'All'}</span>`) +
      btn('language', ic.globe, 'Language', langDefault() ? '' : 'act', `<span class="vl${langDefault() ? ' ink' : ''}">${esc(langVal)}</span>`) +
      btn('scores', ic.sliders, 'Scores', scoresActive() ? 'act' : '',
        sc.length ? `<span class="vl">${sc.map((k) => `<i>${NT.SC[k].icon(100)}${fmtMin(k, state.min[k])}</i>`).join('')}</span>` : `<span class="vl">${minsDefault() ? 'Any' : 'Custom trust'}</span>`) +
      `<div class="meta"><span class="cnt"><b>${n}</b> ${n === 1 ? 'movie' : 'movies'}</span><button class="rst" id="rst"${anyActive() ? '' : ' hidden'}>${ic.reset}Reset</button></div>` +
      btn('sort', ic.sort, 'Sort', '', `<span class="vl ink">${SORTS.find((s) => s[0] === state.sort)[1]}</span>`, true);
    if (open && open.name !== 'more') open.btn = $(`.ctl[data-menu="${open.name}"]`);
  }

  // ---------- popovers ----------
  const row = (attr, val, label, on, count, extra) => `<button class="crow${on ? ' on' : ''}${count === 0 ? ' zero' : ''}" ${attr}="${esc(val)}" role="checkbox" aria-checked="${on}"><i class="box">${ic.check}</i><span>${esc(label)}</span>${extra || ''}${count != null ? `<small>${count}</small>` : ''}</button>`;
  const head = (t, clear, show) => `<div class="ph"><b>${t}</b>${show ? `<button class="txt" data-clear="${clear}">Clear</button>` : '<span></span>'}</div>`;

  function hist(k, pool) {
    const sl = SLIDER[k], n = Math.round(sl.max / sl.step), bins = new Array(n).fill(0);
    pool.forEach((m) => { if (NT.trusted(m, k)) bins[Math.min(n - 1, Math.floor(m.scores[k] / sl.step + 1e-9))]++; });
    const mx = Math.max(1, ...bins);
    return bins.map((c, i) => `<i data-b="${i}" class="${c ? '' : 'e'}${i * sl.step >= state.min[k] && c ? ' on' : ''}" style="height:${c ? Math.max(12, Math.round((c / mx) * 100)) : 8}%"></i>`).join('');
  }

  function content(name) {
    if (name === 'more') {
      const cnt = (s) => M.movies.filter((m) => passes(m, 'svc') && m.services.some((x) => x.key === s.key)).length;
      return head('More services', 'services', state.services.size) +
        `<div class="pb"><p class="note">Everything else that carries a 2026 movie right now.</p><div class="cols">${others.slice().sort((a, b) => cnt(b) - cnt(a)).map((s) => {
          const on = state.services.has(s.key), n = cnt(s);
          return `<button class="crow${on ? ' on' : ''}${n === 0 ? ' zero' : ''}" data-svc="${s.key}" role="checkbox" aria-checked="${on}"><i class="box">${ic.check}</i><img class="lg" src="${img('w92', s.logo)}" alt=""><span>${esc(s.name)}</span><small>${n}</small></button>`;
        }).join('')}</div></div>`;
    }
    if (name === 'genre') {
      const gc = (g) => M.movies.filter((m) => passes(m, 'genre') && m.genres.includes(g)).length;
      return head('Genre', 'genre', state.genres.size) +
        `<div class="pb"><div class="cols">${M.genres.map((g) => row('data-genre', g, g, state.genres.has(g), gc(g))).join('')}</div></div>`;
    }
    if (name === 'language') {
      const lc = (c) => M.movies.filter((m) => passes(m, 'lang') && m.language === c).length;
      const mode = langDefault() ? 'en' : state.langs.size === ALL.length ? 'all' : 'custom';
      return head('Original language', 'language', !langDefault()) +
        `<div class="pb"><div class="seg" role="group" aria-label="Language mode"><button data-mode="en" class="${mode === 'en' ? 'on' : ''}">English only</button><button data-mode="all" class="${mode === 'all' ? 'on' : ''}">All languages</button>${mode === 'custom' ? '<button class="on" data-mode="custom">Custom</button>' : ''}</div>
        <p class="note" style="margin:12px 0 6px">Movies are matched by the language they were originally made in.</p>
        <div class="cols one">${langs.map((l) => row('data-lang', l.code, NT.lang(l.code), state.langs.has(l.code), lc(l.code), l.code === 'en' ? '<em>Default</em>' : '')).join('')}</div></div>`;
    }
    if (name === 'scores') {
      const pool = M.movies.filter((m) => passes(m, 'scores'));
      const trustTxt = `Critics ${kfmt(NT.mins.tomatometer)} · Audience ${kfmt(NT.mins.popcornmeter)} · IMDb ${kfmt(NT.mins.imdb)}`;
      return head('Minimum scores', 'scores', scoresActive()) +
        `<div class="pb">${KEYS.map((k) => {
          const sl = SLIDER[k], v = state.min[k];
          return `<div class="srow" data-k="${k}"><div class="sl"><span class="sn">${NT.SC[k].icon(100)}${NT.SC[k].label}</span><output class="out${v ? ' set' : ''}">${v ? fmtMin(k, v) : 'Any'}</output></div>
            <div class="hist">${hist(k, pool)}</div>
            <input type="range" min="0" max="${sl.max}" step="${sl.step}" value="${v}" style="--f:${v / sl.max}" aria-label="Minimum ${NT.SC[k].label}">
</div>`;
        }).join('')}
        <div class="adv${advOpen ? ' open' : ''}"><button data-adv aria-expanded="${advOpen}"><span><b>Only trust scores with enough reviews</b><small>${trustTxt}${minsDefault() ? ' (default)' : ''}</small></span><span class="cv">${ic.chev}</span></button>
        <div class="abody"><p>A score with fewer reviews than this is dimmed, and ignored when filtering and sorting.</p>
        ${KEYS.map((k) => `<div class="mrow"><span class="sn">${NT.SC[k].icon(100)}${TRUST_LBL[k]}</span><div class="seg" data-trust="${k}">${TRUST_OPTS[k].map((n) => `<button data-n="${n}" class="${NT.mins[k] === n ? 'on' : ''}">${n === 0 ? 'Any' : kfmt(n)}</button>`).join('')}</div></div>`).join('')}</div></div></div>`;
    }
    if (name === 'sort') {
      const ico = { new: ic.tv, theatrical: ic.ticket, az: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17.5 6.5 7l3.5 10.5M4.2 14h4.6M14 7h6l-6 10.5h6"/></svg>', tomatometer: NT.SC.tomatometer.icon(100), popcornmeter: NT.SC.popcornmeter.icon(100), imdb: NT.SC.imdb.icon() };
      return `<div class="ph"><b>Sort by</b><span></span></div><div class="sortlist" role="radiogroup">${SORTS.map(([k, l, d]) => `<button class="srt${state.sort === k ? ' on' : ''}" role="radio" aria-checked="${state.sort === k}" data-sort="${k}"><span class="ico"><i class="sico">${ico[k] || ''}</i><span class="sd">${l}<small>${d}</small></span></span>${state.sort === k ? ic.check : ''}</button>`).join('')}</div>`;
    }
    return '';
  }
  const widths = { more: 480, genre: 400, language: 360, scores: 440, sort: 320 };
  function renderPop(keepScroll) {
    if (!open) return;
    const b = $('.pb', pop), sc = keepScroll && b ? b.scrollTop : 0;
    const n = current().length;
    pop.innerHTML = `<div class="grab"></div>` + content(open.name) + `<button class="sheet-done" data-close>Show ${n} ${n === 1 ? 'movie' : 'movies'}</button>`;
    const nb = $('.pb', pop);
    if (sc && nb) nb.scrollTop = sc;
    place();
  }
  function place() {
    if (!open || !open.btn) return;
    const r = open.btn.getBoundingClientRect();
    const w = Math.min(widths[open.name], innerWidth - 20);
    pop.style.width = w + 'px';
    pop.style.top = Math.round(r.bottom + 10) + 'px';
    let left = open.name === 'sort' || open.name === 'more' ? r.right - w : r.left;
    pop.style.left = Math.round(Math.min(Math.max(10, left), innerWidth - w - 10)) + 'px';
    pop.style.transformOrigin = open.name === 'sort' || open.name === 'more' ? 'top right' : 'top left';
    pop.style.maxHeight = Math.max(260, innerHeight - r.bottom - 24) + 'px';
  }
  function openMenu(name, btn) {
    if (open && open.name === name) return closeMenu();
    NT.hideTip();
    open = { name, btn };
    pop.classList.add('on'); shade.classList.add('on');
    document.body.classList.add('pop-open');
    renderTiles(); renderBar(current()); renderPop();
  }
  function closeMenu() {
    open = null;
    pop.classList.remove('on'); shade.classList.remove('on');
    document.body.classList.remove('pop-open');
    renderTiles(); renderBar(current());
  }
  document.addEventListener('click', (e) => {
    const mb = e.target.closest('[data-menu]');
    if (mb) return openMenu(mb.dataset.menu, mb);
    if (e.target.closest('[data-close]') || e.target === shade) return closeMenu();
    if (open && !e.composedPath().includes(pop)) closeMenu();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { const b = open.btn; closeMenu(); b && b.focus(); } });
  addEventListener('resize', () => open && renderPop(true));
  addEventListener('scroll', () => { if (open && innerWidth > 760) place(); }, { passive: true });

  const toggle = (set, v) => (set.has(v) ? set.delete(v) : set.add(v));
  function setSvc(k) { toggle(state.services, k); update(true); }
  $('#tiles').addEventListener('click', (e) => { const t = e.target.closest('[data-svc]'); if (t) setSvc(t.dataset.svc); });
  $('#svcClear').addEventListener('click', () => { state.services.clear(); update(true); });

  pop.addEventListener('click', (e) => {
    const adv = e.target.closest('[data-adv]');
    if (adv) { advOpen = !advOpen; return renderPop(true); }
    const tr = e.target.closest('[data-trust] button');
    if (tr) { NT.mins[tr.parentNode.dataset.trust] = Number(tr.dataset.n); return update(true); }
    const md = e.target.closest('[data-mode]');
    if (md) { if (md.dataset.mode === 'en') state.langs = new Set(['en']); else if (md.dataset.mode === 'all') state.langs = new Set(ALL); return update(true); }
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
    const rw = r.closest('.srow'), k = rw.dataset.k, v = Number(r.value), sl = SLIDER[k];
    state.min[k] = v;
    r.style.setProperty('--f', v / sl.max);
    const o = rw.querySelector('output'); o.textContent = v ? fmtMin(k, v) : 'Any'; o.classList.toggle('set', !!v);
    rw.querySelectorAll('.hist i').forEach((b) => b.classList.toggle('on', !b.classList.contains('e') && Number(b.dataset.b) * sl.step >= v));
    update(false, true);
  });
  function resetAll() {
    state.services.clear(); state.genres.clear(); state.langs = new Set(['en']);
    state.min = { tomatometer: 0, popcornmeter: 0, imdb: 0 };
    Object.assign(NT.mins, NT.DEFAULT_MINS);
    update(true);
  }
  $('#tb').addEventListener('click', (e) => { if (e.target.closest('#rst')) { e.stopPropagation(); resetAll(); } });

  // ---------- render ----------
  const dateOf = (m) => (state.sort === 'theatrical' ? (m.theatrical ? 'Theaters ' + NT.date(m.theatrical) : 'Streaming only') : NT.date(m.home));
  function poster(m) {
    return `<a class="t" href="detail.html?id=${m.id}">
      <div class="p"><img src="${img('w342', m.poster)}" alt="${esc(m.title)} poster" loading="lazy" decoding="async" onload="this.classList.add('ld')"><div class="ov">${NT.scoresHTML(m) || '<span class="noscore">No scores yet</span>'}</div></div>
      <div class="cap"><h3>${esc(m.title)}</h3><div class="row"><span class="dt">${dateOf(m)}</span><span class="svcs">${NT.servicesHTML(m, state.services, 4)}</span></div></div></a>`;
  }
  function railCard(m) {
    const meta = [m.certification, NT.runtime(m.runtime), m.genres.slice(0, 2).join(', ')].filter(Boolean).join(' · ');
    return `<a class="rc" href="detail.html?id=${m.id}">
      <div class="rimg"><img src="${img('w780', m.backdrop)}" alt="" loading="lazy" onload="this.classList.add('ld')"><span class="rdate">${NT.date(m.home)}</span><div class="ov">${NT.scoresHTML(m) || '<span class="noscore">No scores yet</span>'}</div></div>
      <div class="rcap"><div class="r1"><h3>${esc(m.title)}</h3><span class="svcs">${NT.servicesHTML(m, state.services, 3)}</span></div><p class="rmeta">${esc(meta)}</p><p class="rdesc">${esc(m.tagline ? m.tagline + ' ' : '')}${esc(m.overview)}</p></div></a>`;
  }
  const REFT = new Date(NT.REF + 'T12:00:00');
  const weekAgo = new Date(REFT - 7 * 864e5).toISOString().slice(0, 10);

  function update(rerenderPop, keepPop) {
    const list = current();
    renderTiles(); renderBar(list);
    const hidden = M.movies.filter((m) => passes(m, 'lang') && !state.langs.has(m.language)).length;
    $('#gn').textContent = list.length;
    $('#gsub').textContent = SORT_NOTE[state.sort];
    $('#ghint').innerHTML = hidden ? `<button class="link" data-act="alllang">+${hidden} in other languages</button>` : '';

    const wk = M.movies.filter((m) => passes(m) && m.home >= weekAgo).sort((a, b) => b.home.localeCompare(a.home) || a.title.localeCompare(b.title));
    $('#railsec').hidden = !wk.length;
    if (wk.length) {
      $('#railsub').textContent = `Landed at home since ${NT.date(weekAgo)}`;
      $('#rail').innerHTML = wk.map(railCard).join('');
      railArrows();
    }

    const grid = $('#grid');
    if (list.length) {
      grid.innerHTML = list.map(poster).join(''); $('#empty').hidden = true;
    } else {
      grid.innerHTML = ''; const e = $('#empty'); e.hidden = false;
      e.innerHTML = `<svg viewBox="0 0 64 48" width="64" height="48" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="6" y="6" width="52" height="36" rx="4"/><path d="M6 15h52M6 33h52M16 6v9M26 6v9M36 6v9M46 6v9M16 33v9M26 33v9M36 33v9M46 33v9" opacity=".55"/></svg>
        <h3>Nothing matches all of that</h3>
        <p>${hidden ? `${hidden} ${hidden === 1 ? 'movie matches' : 'movies match'} if you include other original languages.` : 'No movie passes every filter at once. Loosen a score, or clear a genre or service.'}</p>
        <div class="e-act">${hidden ? '<button class="btn ink" data-act="alllang">Include all languages</button>' : ''}<button class="btn" data-act="reset">Reset filters</button></div>`;
    }
    if (open && rerenderPop && !keepPop) renderPop(true);
    else if (open && keepPop) { const b = $('.sheet-done', pop); if (b) b.textContent = `Show ${list.length} ${list.length === 1 ? 'movie' : 'movies'}`; }
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'reset') resetAll();
    if (a.dataset.act === 'alllang') { state.langs = new Set(ALL); update(true); }
  });

  // rail arrows
  const rail = $('#rail');
  function railArrows() {
    $('#rl').disabled = rail.scrollLeft < 4;
    $('#rr').disabled = rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 4;
  }
  rail.addEventListener('scroll', railArrows, { passive: true });
  addEventListener('resize', railArrows);
  const step = () => (rail.querySelector('.rc') ? rail.querySelector('.rc').offsetWidth + 18 : 400);
  $('#rl').addEventListener('click', () => rail.scrollBy({ left: -step() * 2, behavior: 'smooth' }));
  $('#rr').addEventListener('click', () => rail.scrollBy({ left: step() * 2, behavior: 'smooth' }));

  // sticky toolbar state
  new IntersectionObserver(([en]) => $('#tbw').classList.toggle('stuck', !en.isIntersecting && en.boundingClientRect.top < 0), { threshold: 0 }).observe($('#sentinel'));

  document.body.insertAdjacentHTML('beforeend', NT.footer());
  update();
  let h = location.hash.slice(1);
  if (h === 'scores-adv') { advOpen = true; h = 'scores'; }
  if (h === 'more') openMenu('more', $('.tile.more'));
  else if (['genre', 'language', 'scores', 'sort'].includes(h)) openMenu(h, $(`.ctl[data-menu="${h}"]`));
})();
