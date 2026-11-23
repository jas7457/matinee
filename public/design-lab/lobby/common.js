// Lobby: shared helpers (data, score chips, service logos, tooltip, icons, header/footer)
(function () {
  const M = window.MATINEE, I = Object.assign({}, window.MATINEE_ICONS);
  // bolder popcorn bucket, legible at 16px
  const bucket = (c, w) => `<path d="M5 10h14l-1.8 12H6.8Z" fill="${c}"/><path d="M8.64 10h2.24l.29 12H9.5ZM13.12 10h2.24l-.86 12h-1.67Z" fill="${w || '#fff'}"/><rect x="4.2" y="9" width="15.6" height="2.2" rx="1.1" fill="${w || '#fff'}"/>`;
  I.popcorn = (full) => full
    ? `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="7.4" cy="8" r="3.3" fill="#ffd45e"/><circle cx="12" cy="5.6" r="3.7" fill="#ffe28f"/><circle cx="16.6" cy="8" r="3.3" fill="#ffd45e"/><circle cx="12" cy="9" r="2.6" fill="#ffcb3d"/>${bucket('#fa320a')}</svg>`
    : `<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="translate(4 -.5) rotate(-58 12 15.5)">${bucket('#f4f6f2', '#1fc85a')}</g><circle cx="3.9" cy="14.6" r="2.4" fill="#ffd45e"/><circle cx="5.2" cy="19.6" r="2.2" fill="#ffe28f"/><circle cx="9.6" cy="21" r="1.9" fill="#ffcb3d"/><circle cx="2.6" cy="19.4" r="1.4" fill="#ffe28f"/></svg>`;

  const LB = (window.LB = {});
  LB.M = M;
  LB.FEATURED = ['netflix', 'prime-video', 'apple-tv', 'disney-plus', 'hbo-max', 'hulu'];
  LB.DEFAULT_MINS = { tomatometer: 20, popcornmeter: 500, imdb: 1000 };
  LB.mins = Object.assign({}, LB.DEFAULT_MINS);
  LB.REF = M.movies.reduce((a, m) => (m.home > a ? m.home : a), '0000-00-00'); // snapshot "today"

  LB.esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  LB.img = (size, p) => (p ? M.imageBase + size + p : '');
  LB.date = (s, o) => new Date(s + 'T12:00:00').toLocaleDateString('en-US', o || { month: 'short', day: 'numeric' });
  LB.runtime = (m) => (m ? `${Math.floor(m / 60)}h ${m % 60}m` : '');
  const dn = new Intl.DisplayNames(['en'], { type: 'language' });
  LB.lang = (c) => { try { return dn.of(c) || c; } catch (e) { return c; } };
  LB.byId = (id) => M.movies.find((m) => String(m.id) === String(id));
  LB.num = (n) => n.toLocaleString('en-US');
  LB.year = (m) => (m.theatrical || m.home).slice(0, 4);

  const SC = {
    tomatometer: { label: 'Tomatometer', src: 'Rotten Tomatoes critics', unit: 'reviews', unit1: 'review', noun: 'critic reviews', count: 'tomatometerCount', fmt: (v) => v + '%', icon: (v) => I.tomato(v >= 60) },
    popcornmeter: { label: 'Popcornmeter', src: 'Rotten Tomatoes audience', unit: 'ratings', unit1: 'rating', noun: 'audience ratings', count: 'popcornmeterCount', plus: true, fmt: (v) => v + '%', icon: (v) => I.popcorn(v >= 60) },
    imdb: { label: 'IMDb rating', src: 'IMDb users', unit: 'votes', unit1: 'vote', noun: 'votes', count: 'imdbVotes', fmt: (v) => Number(v).toFixed(1), icon: () => I.imdb() },
  };
  LB.SC = SC;
  LB.KEYS = ['tomatometer', 'popcornmeter', 'imdb'];
  const plusOn = (d, c) => d.plus && c >= 50; // RT audience counts are bucketed ("2,500+")
  LB.countText = (m, k) => {
    const d = SC[k], c = m.scores[d.count];
    if (c == null) return 'no count';
    return (plusOn(d, c) ? LB.num(c) + '+' : LB.num(c)) + ' ' + (c === 1 ? d.unit1 : d.unit);
  };
  LB.short = (m, k) => {
    const d = SC[k], c = m.scores[d.count];
    if (c == null) return '';
    const f = (v, u) => { const x = Math.floor(v * (v < 10 ? 10 : 1)) / (v < 10 ? 10 : 1); return (x % 1 ? x.toFixed(1) : String(x)) + u; };
    const t = c < 1000 ? String(c) : c < 1e6 ? f(c / 1000, 'K') : f(c / 1e6, 'M');
    return t + (plusOn(d, c) ? '+' : '');
  };
  LB.trusted = (m, k) => {
    const v = m.scores[k];
    if (v == null) return false;
    const c = m.scores[SC[k].count];
    return (c == null ? 0 : c) >= LB.mins[k];
  };
  // compact score: icon + two stacked lines (score, count). Hover/tap -> tooltip.
  LB.scoreHTML = (m, k, cls) => {
    const v = m.scores[k];
    if (v == null) return '';
    const d = SC[k], n = LB.short(m, k);
    return `<span class="sc sc-${k}${LB.trusted(m, k) ? '' : ' dim'}${cls ? ' ' + cls : ''}" tabindex="0" role="img" data-id="${m.id}" data-k="${k}" aria-label="${d.label} ${d.fmt(v)}"><i class="si">${d.icon(v)}</i><span class="st"><b>${d.fmt(v)}</b>${n ? `<small>${n}</small>` : ''}</span></span>`;
  };
  LB.scoresHTML = (m, sortKey) => LB.KEYS.map((k) => LB.scoreHTML(m, k, sortKey === k ? 'key' : '')).join('');

  // order: services the viewer picked, then included-with-subscription, then featured, then catalogue order
  const catalog = M.services.map((s) => s.key);
  LB.orderServices = (m, sel) =>
    m.services.slice().sort((a, b) => {
      const r = (s) => [sel && sel.has(s.key) ? 0 : 1, s.included ? 0 : 1, LB.FEATURED.includes(s.key) ? LB.FEATURED.indexOf(s.key) : 9, catalog.indexOf(s.key) < 0 ? 99 : catalog.indexOf(s.key)];
      const x = r(a), y = r(b);
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
      return 0;
    });
  LB.servicesHTML = (m, sel, max) => {
    const list = LB.orderServices(m, sel);
    max = max || 6;
    const shown = list.length > max ? list.slice(0, max - 1) : list;
    const rest = list.length - shown.length;
    return (
      shown.map((s) => `<img class="lg${sel && sel.has(s.key) ? ' mine' : ''}" src="${LB.img('w92', s.logo)}" alt="${LB.esc(s.name)}" title="${LB.esc(s.name)}" loading="lazy">`).join('') +
      (rest ? `<span class="lg more" title="${LB.esc(list.slice(shown.length).map((s) => s.name).join(', '))}">+${rest}</span>` : '')
    );
  };

  // ---- tooltip (hover, focus, tap) ----
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.setAttribute('role', 'tooltip');
  document.addEventListener('DOMContentLoaded', () => document.body.appendChild(tip));
  let cur = null, timer = null;
  function show(el) {
    const m = LB.byId(el.dataset.id), k = el.dataset.k, d = SC[k], v = m.scores[k];
    const trusted = LB.trusted(m, k);
    tip.innerHTML = `<strong>${d.label} · ${d.fmt(v)}</strong><span>${d.src} · ${LB.countText(m, k)}</span>` +
      (trusted ? '' : `<em>Below your ${LB.num(LB.mins[k])}-${d.unit1} minimum, so it is ignored when filtering and sorting.</em>`);
    tip.classList.add('on');
    const r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
    const x = Math.min(Math.max(8, r.left + r.width / 2 - tw / 2), innerWidth - tw - 8);
    let y = r.top - th - 10;
    if (y < 8) y = r.bottom + 10;
    tip.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
    cur = el;
  }
  function hide() { tip.classList.remove('on'); cur = null; clearTimeout(timer); }
  LB.hideTip = hide;
  document.addEventListener('mouseover', (e) => { const el = e.target.closest && e.target.closest('.sc'); if (el && el !== cur) show(el); });
  document.addEventListener('mouseout', (e) => { if (e.target.closest && e.target.closest('.sc')) hide(); });
  document.addEventListener('focusin', (e) => { const el = e.target.closest && e.target.closest('.sc'); if (el) show(el); });
  document.addEventListener('focusout', hide);
  document.addEventListener('scroll', hide, true);
  document.addEventListener('click', (e) => {
    const el = e.target.closest && e.target.closest('.sc');
    if (el && matchMedia('(hover: none)').matches) {
      e.preventDefault(); e.stopPropagation();
      if (cur === el) return hide();
      show(el); clearTimeout(timer); timer = setTimeout(hide, 4000);
    } else if (!el) hide();
  }, true);

  // ---- icon set ----
  const P = (d, size, extra) => `<svg viewBox="0 0 24 24" width="${size || 16}" height="${size || 16}" fill="none" stroke="currentColor" stroke-width="${extra || 1.8}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  LB.ic = {
    chev: P('<path d="m7 10 5 5 5-5"/>', 14, 2),
    check: P('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 14, 2.6),
    x: P('<path d="M6 6l12 12M18 6 6 18"/>', 14),
    reset: P('<path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5"/><path d="M4 4v4.5h4.5"/>', 14, 2),
    left: P('<path d="m14 6-6 6 6 6"/>', 20, 2),
    right: P('<path d="m10 6 6 6-6 6"/>', 20, 2),
    back: P('<path d="M19 12H5M11 6l-6 6 6 6"/>', 16, 2),
    arrow: P('<path d="M5 12h14M13 6l6 6-6 6"/>', 16, 2.2),
    plus: P('<path d="M12 5v14M5 12h14"/>', 16, 2.2),
    play: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5Z"/></svg>',
    playBig: '<svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5Z"/></svg>',
    ext: P('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>', 14),
    tv: P('<rect x="3" y="5" width="18" height="12" rx="2.2"/><path d="M8 21h8M12 17v4"/>', 17),
    film: P('<rect x="3" y="4.5" width="18" height="15" rx="2.2"/><path d="M7.5 4.5v15M16.5 4.5v15M3 9.5h4.5M3 14.5h4.5M16.5 9.5H21M16.5 14.5H21"/>', 17),
    globe: P('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.2-3.8-8.5S9.4 5.9 12 3.5Z"/>', 17),
    sliders: P('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>', 17),
    sort: P('<path d="M7 4v16M7 20l-3.2-3.2M7 20l3.2-3.2M17 20V4M17 4l-3.2 3.2M17 4l3.2 3.2"/>', 17),
    cal: P('<rect x="3.5" y="5" width="17" height="15.5" rx="2.4"/><path d="M3.5 10h17M8 3v4M16 3v4"/>', 17),
    clock: P('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', 17),
    star: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="m12 3 2.7 5.8 6.3.7-4.7 4.3 1.3 6.2L12 16.8 6.4 20l1.3-6.2L3 9.5l6.3-.7Z"/></svg>',
  };

  LB.header = (variant) => `
  <header class="top ${variant || ''}">
    <a class="brand" href="index.html" aria-label="Matinee home"><span>Matinee</span><i class="bdot"></i></a>
    <nav aria-label="Primary">
      <a class="on" href="index.html" aria-current="page">At Home</a>
      <span class="soon" title="Coming soon">In Theaters<small>Soon</small></span>
    </nav>
  </header>`;
  LB.footer = () => `
  <footer class="foot">
    <div class="foot-in">
      <a class="brand sm" href="index.html"><span>Matinee</span><i class="bdot"></i></a>
      <p><span class="tmdb">TMDB</span>Movie data and images from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB. Streaming data provided by JustWatch. Ratings via MDBList, Rotten Tomatoes and IMDb.</p>
    </div>
  </footer>`;
})();
