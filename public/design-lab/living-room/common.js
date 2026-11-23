// Living Room: shared helpers (data access, score chips, service logos, tooltip)
(function () {
  const M = window.MATINEE, I = Object.assign({}, window.MATINEE_ICONS), TONES = window.MATINEE_TONES || {};
  // Bolder popcorn icons (legible at 16px): red/white bucket + kernels; tipped green bucket when rotten
  const bucket = (c, w) => `<path d="M5 10h14l-1.8 12H6.8Z" fill="${c}"/><path d="M8.64 10h2.24l.29 12H9.5ZM13.12 10h2.24l-.86 12h-1.67Z" fill="${w || '#fff'}"/><rect x="4.2" y="9" width="15.6" height="2.2" rx="1.1" fill="${w || '#fff'}"/>`;
  I.popcorn = (full) => full
    ? `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="7.4" cy="8" r="3.3" fill="#ffd45e"/><circle cx="12" cy="5.6" r="3.7" fill="#ffe28f"/><circle cx="16.6" cy="8" r="3.3" fill="#ffd45e"/><circle cx="12" cy="9" r="2.6" fill="#ffcb3d"/>${bucket('#fa320a')}</svg>`
    : `<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="translate(4 -.5) rotate(-58 12 15.5)">${bucket('#f4f6f2', '#1fc85a')}</g><circle cx="3.9" cy="14.6" r="2.4" fill="#ffd45e"/><circle cx="5.2" cy="19.6" r="2.2" fill="#ffe28f"/><circle cx="9.6" cy="21" r="1.9" fill="#ffcb3d"/><circle cx="2.6" cy="19.4" r="1.4" fill="#ffe28f"/></svg>`;
  const LR = (window.LR = {});
  LR.M = M;
  LR.FEATURED = ['netflix', 'prime-video', 'apple-tv', 'disney-plus', 'hbo-max', 'hulu'];
  LR.DEFAULT_MINS = { tomatometer: 20, popcornmeter: 500, imdb: 1000 };
  LR.mins = Object.assign({}, LR.DEFAULT_MINS);
  LR.REF = M.movies.reduce((a, m) => (m.home > a ? m.home : a), '0000-00-00'); // snapshot "today"

  LR.esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  LR.img = (size, p) => (p ? M.imageBase + size + p : '');
  LR.date = (s, o) => new Date(s + 'T12:00:00').toLocaleDateString('en-US', o || { month: 'short', day: 'numeric' });
  LR.runtime = (m) => (m ? `${Math.floor(m / 60)}h ${m % 60}m` : '');
  const dn = new Intl.DisplayNames(['en'], { type: 'language' });
  LR.lang = (c) => { try { return dn.of(c) || c; } catch (e) { return c; } };
  LR.tone = (id) => (TONES[id] ? TONES[id].m : '#d9d0c3');
  LR.byId = (id) => M.movies.find((m) => String(m.id) === String(id));
  LR.num = (n) => n.toLocaleString('en-US');

  const SC = {
    tomatometer: { label: 'Tomatometer', src: 'Rotten Tomatoes critics', unit: 'reviews', count: 'tomatometerCount', fmt: (v) => v + '%', icon: (v) => I.tomato(v >= 60) },
    popcornmeter: { label: 'Popcornmeter', src: 'Rotten Tomatoes audience', unit: 'ratings', count: 'popcornmeterCount', plus: true, fmt: (v) => v + '%', icon: (v) => I.popcorn(v >= 60) },
    imdb: { label: 'IMDb rating', src: 'IMDb users', unit: 'votes', count: 'imdbVotes', fmt: (v) => Number(v).toFixed(1), icon: () => I.imdb() },
  };
  LR.SC = SC;
  LR.countText = (m, k) => {
    const d = SC[k], c = m.scores[d.count];
    if (c == null) return 'no count';
    return (d.plus ? LR.num(c) + '+' : LR.num(c)) + ' ' + d.unit;
  };
  LR.short = (m, k) => {
    const d = SC[k], c = m.scores[d.count];
    if (c == null) return '';
    const f = (v, u) => { const x = Math.floor(v * (v < 10 ? 10 : 1)) / (v < 10 ? 10 : 1); return (x % 1 ? x.toFixed(1) : String(x)) + u; };
    const t = c < 1000 ? String(c) : c < 1e6 ? f(c / 1000, 'K') : f(c / 1e6, 'M');
    return t + (d.plus ? '+' : '');
  };
  LR.trusted = (m, k) => {
    const v = m.scores[k];
    if (v == null) return false;
    const c = m.scores[SC[k].count];
    return (c == null ? 0 : c) >= LR.mins[k];
  };
  LR.scoreHTML = (m, k) => {
    const v = m.scores[k];
    if (v == null) return '';
    const d = SC[k], n = LR.short(m, k);
    return `<span class="sc sc-${k}${LR.trusted(m, k) ? '' : ' dim'}" tabindex="0" role="img" data-id="${m.id}" data-k="${k}" aria-label="${d.label} ${d.fmt(v)}"><i class="si">${d.icon(v)}</i><span class="st"><b>${d.fmt(v)}</b>${n ? `<small>${n}</small>` : ''}</span></span>`;
  };
  LR.scoresHTML = (m) => ['tomatometer', 'popcornmeter', 'imdb'].map((k) => LR.scoreHTML(m, k)).join('');

  // order: services the viewer picked, then included-with-subscription, then featured, then catalogue order
  const catalog = M.services.map((s) => s.key);
  LR.orderServices = (m, sel) =>
    m.services.slice().sort((a, b) => {
      const r = (s) => [sel && sel.has(s.key) ? 0 : 1, s.included ? 0 : 1, LR.FEATURED.includes(s.key) ? LR.FEATURED.indexOf(s.key) : 9, catalog.indexOf(s.key) < 0 ? 99 : catalog.indexOf(s.key)];
      const x = r(a), y = r(b);
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
      return 0;
    });
  LR.servicesHTML = (m, sel, max) => {
    const list = LR.orderServices(m, sel);
    max = max || 6;
    const shown = list.length > max ? list.slice(0, max - 1) : list;
    const rest = list.length - shown.length;
    return (
      shown.map((s) => `<img class="lg${sel && sel.has(s.key) ? ' mine' : ''}" src="${LR.img('w92', s.logo)}" alt="${LR.esc(s.name)}" title="${LR.esc(s.name)}" loading="lazy">`).join('') +
      (rest ? `<span class="lg more" title="${LR.esc(list.slice(shown.length).map((s) => s.name).join(', '))}">+${rest}</span>` : '')
    );
  };

  // ---- tooltip (hover, focus, tap) ----
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.setAttribute('role', 'tooltip');
  document.addEventListener('DOMContentLoaded', () => document.body.appendChild(tip));
  let cur = null, timer = null;
  function show(el) {
    const m = LR.byId(el.dataset.id), k = el.dataset.k, d = SC[k], v = m.scores[k];
    const trusted = LR.trusted(m, k);
    tip.innerHTML = `<strong>${d.label} · ${d.fmt(v)}</strong><span>${d.src} · ${LR.countText(m, k)}</span>` +
      (trusted ? '' : `<em>Below your ${LR.num(LR.mins[k])}-${d.unit.replace(/s$/, '')} minimum, so it is ignored when filtering and sorting.</em>`);
    tip.classList.add('on');
    const r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = Math.min(Math.max(8, r.left + r.width / 2 - tw / 2), innerWidth - tw - 8);
    let y = r.top - th - 10;
    if (y < 8) y = r.bottom + 10;
    tip.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
    cur = el;
  }
  function hide() { tip.classList.remove('on'); cur = null; clearTimeout(timer); }
  LR.hideTip = hide;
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

  // ---- tiny inline icon set ----
  const P = (d, extra) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra || ''}>${d}</svg>`;
  LR.ic = {
    sort: P('<path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/>'),
    sliders: P('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
    chev: P('<path d="m6 9 6 6 6-6"/>', 'width="16" height="16"'),
    check: P('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 'width="14" height="14" stroke-width="2.6"'),
    x: P('<path d="M6 6l12 12M18 6 6 18"/>', 'width="16" height="16"'),
    left: P('<path d="m14 6-6 6 6 6"/>'),
    right: P('<path d="m10 6 6 6-6 6"/>'),
    play: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5Z"/></svg>',
    ext: P('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>', 'width="16" height="16"'),
    plus: P('<path d="M12 5v14M5 12h14"/>', 'width="16" height="16"'),
  };

  LR.header = (active) => `
  <header class="top">
    <a class="brand" href="index.html" aria-label="Matinee home">
      <svg viewBox="0 0 28 28" width="28" height="28" aria-hidden="true"><rect width="28" height="28" rx="8" fill="var(--accent)"/><path d="M5 19.5h18" stroke="#fbf1e6" stroke-width="2" stroke-linecap="round"/><path d="M8.5 19.5a5.5 5.5 0 0 1 11 0Z" fill="#fbf1e6"/><path d="M14 6.5v3M7.4 9.2l2 2M20.6 9.2l-2 2" stroke="#fbf1e6" stroke-width="1.8" stroke-linecap="round"/></svg>
      <span>Matinee</span>
    </a>
    <nav aria-label="Primary">
      <a class="on" href="index.html" aria-current="page">At Home</a>
      <span class="soon" title="Coming soon">In Theaters <small>Soon</small></span>
    </nav>
  </header>`;
  LR.footer = () => `
  <footer class="foot">
    <p>Movie data and images from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB. Streaming data provided by JustWatch. Ratings via MDBList, Rotten Tomatoes and IMDb.</p>
  </footer>`;
})();
