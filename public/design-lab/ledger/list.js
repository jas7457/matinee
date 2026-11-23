/* Ledger: At Home list */
(function () {
  const { D, IMG, esc, FEATURED, svcByKey, SC, fmtNum, dateParts, shortDate, hm, langName, trusted, scoreHTML, logos, icon, initTip } = LG;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const MOVIES = D.movies;
  const TOTAL = MOVIES.length;

  const DEFAULTS = () => ({ svc: [], genre: [], lang: ['en'], tomato: 0, pop: 0, imdb: 0, minC: 20, minA: 500, minV: 1000, q: '', sort: 'home', dir: 'desc', open: { svc: true, genre: true, lang: true, scores: true, adv: false }, moreSvc: false, moreGenre: false });
  let S = DEFAULTS();
  try { const saved = JSON.parse(sessionStorage.getItem('ledger-state') || 'null'); if (saved) S = Object.assign(DEFAULTS(), saved); } catch (e) {}
  const save = () => { try { sessionStorage.setItem('ledger-state', JSON.stringify(S)); } catch (e) {} };

  const MINSTEPS = { minC: [0, 10, 20, 50, 100, 200, 300], minA: [0, 50, 100, 250, 500, 1000, 2500, 5000], minV: [0, 100, 500, 1000, 5000, 10000, 50000, 100000] };
  const MINLABEL = { minC: 'Critic reviews', minA: 'Audience ratings', minV: 'IMDb votes' };
  const SORTS = [['home', 'desc', 'Newest at home'], ['theatrical', 'desc', 'Theatrical date'], ['tomato', 'desc', 'Tomatometer'], ['pop', 'desc', 'Popcornmeter'], ['imdb', 'desc', 'IMDb'], ['title', 'asc', 'A–Z']];
  const COLS = [
    { k: 'thumb', label: '' },
    { k: 'title', label: 'Title', sort: true, dir: 'asc' },
    { k: 'home', label: 'At home', sort: true, dir: 'desc' },
    { k: 'theatrical', label: 'Theatrical', sort: true, dir: 'desc' },
    { k: 'tomato', label: 'Critics', sort: true, dir: 'desc', ic: 'tomato' },
    { k: 'pop', label: 'Audience', sort: true, dir: 'desc', ic: 'pop' },
    { k: 'imdb', label: 'IMDb', sort: true, dir: 'desc', ic: 'imdb' },
    { k: 'watch', label: 'Watch on' },
  ];

  // ---------- filtering ----------
  function passes(m, skip) {
    if (skip !== 'lang' && S.lang.length && !S.lang.includes(m.language)) return false;
    if (skip !== 'svc' && S.svc.length && !m.services.some((s) => S.svc.includes(s.key))) return false;
    if (skip !== 'genre' && S.genre.length && !m.genres.some((g) => S.genre.includes(g))) return false;
    for (const t of ['tomato', 'pop', 'imdb']) {
      if (S[t] > 0) { const v = trusted(m, t, S); if (v == null || v < S[t]) return false; }
    }
    if (skip !== 'q' && S.q && !m.title.toLowerCase().includes(S.q.toLowerCase())) return false;
    return true;
  }
  function sorted(list) {
    const dir = S.dir === 'asc' ? 1 : -1;
    const get = {
      home: (m) => m.home, theatrical: (m) => m.theatrical, title: (m) => m.title.toLowerCase(),
      tomato: (m) => trusted(m, 'tomato', S), pop: (m) => trusted(m, 'pop', S), imdb: (m) => trusted(m, 'imdb', S),
    }[S.sort];
    return list.slice().sort((a, b) => {
      const x = get(a), y = get(b);
      if (x == null && y == null) return (b.home || '').localeCompare(a.home || '');
      if (x == null) return 1; if (y == null) return -1;
      const c = typeof x === 'string' ? x.localeCompare(y) : x - y;
      return c * dir || (b.home || '').localeCompare(a.home || '');
    });
  }

  // ---------- sidebar ----------
  const feat = FEATURED.filter((k) => svcByKey[k]);
  const cntSvc = (k) => MOVIES.filter((m) => m.services.some((s) => s.key === k)).length;
  const restSvc = D.services.filter((s) => !feat.includes(s.key)).map((s) => s.key).sort((a, b) => cntSvc(b) - cntSvc(a));
  const genreOrder = D.genres.slice().sort((a, b) => MOVIES.filter((m) => m.genres.includes(b)).length - MOVIES.filter((m) => m.genres.includes(a)).length);
  const langCodes = (() => {
    const c = {}; MOVIES.forEach((m) => (c[m.language] = (c[m.language] || 0) + 1));
    return Object.keys(c).sort((a, b) => (a === 'en' ? -1 : b === 'en' ? 1 : c[b] - c[a]));
  })();
  const CHECK = '<svg viewBox="0 0 12 12"><path d="M2.4 6.3 5 8.9 9.7 3.3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const chk = (f, v, label, pre) => '<label class="chk" data-row="' + f + ':' + esc(v) + '"><input type="checkbox" data-f="' + f + '" value="' + esc(v) + '"><span class="bx">' + CHECK + '</span>' + (pre || '') + '<span class="nm">' + esc(label) + '</span><span class="n" data-n="' + f + ':' + esc(v) + '"></span></label>';
  const svcRow = (k) => chk('svc', k, svcByKey[k].name, '<img class="lg" src="' + IMG + 'w92' + svcByKey[k].logo + '" alt="">');
  const sec = (id, title, body, extra) => '<details class="sec" data-sec="' + id + '"' + (S.open[id] ? ' open' : '') + '><summary><span class="st">' + title + '</span><span class="sbadge" data-badge="' + id + '"></span><svg class="chev" viewBox="0 0 12 12"><path d="m3 4.5 3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></summary><div class="sbody">' + body + '</div></details>';
  const slider = (k, label, ic, max, step) => '<div class="sl"><div class="sl-h"><span class="ic">' + icon(ic, 90) + '</span><span class="sl-l">' + label + '</span><output data-out="' + k + '"></output></div><input type="range" min="0" max="' + max + '" step="' + step + '" data-k="' + k + '" aria-label="Minimum ' + label + '"></div>';
  const mslider = (k) => '<div class="sl"><div class="sl-h"><span class="sl-l">' + MINLABEL[k] + '</span><output data-out="' + k + '"></output></div><input type="range" min="0" max="' + (MINSTEPS[k].length - 1) + '" step="1" data-k="' + k + '" aria-label="Minimum ' + MINLABEL[k] + '"></div>';

  function buildSidebar() {
    $('#fScroll').innerHTML =
      sec('svc', 'Services', '<div class="list">' + feat.map(svcRow).join('') + '</div><div class="list more" id="svcMore" ' + (S.moreSvc ? '' : 'hidden') + '>' + restSvc.map(svcRow).join('') + '</div><button class="toggle" data-more="moreSvc">' + (S.moreSvc ? 'Fewer services' : 'Show ' + restSvc.length + ' more') + '</button>') +
      sec('genre', 'Genres', '<div class="list">' + genreOrder.slice(0, 7).map((g) => chk('genre', g, g)).join('') + '</div><div class="list more" ' + (S.moreGenre ? '' : 'hidden') + '>' + genreOrder.slice(7).map((g) => chk('genre', g, g)).join('') + '</div><button class="toggle" data-more="moreGenre">' + (S.moreGenre ? 'Fewer genres' : 'Show ' + (genreOrder.length - 7) + ' more') + '</button>') +
      sec('lang', 'Original language', '<div class="list">' + langCodes.map((c) => chk('lang', c, langName(c))).join('') + '</div><p class="note">English only by default. Add a language to include its films.</p>') +
      sec('scores', 'Minimum scores', slider('tomato', 'Tomatometer', 'tomato', 100, 5) + slider('pop', 'Popcornmeter', 'pop', 100, 5) + slider('imdb', 'IMDb', 'imdb', 10, 0.5)) +
      sec('adv', 'Advanced', '<p class="note first">Only trust scores with at least this many reviews. Scores under the line are greyed out and ignored by the filters.</p>' + mslider('minC') + mslider('minA') + mslider('minV'));
    $$('details.sec').forEach((d) => d.addEventListener('toggle', () => { S.open[d.dataset.sec] = d.open; save(); }));
  }

  function sync() {
    $$('input[data-f]').forEach((i) => (i.checked = S[i.dataset.f].includes(i.value)));
    $$('[data-n]').forEach((el) => {
      const [f, v] = el.dataset.n.split(':');
      const pool = MOVIES.filter((m) => passes(m, f));
      const n = f === 'svc' ? pool.filter((m) => m.services.some((s) => s.key === v)).length : f === 'genre' ? pool.filter((m) => m.genres.includes(v)).length : pool.filter((m) => m.language === v).length;
      el.textContent = n; el.closest('.chk').classList.toggle('zero', n === 0 && !S[f].includes(v));
    });
    $$('input[type=range]').forEach((r) => {
      const k = r.dataset.k;
      if (MINSTEPS[k]) { const i = Math.max(0, MINSTEPS[k].indexOf(S[k])); if (document.activeElement !== r) r.value = i; r.style.setProperty('--p', (i / (MINSTEPS[k].length - 1)) * 100 + '%'); $('[data-out="' + k + '"]').textContent = S[k] === 0 ? 'off' : '≥ ' + fmtNum(S[k]); }
      else { if (document.activeElement !== r) r.value = S[k]; const max = +r.max; r.style.setProperty('--p', (S[k] / max) * 100 + '%'); const o = $('[data-out="' + k + '"]'); o.textContent = S[k] === 0 ? 'any' : '≥ ' + (k === 'imdb' ? S[k].toFixed(1) : S[k]); o.classList.toggle('on', S[k] > 0); }
    });
    const dm = DEFAULTS();
    const badge = {
      svc: S.svc.length, genre: S.genre.length, lang: S.lang.length === 1 && S.lang[0] === 'en' ? 0 : S.lang.length,
      scores: ['tomato', 'pop', 'imdb'].filter((k) => S[k] > 0).length, adv: ['minC', 'minA', 'minV'].filter((k) => S[k] !== dm[k]).length,
    };
    $$('[data-badge]').forEach((b) => { const n = badge[b.dataset.badge]; b.textContent = n || ''; b.classList.toggle('on', !!n); });
    const total = Object.values(badge).reduce((a, b) => a + b, 0) + (S.q ? 1 : 0);
    $('#fbtnN').textContent = total || ''; $('#fbtnN').classList.toggle('on', !!total);
    $('#sortSel').value = S.sort;
  }

  // ---------- table ----------
  const gridCols = '<span class="c-thumb"></span>';
  function headHTML() {
    return COLS.map((c) => {
      if (!c.sort) return '<span class="th th-' + c.k + '">' + c.label + '</span>';
      const on = S.sort === c.k;
      const arrow = on ? '<svg class="arr ' + S.dir + '" viewBox="0 0 10 10"><path d="M5 2.2 8.4 7H1.6Z"/></svg>' : '<svg class="arr ghost" viewBox="0 0 10 10"><path d="M5 2.2 8.4 7H1.6Z"/></svg>';
      return '<button class="th th-' + c.k + (on ? ' on' : '') + '" data-sort="' + c.k + '" aria-sort="' + (on ? (S.dir === 'asc' ? 'ascending' : 'descending') : 'none') + '">' + (c.ic ? '<span class="ic">' + icon(c.ic, 90) + '</span>' : '') + '<span>' + c.label + '</span>' + arrow + '</button>';
    }).join('');
  }
  function rowHTML(m) {
    const th = dateParts(m.theatrical), year = (th || dateParts(m.home)).year;
    return '<a class="row" href="detail.html?id=' + m.id + '" role="row">' +
      '<span class="c c-thumb">' + (m.poster ? '<img src="' + IMG + 'w154' + m.poster + '" alt="" loading="lazy">' : '') + '</span>' +
      '<span class="c c-title k-title"><span class="t1"><b>' + esc(m.title) + '</b><em>' + year + '</em></span><span class="t2">' + esc(m.genres.join(' · ')) + '</span></span>' +
      '<span class="c c-date k-home"><span class="d">' + shortDate(m.home) + '</span></span>' +
      '<span class="c c-date k-theatrical">' + (m.theatrical ? '<span class="d">' + shortDate(m.theatrical) + '</span>' : '<span class="d nil">—</span>') + '</span>' +
      ['tomato', 'pop', 'imdb'].map((t) => '<span class="c c-sc k-' + t + '">' + scoreHTML(m, t, S) + '</span>').join('') +
      '<span class="c c-watch">' + logos(m, 4) + '</span>' +
      '<span class="m-line"></span></a>';
  }
  // phone: compact two-line entry
  function cardHTML(m) {
    const th = dateParts(m.theatrical), year = (th || dateParts(m.home)).year;
    return '<a class="row" href="detail.html?id=' + m.id + '" role="row">' +
      '<span class="c c-thumb">' + (m.poster ? '<img src="' + IMG + 'w154' + m.poster + '" alt="" loading="lazy">' : '') + '</span>' +
      '<span class="c c-title"><span class="t1"><b>' + esc(m.title) + '</b><em>' + year + '</em></span><span class="t2">' + esc(m.genres.slice(0, 3).join(' · ')) + '</span></span>' +
      '<span class="c c-date k-home"><span class="d">' + shortDate(m.home) + '</span></span>' +
      '<span class="c c-sc">' + ['tomato', 'pop', 'imdb'].map((t) => scoreHTML(m, t, S)).join('') + '</span>' +
      '<span class="c c-watch">' + logos(m, 4) + '</span></a>';
  }

  function tagsHTML() {
    const t = [];
    const tag = (label, kind, val) => '<span class="tag">' + label + '<button data-rm="' + kind + '" data-val="' + esc(val == null ? '' : val) + '" aria-label="Remove filter">×</button></span>';
    if (S.lang.length === 0) t.push('<span class="tag plain">any language</span>');
    S.lang.forEach((c) => t.push(tag('<i>lang</i> ' + esc(langName(c)), 'lang', c)));
    S.svc.forEach((k) => t.push(tag(esc(svcByKey[k].name), 'svc', k)));
    S.genre.forEach((g) => t.push(tag(esc(g), 'genre', g)));
    [['tomato', 'critics'], ['pop', 'audience'], ['imdb', 'imdb']].forEach(([k, l]) => { if (S[k] > 0) t.push(tag('<i>' + l + '</i> ≥ ' + (k === 'imdb' ? S[k].toFixed(1) : S[k]), k, '')); });
    if (S.q) t.push(tag('<i>title</i> “' + esc(S.q) + '”', 'q', ''));
    const dm = DEFAULTS();
    if (['minC', 'minA', 'minV'].some((k) => S[k] !== dm[k])) t.push(tag('<i>min reviews</i> ' + ['minC', 'minA', 'minV'].map((k) => fmtNum(S[k]) || '0').join(' / '), 'mins', ''));
    const hidden = S.lang.length ? MOVIES.filter((m) => passes(m, 'lang') && !S.lang.includes(m.language)).length : 0;
    if (hidden) t.push('<button class="hint" data-showall>' + hidden + ' non-English hidden · include</button>');
    return t.join('');
  }

  function emptyHTML() {
    const opts = [];
    const test = (label, kind, val, mutate) => {
      const bak = JSON.parse(JSON.stringify(S)); mutate(); const n = MOVIES.filter((m) => passes(m)).length; S = bak;
      if (n) opts.push('<button class="relax" data-rm="' + kind + '" data-val="' + esc(val) + '"><span>Drop ' + esc(label) + '</span><b>' + n + '</b></button>');
    };
    S.lang.forEach((c) => test(langName(c), 'lang', c, () => (S.lang = S.lang.filter((x) => x !== c))));
    S.svc.forEach((k) => test(svcByKey[k].name, 'svc', k, () => (S.svc = S.svc.filter((x) => x !== k))));
    S.genre.forEach((g) => test(g, 'genre', g, () => (S.genre = S.genre.filter((x) => x !== g))));
    [['tomato', 'Tomatometer'], ['pop', 'Popcornmeter'], ['imdb', 'IMDb']].forEach(([k, l]) => { if (S[k] > 0) test(l + ' ≥ ' + S[k], k, '', () => (S[k] = 0)); });
    if (S.q) test('title search', 'q', '', () => (S.q = ''));
    return '<div class="empty"><div class="e-mark">0 rows</div><h2>No films match these filters.</h2><p>Relax one to bring films back:</p><div class="relaxes">' + opts.join('') + '</div><button class="solid" data-reset>Reset all filters</button></div>';
  }

  function render() {
    const list = sorted(MOVIES.filter((m) => passes(m)));
    const sortLabel = (SORTS.find((s) => s[0] === S.sort && s[1] === S.dir) || [0, 0, COLS.find((c) => c.k === S.sort).label + (S.dir === 'asc' ? ' ↑' : ' ↓')])[2];
    $('#sub').innerHTML = '<b>' + list.length + '</b> of ' + TOTAL + ' films · sorted by ' + esc(sortLabel);
    $('#fCount').textContent = list.length; $('#fCount2').textContent = list.length;
    $('#thead').innerHTML = headHTML();
    $('#tags').innerHTML = tagsHTML();
    const body = $('#tbody');
    body.dataset.sorted = S.sort;
    const phone = matchMedia('(max-width: 860px)').matches;
    body.innerHTML = list.length ? list.map(phone ? cardHTML : rowHTML).join('') : emptyHTML();
    $('#table').classList.toggle('is-empty', !list.length);
    sync(); save();
  }

  // ---------- events ----------
  const toggle = (arr, v) => (arr.includes(v) ? arr.filter((x) => x !== v) : arr.concat(v));
  function setSort(k, dir) { S.sort = k; S.dir = dir; render(); }
  function resetAll() { S = DEFAULTS(); $('#q').value = ''; buildSidebar(); render(); }
  function openSheet(on) { $('#filters').classList.toggle('open', on); document.body.classList.toggle('lock', on); }

  document.addEventListener('click', (e) => {
    const t = e.target;
    const th = t.closest('[data-sort]');
    if (th) { const k = th.dataset.sort; if (S.sort === k) setSort(k, S.dir === 'asc' ? 'desc' : 'asc'); else setSort(k, COLS.find((c) => c.k === k).dir); return; }
    const more = t.closest('[data-more]');
    if (more) { const k = more.dataset.more; S[k] = !S[k]; const list = more.previousElementSibling; list.hidden = !S[k]; more.textContent = S[k] ? (k === 'moreSvc' ? 'Fewer services' : 'Fewer genres') : 'Show ' + (k === 'moreSvc' ? restSvc.length : genreOrder.length - 7) + ' more'; save(); return; }
    const rm = t.closest('[data-rm]');
    if (rm) {
      const k = rm.dataset.rm, v = rm.dataset.val;
      if (k === 'svc' || k === 'genre' || k === 'lang') S[k] = S[k].filter((x) => x !== v);
      else if (k === 'q') { S.q = ''; $('#q').value = ''; }
      else if (k === 'mins') { S.minC = 20; S.minA = 500; S.minV = 1000; }
      else S[k] = 0;
      render(); return;
    }
    if (t.closest('[data-showall]')) { S.lang = []; render(); return; }
    if (t.closest('[data-reset]') || t.closest('#reset')) { resetAll(); return; }
    if (t.closest('#openFilters')) { openSheet(true); return; }
    if (t.closest('#closeFilters') || t.closest('#showResults')) { openSheet(false); return; }
  });
  document.addEventListener('change', (e) => {
    const i = e.target.closest('input[data-f]'); if (i) { S[i.dataset.f] = toggle(S[i.dataset.f], i.value); render(); return; }
    if (e.target.id === 'sortSel') { const s = SORTS.find((x) => x[0] === e.target.value); setSort(s[0], s[1]); }
  });
  document.addEventListener('input', (e) => {
    const r = e.target.closest('input[type=range]');
    if (r) { const k = r.dataset.k; S[k] = MINSTEPS[k] ? MINSTEPS[k][+r.value] : +r.value; render(); return; }
    if (e.target.id === 'q') { S.q = e.target.value.trim(); render(); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); $('#q').focus(); }
    if (e.key === 'Escape') { if (document.activeElement === $('#q')) $('#q').blur(); openSheet(false); }
  });
  let wasPhone = matchMedia('(max-width: 860px)').matches;
  addEventListener('resize', () => { const p = matchMedia('(max-width: 860px)').matches; if (p !== wasPhone) { wasPhone = p; openSheet(false); render(); } });

  // ---------- init ----------
  $('#sortSel').innerHTML = SORTS.map((s) => '<option value="' + s[0] + '">' + s[2] + '</option>').join('') + '<option value="" hidden></option>';
  $('#q').value = S.q;
  buildSidebar();
  initTip();
  render();
})();
