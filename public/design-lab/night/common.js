// Night: shared helpers (data access, score chips, service logos, tooltip)
(function () {
  const M = window.MATINEE, I = Object.assign({}, window.MATINEE_ICONS), TONES = window.MATINEE_TONES || {};
  // Bolder popcorn icons (legible at 16px): red/white bucket + kernels; tipped green bucket when rotten
  const bucket = (c, w) => `<path d="M5 10h14l-1.8 12H6.8Z" fill="${c}"/><path d="M8.64 10h2.24l.29 12H9.5ZM13.12 10h2.24l-.86 12h-1.67Z" fill="${w || '#fff'}"/><rect x="4.2" y="9" width="15.6" height="2.2" rx="1.1" fill="${w || '#fff'}"/>`;
  I.popcorn = (full) => full
    ? `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="7.4" cy="8" r="3.3" fill="#ffd45e"/><circle cx="12" cy="5.6" r="3.7" fill="#ffe28f"/><circle cx="16.6" cy="8" r="3.3" fill="#ffd45e"/><circle cx="12" cy="9" r="2.6" fill="#ffcb3d"/>${bucket('#fa320a')}</svg>`
    : `<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="translate(4 -.5) rotate(-58 12 15.5)">${bucket('#f4f6f2', '#1fc85a')}</g><circle cx="3.9" cy="14.6" r="2.4" fill="#ffd45e"/><circle cx="5.2" cy="19.6" r="2.2" fill="#ffe28f"/><circle cx="9.6" cy="21" r="1.9" fill="#ffcb3d"/><circle cx="2.6" cy="19.4" r="1.4" fill="#ffe28f"/></svg>`;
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
  NT.tone = (id) => (TONES[id] ? TONES[id].a : '#aab3c8');
  NT.toneD = (id) => (TONES[id] ? TONES[id].d : '#171b24');
  NT.toneM = (id) => (TONES[id] ? TONES[id].m : '#2a2f3a');
  NT.byId = (id) => M.movies.find((m) => String(m.id) === String(id));
  NT.num = (n) => n.toLocaleString('en-US');

  const SC = {
    tomatometer: { label: 'Tomatometer', src: 'Rotten Tomatoes critics', unit: 'reviews', count: 'tomatometerCount', fmt: (v) => v + '%', icon: (v) => I.tomato(v >= 60) },
    popcornmeter: { label: 'Popcornmeter', src: 'Rotten Tomatoes audience', unit: 'ratings', count: 'popcornmeterCount', plus: true, fmt: (v) => v + '%', icon: (v) => I.popcorn(v >= 60) },
    imdb: { label: 'IMDb rating', src: 'IMDb users', unit: 'votes', count: 'imdbVotes', fmt: (v) => Number(v).toFixed(1), icon: () => I.imdb() },
  };
  NT.SC = SC;
  NT.countText = (m, k) => {
    const d = SC[k], c = m.scores[d.count];
    if (c == null) return 'no count';
    return (d.plus ? NT.num(c) + '+' : NT.num(c)) + ' ' + d.unit;
  };
  NT.short = (m, k) => {
    const d = SC[k], c = m.scores[d.count];
    if (c == null) return '';
    const f = (v, u) => { const x = Math.floor(v * (v < 10 ? 10 : 1)) / (v < 10 ? 10 : 1); return (x % 1 ? x.toFixed(1) : String(x)) + u; };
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
  NT.scoresHTML = (m) => ['tomatometer', 'popcornmeter', 'imdb'].map((k) => NT.scoreHTML(m, k)).join('');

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

  // ---- tiny inline icon set ----
  const P = (d, extra) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra || ''}>${d}</svg>`;
  NT.ic = {
    chev: P('<path d="m7 10 5 5 5-5"/>', 'width="14" height="14"'),
    check: P('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 'width="14" height="14" stroke-width="2.4"'),
    x: P('<path d="M6 6l12 12M18 6 6 18"/>', 'width="14" height="14"'),
    reset: P('<path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5"/><path d="M4 4v4.5h4.5"/>', 'width="14" height="14"'),
    left: P('<path d="m14 6-6 6 6 6"/>', 'width="18" height="18"'),
    play: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5Z"/></svg>',
    ext: P('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>', 'width="14" height="14"'),
  };

  NT.header = () => `
  <div class="top">
    <a class="brand" href="index.html" aria-label="Matinee home"><span>Matinee</span><i class="bdot"></i></a>
    <nav aria-label="Primary">
      <a class="on" href="index.html" aria-current="page">At Home</a>
      <span class="soon" title="Coming soon">In Theaters<small>Soon</small></span>
    </nav>
  </div>`;
  NT.footer = () => `
  <footer class="foot">
    <p>Movie data and images from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB. Streaming data provided by JustWatch. Ratings via MDBList, Rotten Tomatoes and IMDb.</p>
  </footer>`;
  // brand dot follows the poster you point at
  NT.live = (c) => document.documentElement.style.setProperty('--live', c || '');
})();
