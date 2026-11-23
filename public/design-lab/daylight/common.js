// Daylight: shared helpers (data access, score cells, service logos, tooltip, icons)
(function () {
  const M = window.MATINEE, I = Object.assign({}, window.MATINEE_ICONS), TONES = window.MATINEE_TONES || {};
  // Bolder popcorn (legible at 16px): red/white bucket + kernels; tipped green bucket when spilled
  const bucket = (c, w) => `<path d="M5 10h14l-1.8 12H6.8Z" fill="${c}"/><path d="M8.64 10h2.24l.29 12H9.5ZM13.12 10h2.24l-.86 12h-1.67Z" fill="${w || '#fff'}"/><rect x="4.2" y="9" width="15.6" height="2.2" rx="1.1" fill="${w || '#fff'}"/>`;
  I.popcorn = (full) => full
    ? `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="7.4" cy="8" r="3.3" fill="#ffd45e"/><circle cx="12" cy="5.6" r="3.7" fill="#ffe28f"/><circle cx="16.6" cy="8" r="3.3" fill="#ffd45e"/><circle cx="12" cy="9" r="2.6" fill="#ffcb3d"/>${bucket('#fa320a')}</svg>`
    : `<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="translate(4 -.5) rotate(-58 12 15.5)">${bucket('#f1f3ee', '#1fc85a')}</g><circle cx="3.9" cy="14.6" r="2.4" fill="#ffd45e"/><circle cx="5.2" cy="19.6" r="2.2" fill="#ffe28f"/><circle cx="9.6" cy="21" r="1.9" fill="#ffcb3d"/><circle cx="2.6" cy="19.4" r="1.4" fill="#ffe28f"/></svg>`;

  const NT = (window.NT = {});
  NT.M = M;
  NT.FEATURED = ['netflix', 'prime-video', 'apple-tv', 'disney-plus', 'hbo-max', 'hulu'];
  NT.DEFAULT_MINS = { tomatometer: 20, popcornmeter: 500, imdb: 1000 };
  NT.mins = Object.assign({}, NT.DEFAULT_MINS);
  NT.REF = M.movies.reduce((a, m) => (m.home > a ? m.home : a), '0000-00-00'); // snapshot "today"

  NT.esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  NT.img = (size, p) => (p ? M.imageBase + size + p : '');
  NT.date = (s, o) => new Date(s + 'T12:00:00').toLocaleDateString('en-US', o || { month: 'short', day: 'numeric' });
  NT.runtime = (m) => (m ? `${Math.floor(m / 60)}h ${m % 60}m` : '');
  const dn = new Intl.DisplayNames(['en'], { type: 'language' });
  NT.lang = (c) => { try { return dn.of(c) || c; } catch (e) { return c; } };
  NT.tone = (id) => (TONES[id] ? TONES[id].a : '#8a93b0');
  NT.byId = (id) => M.movies.find((m) => String(m.id) === String(id));
  NT.num = (n) => n.toLocaleString('en-US');

  const SC = {
    tomatometer: { label: 'Tomatometer', src: 'Rotten Tomatoes critics', short: 'RT critics', unit: 'reviews', count: 'tomatometerCount', fmt: (v) => v + '%', icon: (v) => I.tomato(v >= 60) },
    popcornmeter: { label: 'Popcornmeter', src: 'Rotten Tomatoes audience', short: 'RT audience', unit: 'ratings', count: 'popcornmeterCount', plus: true, fmt: (v) => v + '%', icon: (v) => I.popcorn(v >= 60) },
    imdb: { label: 'IMDb rating', src: 'IMDb users', short: 'IMDb users', unit: 'votes', count: 'imdbVotes', fmt: (v) => Number(v).toFixed(1), icon: () => I.imdb() },
  };
  NT.SC = SC;
  NT.KEYS = ['tomatometer', 'popcornmeter', 'imdb'];
  NT.countText = (m, k) => {
    const d = SC[k], c = m.scores[d.count];
    if (c == null) return 'no count';
    return (d.plus ? NT.num(c) + '+' : NT.num(c)) + ' ' + d.unit;
  };
  NT.short = (m, k) => {
    const d = SC[k], c = m.scores[d.count];
    if (c == null) return '';
    const f = (v, u) => { const s = v < 10 ? 10 : 1, x = Math.floor(v * s) / s; return (x % 1 ? x.toFixed(1) : String(x)) + u; };
    const t = c < 1000 ? String(c) : c < 1e6 ? f(c / 1000, 'K') : f(c / 1e6, 'M');
    return t + (d.plus ? '+' : '');
  };
  NT.trusted = (m, k) => {
    const v = m.scores[k];
    if (v == null) return false;
    const c = m.scores[SC[k].count];
    return (c == null ? 0 : c) >= NT.mins[k];
  };
  NT.scoreHTML = (m, k) => {
    const v = m.scores[k];
    if (v == null) return '';
    const d = SC[k], n = NT.short(m, k);
    return `<span class="sc sc-${k}${NT.trusted(m, k) ? '' : ' dim'}" tabindex="0" role="img" data-id="${m.id}" data-k="${k}" aria-label="${d.label} ${d.fmt(v)}"><i class="si">${d.icon(v)}</i><span class="st"><b>${d.fmt(v)}</b>${n ? `<small>${n}</small>` : ''}</span></span>`;
  };
  NT.scoresHTML = (m) => NT.KEYS.map((k) => NT.scoreHTML(m, k)).join('');

  // order: services the viewer picked, then included-with-subscription, then featured, then catalogue order
  const catalog = M.services.map((s) => s.key);
  NT.orderServices = (m, sel) =>
    m.services.slice().sort((a, b) => {
      const r = (s) => [sel && sel.has(s.key) ? 0 : 1, s.included ? 0 : 1, NT.FEATURED.includes(s.key) ? NT.FEATURED.indexOf(s.key) : 9, catalog.indexOf(s.key) < 0 ? 99 : catalog.indexOf(s.key)];
      const x = r(a), y = r(b);
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
      return 0;
    });
  NT.servicesHTML = (m, sel, max) => {
    const list = NT.orderServices(m, sel);
    max = max || 6;
    const shown = list.length > max ? list.slice(0, max - 1) : list;
    const rest = list.length - shown.length;
    return (
      shown.map((s) => `<img class="lg${sel && sel.has(s.key) ? ' mine' : ''}" src="${NT.img('w92', s.logo)}" alt="${NT.esc(s.name)}" title="${NT.esc(s.name)}" loading="lazy">`).join('') +
      (rest ? `<span class="lg more" title="${NT.esc(list.slice(shown.length).map((s) => s.name).join(', '))}">+${rest}</span>` : '')
    );
  };

  // ---- tooltip (hover, focus, tap) ----
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.setAttribute('role', 'tooltip');
  document.addEventListener('DOMContentLoaded', () => document.body.appendChild(tip));
  let cur = null, timer = null;
  function show(el) {
    const m = NT.byId(el.dataset.id), k = el.dataset.k, d = SC[k], v = m.scores[k];
    const trusted = NT.trusted(m, k);
    tip.innerHTML = `<strong>${d.label} · ${d.fmt(v)}</strong><span>${d.src} · ${NT.countText(m, k)}</span>` +
      (trusted ? '' : `<em>Below your ${NT.num(NT.mins[k])}-${d.unit.replace(/s$/, '')} minimum, so it is ignored when filtering and sorting.</em>`);
    tip.classList.add('on');
    const r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = Math.min(Math.max(8, r.left + r.width / 2 - tw / 2), innerWidth - tw - 8);
    let y = r.top - th - 10;
    if (y < 8) y = r.bottom + 10;
    tip.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
    cur = el;
  }
  function hide() { tip.classList.remove('on'); cur = null; clearTimeout(timer); }
  NT.hideTip = hide;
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

  // ---- crisp inline icon set (1.7 stroke, 24 grid) ----
  const P = (d, size, sw) => `<svg viewBox="0 0 24 24" width="${size || 18}" height="${size || 18}" fill="none" stroke="currentColor" stroke-width="${sw || 1.7}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  NT.ic = {
    chev: P('<path d="m7 10 5 5 5-5"/>', 14, 2),
    check: P('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 13, 2.6),
    x: P('<path d="M6 6l12 12M18 6 6 18"/>', 16, 2),
    reset: P('<path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5"/><path d="M4 4v4.5h4.5"/>', 15, 1.9),
    left: P('<path d="m14 6-6 6 6 6"/>', 18, 2),
    right: P('<path d="m10 6 6 6-6 6"/>', 18, 2),
    play: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5Z"/></svg>',
    playBig: '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true"><path d="M8.5 5.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.4l-11-6.8a.8.8 0 0 0-1.2.7Z"/></svg>',
    ext: P('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>', 14, 1.8),
    genre: P('<rect x="3.5" y="10" width="17" height="10" rx="2"/><path d="m3.8 10 1.9-5.2 14.3 3.1-.9 2.1M8.7 5.9l2.4 4M13.5 6.9l2.4 4"/>'),
    globe: P('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.6 3.7 5.4 3.7 8.5s-1.1 5.9-3.7 8.5c-2.6-2.6-3.7-5.4-3.7-8.5S9.4 6.1 12 3.5Z"/>'),
    sliders: P('<path d="M4 7h8.5M17.5 7H20M4 17h2.5M11.5 17H20"/><circle cx="15" cy="7" r="2.4"/><circle cx="9" cy="17" r="2.4"/>'),
    sort: P('<path d="M8 4.5v15m0 0-3.4-3.4M8 19.5l3.4-3.4M16 19.5v-15m0 0-3.4 3.4M16 4.5l3.4 3.4"/>'),
    grid: P('<rect x="4" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8"/>', 22, 1.6),
    pin: P('<path d="M12 21s6.5-5.6 6.5-11a6.5 6.5 0 1 0-13 0c0 5.4 6.5 11 6.5 11Z"/><circle cx="12" cy="10" r="2.3"/>', 14, 1.8),
    info: P('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 7.8v.1"/>', 14, 1.9),
    tv: P('<rect x="3.5" y="5" width="17" height="11.5" rx="2.2"/><path d="M8.5 20h7M12 16.5V20"/>', 18, 1.6),
    ticket: P('<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h13A1.5 1.5 0 0 1 20 8.5V10a2 2 0 0 0 0 4v1.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 15.5V14a2 2 0 0 0 0-4Z"/><path d="M14 7v10" stroke-dasharray="1.6 2.2"/>', 18, 1.6),
  };

  NT.header = (active) => `
  <header class="hdr">
    <div class="wrap hdr-in">
      <a class="brand" href="index.html" aria-label="Matinee home">Matinee<span class="dot">.</span></a>
      <nav aria-label="Primary">
        <a class="on" href="index.html" aria-current="page">${NT.ic.tv}At Home</a>
        <span class="soon" title="Coming soon">${NT.ic.ticket}In Theaters<small>Soon</small></span>
      </nav>
      <span class="region">${NT.ic.pin}United States</span>
    </div>
  </header>`;
  NT.footer = () => `
  <footer class="foot"><div class="wrap">
    <p>Movie data and images from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB. Streaming data provided by JustWatch. Scores via MDBList, Rotten Tomatoes and IMDb.</p>
  </div></footer>`;
})();
