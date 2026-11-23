/* Swiss: At Home list */
(function () {
  const { D, IMG, esc, FEATURED, svcByKey, SC, fmtNum, dateParts, shortDate, hm, langName, trusted, scoreHTML, logos, icon, initTip } = SW;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const MOVIES = D.movies;

  const DEFAULTS = () => ({ svc: [], genre: [], lang: ['en'], tomato: 0, pop: 0, imdb: 0, minC: 20, minA: 500, minV: 1000, sort: 'home', view: 'grid' });
  let S = DEFAULTS();
  try { const saved = JSON.parse(sessionStorage.getItem('swiss-state') || 'null'); if (saved) S = Object.assign(DEFAULTS(), saved); } catch (e) {}
  const save = () => { try { sessionStorage.setItem('swiss-state', JSON.stringify(S)); } catch (e) {} };

  const STEPS = {
    tomato: [0, 60, 70, 80, 90], pop: [0, 60, 70, 80, 90], imdb: [0, 6, 7, 7.5, 8],
    minC: [0, 20, 50, 100, 200], minA: [0, 100, 500, 1000, 2500], minV: [0, 1000, 5000, 10000, 50000],
  };
  const SORTS = [
    ['home', 'Newest at home'], ['theatrical', 'Theatrical date'], ['tomato', 'Tomatometer'],
    ['pop', 'Popcornmeter'], ['imdb', 'IMDb'], ['az', 'A–Z'],
  ];
  const mins = () => S;

  // ---------- filtering ----------
  function passes(m, skip) {
    if (skip !== 'lang' && S.lang.length && !S.lang.includes(m.language)) return false;
    if (skip !== 'svc' && S.svc.length && !m.services.some((s) => S.svc.includes(s.key))) return false;
    if (skip !== 'genre' && S.genre.length && !m.genres.some((g) => S.genre.includes(g))) return false;
    for (const t of ['tomato', 'pop', 'imdb']) {
      if (S[t] > 0) { const v = trusted(m, t, S); if (v == null || v < S[t]) return false; }
    }
    return true;
  }
  const dateKey = (x) => x || '0000';
  function sorted(list) {
    const val = (m, t) => { const v = trusted(m, t, S); return v == null ? -1 : v; };
    const by = {
      home: (a, b) => dateKey(b.home).localeCompare(dateKey(a.home)),
      theatrical: (a, b) => dateKey(b.theatrical).localeCompare(dateKey(a.theatrical)),
      tomato: (a, b) => val(b, 'tomato') - val(a, 'tomato'),
      pop: (a, b) => val(b, 'pop') - val(a, 'pop'),
      imdb: (a, b) => val(b, 'imdb') - val(a, 'imdb'),
      az: (a, b) => a.title.localeCompare(b.title),
    }[S.sort];
    return list.slice().sort((a, b) => by(a, b) || dateKey(b.home).localeCompare(dateKey(a.home)));
  }

  // ---------- facet option data ----------
  const svcKeys = (() => {
    const present = {};
    MOVIES.forEach((m) => m.services.forEach((s) => (present[s.key] = true)));
    const feat = FEATURED.filter((k) => svcByKey[k]);
    const cnt = (k) => MOVIES.filter((m) => m.services.some((s) => s.key === k)).length;
    const rest = D.services.filter((s) => !feat.includes(s.key)).map((s) => s.key).sort((a, b) => cnt(b) - cnt(a));
    return { feat, rest };
  })();
  const langCodes = (() => {
    const c = {}; MOVIES.forEach((m) => (c[m.language] = (c[m.language] || 0) + 1));
    return Object.keys(c).sort((a, b) => (a === 'en' ? -1 : b === 'en' ? 1 : c[b] - c[a] || langName(a).localeCompare(langName(b))));
  })();

  // ---------- build menus (once) ----------
  const chk = (f, v, label, extra) => '<label class="opt"><input type="checkbox" data-f="' + f + '" value="' + esc(v) + '"><span class="box"><svg viewBox="0 0 12 12"><path d="M2.5 6.4 5 8.8 9.6 3.4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg></span>' + (extra || '') + '<span class="o-name">' + esc(label) + '</span><span class="o-n" data-n="' + f + ':' + esc(v) + '"></span></label>';
  const svcOpt = (k) => { const s = svcByKey[k]; return chk('svc', k, s.name, '<img class="o-logo" src="' + IMG + 'w92' + s.logo + '" alt="">'); };
  const head = (title, f) => '<div class="menu-h"><span class="menu-t">' + title + '</span><button class="clear" data-clear="' + f + '">Clear</button><button class="done">Done</button></div>';
  const seg = (k, label, fmt) => '<div class="srow"><div class="sl">' + label + '</div><div class="seg" role="group" aria-label="' + esc(label) + '">' + STEPS[k].map((v) => '<button data-seg="' + k + '" data-v="' + v + '">' + (v === 0 ? (k[0] === 'm' ? 'Off' : 'Any') : fmt(v)) + '</button>').join('') + '</div></div>';

  function buildMenus() {
    $('.menu-services').innerHTML = head('Streaming on', 'svc') +
      '<div class="menu-b"><p class="hint">Films on any of the selected services.</p><div class="list">' + svcKeys.feat.map(svcOpt).join('') + '</div>' +
      '<div class="sub">More services</div><div class="list">' + svcKeys.rest.map(svcOpt).join('') + '</div></div>';
    $('.menu-genres').innerHTML = head('Genre', 'genre') +
      '<div class="menu-b"><p class="hint">Films in any of the selected genres.</p><div class="list cols2">' + D.genres.map((g) => chk('genre', g, g)).join('') + '</div></div>';
    $('.menu-language').innerHTML = head('Original language', 'lang') +
      '<div class="menu-b"><p class="hint">English only until you add more.</p><div class="list">' + langCodes.map((c) => chk('lang', c, langName(c))).join('') + '</div></div>';
    $('.menu-scores').innerHTML = head('Minimum score', 'scores') +
      '<div class="menu-b">' +
      seg('tomato', 'Tomatometer', (v) => v + '+') + seg('pop', 'Popcornmeter', (v) => v + '+') + seg('imdb', 'IMDb', (v) => v + '+') +
      '<div class="sub">Only trust scores with at least</div>' +
      seg('minC', 'Critic reviews', (v) => fmtNum(v)) + seg('minA', 'Audience ratings', (v) => fmtNum(v)) + seg('minV', 'IMDb votes', (v) => fmtNum(v)) +
      '</div>';
    $('.menu-sort').innerHTML = head('Sort by', '') + '<div class="menu-b"><div class="list">' + SORTS.map(([k, l]) => '<button class="sopt" data-sort="' + k + '"><span class="dot"></span>' + l + '</button>').join('') + '</div></div>';
  }

  // ---------- sync UI to state ----------
  function sync() {
    $$('input[data-f]').forEach((i) => { i.checked = S[i.dataset.f].includes(i.value); });
    // facet counts
    const rows = { svc: 'svc', genre: 'genre', lang: 'lang' };
    const cache = {};
    $$('[data-n]').forEach((el) => {
      const [f, v] = el.dataset.n.split(':');
      const key = f + ':' + v; let n;
      const pool = MOVIES.filter((m) => passes(m, f));
      if (f === 'svc') n = pool.filter((m) => m.services.some((s) => s.key === v)).length;
      else if (f === 'genre') n = pool.filter((m) => m.genres.includes(v)).length;
      else n = pool.filter((m) => m.language === v).length;
      el.textContent = n; el.closest('.opt').classList.toggle('zero', n === 0 && !S[f].includes(v));
    });
    $$('[data-seg]').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.v === S[b.dataset.seg])));
    $$('[data-sort]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.sort === S.sort)));
    $('#sortLabel').textContent = SORTS.find((s) => s[0] === S.sort)[1];
    $$('.vb').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === S.view)));
    // toolbar counters
    const scoreN = ['tomato', 'pop', 'imdb'].filter((k) => S[k] > 0).length + (['minC', 'minA', 'minV'].some((k) => S[k] !== DEFAULTS()[k]) ? 1 : 0);
    const nn = { services: S.svc.length, genres: S.genre.length, language: S.lang.length === 1 && S.lang[0] === 'en' ? 0 : S.lang.length, scores: scoreN };
    $$('.dd[data-dd]').forEach((dd) => {
      const n = nn[dd.dataset.dd]; if (n === undefined) return;
      const el = $('.tb-n', dd); el.textContent = n ? n : '';
      $('.tb', dd).classList.toggle('has', !!n);
    });
    // language button shows the actual selection
    const lb = $('[data-dd="language"] .tb-l');
    lb.textContent = S.lang.length === 0 ? 'Any language' : S.lang.length === 1 ? langName(S.lang[0]) : 'Language';
    $('[data-dd="language"] .tb-n').textContent = S.lang.length > 1 ? S.lang.length : '';
  }

  // ---------- summary line ----------
  function chip(label, kind, val) {
    return '<span class="chip">' + label + '<button data-rm="' + kind + '" data-val="' + esc(val == null ? '' : val) + '" aria-label="Remove ' + esc(label.replace(/<[^>]+>/g, '')) + '">×</button></span>';
  }
  function renderSummary(visible) {
    const parts = [];
    if (S.lang.length === 0) parts.push('<span class="chip plain">Any language</span>');
    S.lang.forEach((c) => parts.push(chip('<em>Language</em> ' + esc(langName(c)), 'lang', c)));
    S.svc.forEach((k) => parts.push(chip(esc(svcByKey[k].name), 'svc', k)));
    S.genre.forEach((g) => parts.push(chip(esc(g), 'genre', g)));
    [['tomato', 'Tomatometer'], ['pop', 'Popcornmeter'], ['imdb', 'IMDb']].forEach(([k, l]) => { if (S[k] > 0) parts.push(chip('<em>' + l + '</em> ' + S[k] + '+', k, '')); });
    const dm = DEFAULTS();
    if (['minC', 'minA', 'minV'].some((k) => S[k] !== dm[k])) parts.push(chip('<em>Reviews</em> ' + fmtNum(S.minC) + ' · ' + fmtNum(S.minA) + ' · ' + fmtNum(S.minV), 'mins', ''));
    const hidden = S.lang.length ? MOVIES.filter((m) => passes(m, 'lang') && !S.lang.includes(m.language)).length : 0;
    const more = hidden ? '<button class="showmore" data-showall>' + hidden + ' non-English ' + (hidden === 1 ? 'film is' : 'films are') + ' hidden. Show</button>' : '';
    const nonDefault = JSON.stringify([S.svc, S.genre, S.lang, S.tomato, S.pop, S.imdb, S.minC, S.minA, S.minV]) !== JSON.stringify([[], [], ['en'], 0, 0, 0, 20, 500, 1000]);
    $('#summary').innerHTML = '<span class="s-l">Showing ' + visible + ' of ' + MOVIES.length + '</span><span class="chips">' + parts.join('') + '</span>' + more + (nonDefault ? '<button class="clearall" data-clearall>Reset</button>' : '');
  }

  // ---------- results ----------
  function cardHTML(m) {
    const p = dateParts(m.home);
    return '<a class="card" href="detail.html?id=' + m.id + '"><div class="poster">' +
      (m.poster ? '<img src="' + IMG + 'w342' + m.poster + '" alt="" loading="lazy">' : '') +
      '<div class="pscores">' + ['tomato', 'pop', 'imdb'].map((t) => scoreHTML(m, t, S)).join('') + '</div></div>' +
      '<div class="c-row"><span class="c-date"><b>' + p.day + '</b> ' + p.mon + '</span>' + logos(m, 3) + '</div>' +
      '<h3>' + esc(m.title) + '</h3><p class="c-sub">' + esc(m.genres.slice(0, 2).join(', ')) + '</p></a>';
  }
  function rowHTML(m) {
    const p = dateParts(m.home), th = dateParts(m.theatrical);
    const meta = [hm(m.runtime), m.certification, m.genres.slice(0, 3).join(', ')].filter(Boolean).join('  ·  ');
    return '<a class="row" href="detail.html?id=' + m.id + '">' +
      '<span class="r-date"><b>' + p.day + '</b><span>' + p.mon + '</span></span>' +
      '<span class="r-poster">' + (m.poster ? '<img src="' + IMG + 'w154' + m.poster + '" alt="" loading="lazy">' : '') + '</span>' +
      '<span class="r-title"><h3>' + esc(m.title) + '</h3><p>' + esc(meta) + '</p>' + (th ? '<p class="r-th">In theaters ' + th.mon + ' ' + th.day + '</p>' : '') + '</span>' +
      ['tomato', 'pop', 'imdb'].map((t) => '<span class="r-sc r-' + t + '">' + scoreHTML(m, t, S, true) + '</span>').join('') +
      '<span class="r-logos">' + logos(m, 4) + '</span></a>';
  }
  function emptyHTML() {
    const blockers = [];
    const test = (label, kind, val, mutate) => {
      const keep = JSON.stringify(S); const bak = JSON.parse(keep); mutate(); const n = MOVIES.filter((m) => passes(m)).length; S = bak;
      if (n) blockers.push('<button class="blocker" data-rm="' + kind + '" data-val="' + esc(val) + '"><b>' + n + '</b> ' + (n === 1 ? 'film' : 'films') + ' if you drop <u>' + esc(label) + '</u></button>');
    };
    S.lang.forEach((c) => test(langName(c), 'lang', c, () => (S.lang = S.lang.filter((x) => x !== c))));
    S.svc.forEach((k) => test(svcByKey[k].name, 'svc', k, () => (S.svc = S.svc.filter((x) => x !== k))));
    S.genre.forEach((g) => test(g, 'genre', g, () => (S.genre = S.genre.filter((x) => x !== g))));
    [['tomato', 'Tomatometer ' + S.tomato + '+'], ['pop', 'Popcornmeter ' + S.pop + '+'], ['imdb', 'IMDb ' + S.imdb + '+']].forEach(([k, l]) => { if (S[k] > 0) test(l, k, '', () => (S[k] = 0)); });
    return '<div class="empty"><h2>Nothing matches.</h2><p>Your filters rule out every film.</p><div class="blockers">' + blockers.join('') + '</div><button class="clearall solid" data-clearall>Reset all filters</button></div>';
  }
  function render() {
    const list = sorted(MOVIES.filter((m) => passes(m)));
    $('#count').textContent = list.length;
    $('#countLabel').innerHTML = (list.length === 1 ? 'film' : 'films') + ' you can watch at home tonight';
    const R = $('#results');
    R.className = 'results v-' + S.view;
    if (!list.length) R.innerHTML = emptyHTML();
    else if (S.view === 'grid') R.innerHTML = '<div class="grid">' + list.map(cardHTML).join('') + '</div>';
    else R.innerHTML = '<div class="lhead"><span>At home</span><span></span><span>Title</span><span>Tomato&shy;meter</span><span>Popcorn&shy;meter</span><span>IMDb</span><span>Watch on</span></div><div class="rows">' + list.map(rowHTML).join('') + '</div>';
    renderSummary(list.length);
    sync();
    save();
  }

  // ---------- events ----------
  function closeAll() {
    $$('.dd.open').forEach((d) => { d.classList.remove('open'); $('.tb', d).setAttribute('aria-expanded', 'false'); });
    document.body.classList.remove('menu-open');
  }
  function toggleDD(dd) {
    const was = dd.classList.contains('open');
    closeAll();
    if (!was) {
      dd.classList.add('open'); $('.tb', dd).setAttribute('aria-expanded', 'true');
      document.body.classList.add('menu-open');
      const menu = $('.menu', dd);
      // keep desktop menus inside the viewport
      menu.style.left = ''; menu.style.right = '';
      if (innerWidth > 720) { const r = menu.getBoundingClientRect(); if (r.right > innerWidth - 16) { menu.style.left = 'auto'; menu.style.right = '0'; } }
    }
  }
  const toggle = (arr, v) => (arr.includes(v) ? arr.filter((x) => x !== v) : arr.concat(v));

  document.addEventListener('click', (e) => {
    const t = e.target;
    const tb = t.closest('.tb'); if (tb) { toggleDD(tb.closest('.dd')); return; }
    if (t.closest('.done') || t.closest('#scrim')) { closeAll(); return; }
    if (!t.closest('.menu')) { if (!t.closest('[data-rm],[data-clearall],[data-showall]')) closeAll(); }
    const seg = t.closest('[data-seg]'); if (seg) { S[seg.dataset.seg] = +seg.dataset.v; render(); return; }
    const so = t.closest('[data-sort]'); if (so) { S.sort = so.dataset.sort; render(); closeAll(); return; }
    const vb = t.closest('.vb'); if (vb) { S.view = vb.dataset.view; render(); return; }
    const cl = t.closest('[data-clear]');
    if (cl) {
      const f = cl.dataset.clear;
      if (f === 'scores') { S.tomato = S.pop = S.imdb = 0; S.minC = 20; S.minA = 500; S.minV = 1000; }
      else if (f === 'lang') S.lang = ['en']; else if (f) S[f] = [];
      render(); return;
    }
    const rm = t.closest('[data-rm]');
    if (rm) {
      const k = rm.dataset.rm, v = rm.dataset.val;
      if (k === 'svc' || k === 'genre' || k === 'lang') S[k] = S[k].filter((x) => x !== v);
      else if (k === 'mins') { S.minC = 20; S.minA = 500; S.minV = 1000; }
      else S[k] = 0;
      render(); return;
    }
    if (t.closest('[data-showall]')) { S.lang = []; render(); return; }
    if (t.closest('[data-clearall]')) { const v = S.view; S = DEFAULTS(); S.view = v; render(); return; }
  });
  document.addEventListener('change', (e) => {
    const i = e.target.closest('input[data-f]'); if (!i) return;
    S[i.dataset.f] = toggle(S[i.dataset.f], i.value); render();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAll(); });

  // ---------- init ----------
  buildMenus();
  $$('[data-ic]').forEach((el) => { const t = el.dataset.ic; el.innerHTML = icon(t, 90); });
  initTip();
  render();
})();
