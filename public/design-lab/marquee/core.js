/* Matinee · shared data/filter logic (no UI). */
(function () {
  const M = window.MATINEE;
  const FEATURED = ['netflix', 'prime-video', 'apple-tv', 'disney-plus', 'hbo-max', 'hulu'];
  const SORTS = [
    { key: 'home', label: 'Newest at home', phrase: 'newest at home first' },
    { key: 'theatrical', label: 'Theatrical date', phrase: 'newest in theaters first' },
    { key: 'tomato', label: 'Tomatometer', phrase: 'highest Tomatometer first' },
    { key: 'popcorn', label: 'Popcornmeter', phrase: 'highest Popcornmeter first' },
    { key: 'imdb', label: 'IMDb', phrase: 'highest IMDb first' },
    { key: 'az', label: 'A–Z', phrase: 'alphabetically' },
  ];
  const KINDS = {
    tomato: { name: 'Tomatometer', source: 'Rotten Tomatoes critics', unit: 'reviews', pct: true, trust: 'critics' },
    popcorn: { name: 'Popcornmeter', source: 'Rotten Tomatoes audience', unit: 'ratings', pct: true, trust: 'audience' },
    imdb: { name: 'IMDb rating', source: 'IMDb users', unit: 'votes', pct: false, trust: 'imdb' },
  };
  const nf = new Intl.NumberFormat('en-US');
  const dn = new Intl.DisplayNames(['en'], { type: 'language' });

  const defaults = () => ({
    langs: ['en'], services: [], genres: [],
    min: { tomato: 0, popcorn: 0, imdb: 0 },
    trust: { critics: 20, audience: 500, imdb: 1000 },
    sort: 'home',
  });

  const parse = (s) => (s ? new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) : null);
  const fmt = (s, o) => (s ? parse(s).toLocaleDateString('en-US', o) : '');

  // 44, 516, 2.2K, 28K, 607K, 1.2M
  function compact(n) {
    if (n < 1000) return String(n);
    if (n < 1e6) { const k = n / 1000; return (k < 10 ? (Math.round(k * 10) / 10).toString() : Math.round(k).toString()) + 'K'; }
    return (Math.round(n / 1e5) / 10).toString() + 'M';
  }

  // Popcorn redrawn with outlines and a bolder bucket so it holds up at ~13px on paper or cream.
  const popcorn = (full) => full
    ? `<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="#ffd34d" stroke="#b97a00" stroke-width="1"><circle cx="7.2" cy="8.4" r="3.9"/><circle cx="16.8" cy="8.4" r="3.9"/><circle cx="12" cy="6.2" r="4.4"/><circle cx="12" cy="10.4" r="3.6"/></g><path d="M4.4 11.2h15.2l-2 11.6H6.4Z" fill="#fff" stroke="#16130f" stroke-width="1.3" stroke-linejoin="round"/><path d="M7.4 11.2h3.2l.3 11.6H8.7ZM13.4 11.2h3.2l-.9 11.6h-2.3Z" fill="#e0301e"/></svg>`
    : `<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="rotate(-62 11 13)"><path d="M3.6 8h15.2l-2 11.6H5.6Z" fill="#fff" stroke="#16130f" stroke-width="1.3" stroke-linejoin="round"/><path d="M6.6 8h3.2l.3 11.6H7.9ZM12.6 8h3.2l-.9 11.6h-2.3Z" fill="#16a34a"/></g><g fill="#ffd34d" stroke="#b97a00" stroke-width="1"><circle cx="17.6" cy="19" r="2.6"/><circle cx="21" cy="14.4" r="2.2"/><circle cx="13.6" cy="21.2" r="2"/></g></svg>`;
  const iconFor = (kind, fresh) => (kind === 'tomato' ? window.MATINEE_ICONS.tomato(fresh) : kind === 'popcorn' ? popcorn(fresh) : window.MATINEE_ICONS.imdb());

  function score(m, kind, trust) {
    const sc = m.scores;
    const value = kind === 'tomato' ? sc.tomatometer : kind === 'popcorn' ? sc.popcornmeter : sc.imdb;
    const count = kind === 'tomato' ? sc.tomatometerCount : kind === 'popcorn' ? sc.popcornmeterCount : sc.imdbVotes;
    const k = KINDS[kind];
    if (value == null) return { kind, value: null, count: null, trusted: false };
    const need = trust[k.trust];
    const trusted = count == null || count >= need;
    const shown = k.pct ? value + '%' : value.toFixed(1);
    // Rotten Tomatoes audience counts are buckets ("50+", "25,000+").
    const cnt = count == null ? '' : kind === 'popcorn' ? nf.format(count) + '+ ' + k.unit : nf.format(count) + ' ' + k.unit;
    let tip = k.name + ' · ' + k.source + ' · ' + shown + (cnt ? ' · ' + cnt : '');
    if (!trusted) tip += ' · below your minimum of ' + nf.format(need) + (kind === 'popcorn' ? '+' : '');
    return { kind, value, shown, count, trusted, tip, short: count == null ? '' : compact(count) + (kind === 'popcorn' ? '+' : ''), fresh: kind === 'imdb' ? true : value >= 60 };
  }

  function apply(state) {
    const langs = new Set(state.langs), svc = new Set(state.services), gen = new Set(state.genres);
    let list = M.movies.filter((m) => {
      if (langs.size && !langs.has(m.language)) return false;
      if (svc.size && !m.services.some((s) => svc.has(s.key))) return false;
      if (gen.size && !m.genres.some((g) => gen.has(g))) return false;
      for (const k of ['tomato', 'popcorn', 'imdb']) {
        const min = state.min[k];
        if (!min) continue;
        const s = score(m, k, state.trust);
        if (s.value == null || !s.trusted || s.value < min) return false;
      }
      return true;
    });
    const num = (m, k) => {
      const s = score(m, k, state.trust);
      return s.value == null || !s.trusted ? -1 : s.value;
    };
    const date = (s) => (s ? s : '0000');
    const by = {
      home: (a, b) => date(b.home).localeCompare(date(a.home)) || a.title.localeCompare(b.title),
      theatrical: (a, b) => date(b.theatrical).localeCompare(date(a.theatrical)) || a.title.localeCompare(b.title),
      tomato: (a, b) => num(b, 'tomato') - num(a, 'tomato') || a.title.localeCompare(b.title),
      popcorn: (a, b) => num(b, 'popcorn') - num(a, 'popcorn') || a.title.localeCompare(b.title),
      imdb: (a, b) => num(b, 'imdb') - num(a, 'imdb') || a.title.localeCompare(b.title),
      az: (a, b) => a.title.replace(/^the /i, '').localeCompare(b.title.replace(/^the /i, '')),
    };
    return list.sort(by[state.sort]);
  }

  // Services on a movie: those you filtered on first, then subscription ("included"), then rent/buy.
  function servicesFor(m, state) {
    const sel = new Set(state ? state.services : []);
    const rank = (s) => (sel.has(s.key) ? 0 : s.included ? 1 : 2);
    return m.services.slice().sort((a, b) => rank(a) - rank(b));
  }

  const langCounts = {};
  M.movies.forEach((m) => (langCounts[m.language] = (langCounts[m.language] || 0) + 1));
  const languages = Object.keys(langCounts).sort((a, b) => (a === 'en' ? -1 : b === 'en' ? 1 : langCounts[b] - langCounts[a]));
  const nativeName = (c) => { try { return new Intl.DisplayNames([c], { type: 'language' }).of(c); } catch (e) { return ''; } };

  const genreCounts = {};
  M.movies.forEach((m) => m.genres.forEach((g) => (genreCounts[g] = (genreCounts[g] || 0) + 1)));
  const genres = M.genres.filter((g) => genreCounts[g]);

  const svcCounts = {};
  M.movies.forEach((m) => m.services.forEach((s) => (svcCounts[s.key] = (svcCounts[s.key] || 0) + 1)));
  const svcByKey = {};
  M.services.forEach((s) => (svcByKey[s.key] = s));
  M.movies.forEach((m) => m.services.forEach((s) => { if (!svcByKey[s.key]) svcByKey[s.key] = { key: s.key, name: s.name, logo: s.logo }; }));
  const featured = FEATURED.map((k) => svcByKey[k]);
  const others = Object.values(svcByKey)
    .filter((s) => !FEATURED.includes(s.key))
    .sort((a, b) => (svcCounts[b.key] || 0) - (svcCounts[a.key] || 0) || a.name.localeCompare(b.name));

  const img = (size, p) => (p ? M.imageBase + size + p : '');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const runtime = (n) => (n ? [n >= 60 ? Math.floor(n / 60) + 'h' : '', n % 60 ? (n % 60) + 'm' : ''].filter(Boolean).join(' ') : '');

  // One shared tooltip for anything with [data-tip]. Hover/focus on desktop, tap on touch.
  function tooltips(cls) {
    const tip = document.createElement('div');
    tip.className = cls || 'tip';
    tip.setAttribute('role', 'tooltip');
    document.body.appendChild(tip);
    let cur = null;
    const show = (el) => {
      cur = el;
      tip.textContent = el.getAttribute('data-tip');
      tip.classList.add('on');
      const r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
      let x = r.left + r.width / 2 - tw / 2;
      x = Math.max(8, Math.min(innerWidth - tw - 8, x));
      let y = r.top - th - 8;
      if (y < 8) y = r.bottom + 8;
      tip.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
    };
    const hide = () => { cur = null; tip.classList.remove('on'); };
    const find = (e) => e.target.closest && e.target.closest('[data-tip]');
    document.addEventListener('mouseover', (e) => { const el = find(e); if (el && matchMedia('(hover:hover)').matches) show(el); });
    document.addEventListener('mouseout', (e) => { if (find(e)) hide(); });
    document.addEventListener('focusin', (e) => { const el = find(e); if (el) show(el); });
    document.addEventListener('focusout', hide);
    document.addEventListener('click', (e) => {
      const el = find(e);
      if (el && matchMedia('(hover:none)').matches) { cur === el ? hide() : show(el); } else if (!el) hide();
    });
    addEventListener('scroll', hide, { passive: true });
  }

  window.Core = {
    M, I: window.MATINEE_ICONS, popcorn, iconFor, compact, SORTS, KINDS, FEATURED, defaults, apply, score, servicesFor,
    languages, langCounts, langName: (c) => dn.of(c) || c, nativeName, genres, genreCounts,
    svcCounts, svcByKey, featured, others, img, esc, runtime, fmt, parse, nf, tooltips,
    year: (m) => (m.home || m.theatrical || '').slice(0, 4),
  };
})();
