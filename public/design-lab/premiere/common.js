// Premiere: shared helpers (data, scores, logos, cards, tooltip, icons)
(function () {
  const M = window.MATINEE, I = Object.assign({}, window.MATINEE_ICONS), TONES = window.MATINEE_TONES || {};
  // Bolder popcorn icons (legible at 16px)
  const bucket = (c, w) => `<path d="M5 10h14l-1.8 12H6.8Z" fill="${c}"/><path d="M8.64 10h2.24l.29 12H9.5ZM13.12 10h2.24l-.86 12h-1.67Z" fill="${w || '#fff'}"/><rect x="4.2" y="9" width="15.6" height="2.2" rx="1.1" fill="${w || '#fff'}"/>`;
  I.popcorn = (full) => full
    ? `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="7.4" cy="8" r="3.3" fill="#ffd45e"/><circle cx="12" cy="5.6" r="3.7" fill="#ffe28f"/><circle cx="16.6" cy="8" r="3.3" fill="#ffd45e"/><circle cx="12" cy="9" r="2.6" fill="#ffcb3d"/>${bucket('#fa320a')}</svg>`
    : `<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="translate(4 -.5) rotate(-58 12 15.5)">${bucket('#f4f6f2', '#1fc85a')}</g><circle cx="3.9" cy="14.6" r="2.4" fill="#ffd45e"/><circle cx="5.2" cy="19.6" r="2.2" fill="#ffe28f"/><circle cx="9.6" cy="21" r="1.9" fill="#ffcb3d"/><circle cx="2.6" cy="19.4" r="1.4" fill="#ffe28f"/></svg>`;

  const PM = (window.PM = {});
  PM.M = M;
  PM.FEATURED = ['netflix', 'prime-video', 'apple-tv', 'disney-plus', 'hbo-max', 'hulu'];
  PM.DEFAULT_MINS = { tomatometer: 20, popcornmeter: 500, imdb: 1000 };
  PM.mins = Object.assign({}, PM.DEFAULT_MINS);
  PM.REF = M.movies.reduce((a, m) => (m.home > a ? m.home : a), '0000-00-00'); // snapshot "today"
  PM.KEYS = ['tomatometer', 'popcornmeter', 'imdb'];

  PM.esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  PM.img = (size, p) => (p ? M.imageBase + size + p : '');
  PM.date = (s, o) => new Date(s + 'T12:00:00').toLocaleDateString('en-US', o || { month: 'short', day: 'numeric' });
  PM.runtime = (m) => (m ? `${Math.floor(m / 60)}h ${m % 60}m` : '');
  const dn = new Intl.DisplayNames(['en'], { type: 'language' });
  PM.lang = (c) => { try { return dn.of(c) || c; } catch (e) { return c; } };
  PM.tone = (id) => (window.MATINEE_TONES[id] ? window.MATINEE_TONES[id].a : '#c9a98a');
  PM.byId = (id) => M.movies.find((m) => String(m.id) === String(id));
  PM.num = (n) => n.toLocaleString('en-US');
  PM.ago = (s) => {
    const d = Math.round((new Date(PM.REF + 'T12:00:00') - new Date(s + 'T12:00:00')) / 864e5);
    return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : d + ' days ago';
  };
  PM.year = (m) => (m.theatrical || m.home).slice(0, 4);

  const SC = {
    tomatometer: { label: 'Tomatometer', src: 'Rotten Tomatoes critics', unit: 'reviews', count: 'tomatometerCount', fmt: (v) => v + '%', icon: (v) => I.tomato(v >= 60) },
    popcornmeter: { label: 'Popcornmeter', src: 'Rotten Tomatoes audience', unit: 'ratings', count: 'popcornmeterCount', plus: true, fmt: (v) => v + '%', icon: (v) => I.popcorn(v >= 60) },
    imdb: { label: 'IMDb rating', src: 'IMDb users', unit: 'votes', count: 'imdbVotes', fmt: (v) => Number(v).toFixed(1), icon: () => I.imdb() },
  };
  PM.SC = SC;
  PM.countText = (m, k) => {
    const d = SC[k], c = m.scores[d.count];
    if (c == null) return 'no count';
    return (d.plus ? PM.num(c) + '+' : PM.num(c)) + ' ' + d.unit;
  };
  PM.short = (m, k) => {
    const d = SC[k], c = m.scores[d.count];
    if (c == null) return '';
    const f = (v, u) => { const x = Math.floor(v * (v < 10 ? 10 : 1)) / (v < 10 ? 10 : 1); return (x % 1 ? x.toFixed(1) : String(x)) + u; };
    const t = c < 1000 ? String(c) : c < 1e6 ? f(c / 1000, 'K') : f(c / 1e6, 'M');
    return t + (d.plus ? '+' : '');
  };
  PM.trusted = (m, k) => {
    const v = m.scores[k];
    if (v == null) return false;
    const c = m.scores[SC[k].count];
    return (c == null ? 0 : c) >= PM.mins[k];
  };
  PM.scoreHTML = (m, k, key) => {
    const v = m.scores[k];
    if (v == null) return '';
    const d = SC[k], n = PM.short(m, k);
    return `<span class="sc sc-${k}${PM.trusted(m, k) ? '' : ' dim'}${key ? ' key' : ''}" tabindex="0" role="img" data-id="${m.id}" data-k="${k}" aria-label="${d.label} ${d.fmt(v)}"><i class="si">${d.icon(v)}</i><span class="st"><b>${d.fmt(v)}</b>${n ? `<small>${n}</small>` : ''}</span></span>`;
  };
  PM.scoresHTML = (m, sortKey) => PM.KEYS.map((k) => PM.scoreHTML(m, k, sortKey === k)).join('');

  // order: services the viewer picked, then included-with-subscription, then featured, then catalogue order
  const catalog = M.services.map((s) => s.key);
  PM.orderServices = (m, sel) =>
    m.services.slice().sort((a, b) => {
      const r = (s) => [sel && sel.has(s.key) ? 0 : 1, s.included ? 0 : 1, PM.FEATURED.includes(s.key) ? PM.FEATURED.indexOf(s.key) : 9, catalog.indexOf(s.key) < 0 ? 99 : catalog.indexOf(s.key)];
      const x = r(a), y = r(b);
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
      return 0;
    });
  PM.servicesHTML = (m, sel, max) => {
    const list = PM.orderServices(m, sel);
    max = max || 4;
    const shown = list.length > max ? list.slice(0, max - 1) : list;
    const rest = list.length - shown.length;
    return (
      shown.map((s) => `<img class="lg${sel && sel.has(s.key) ? ' mine' : ''}" src="${PM.img('w92', s.logo)}" alt="${PM.esc(s.name)}" title="${PM.esc(s.name)}" loading="lazy">`).join('') +
      (rest ? `<span class="lg more" title="${PM.esc(list.slice(shown.length).map((s) => s.name).join(', '))}">+${rest}</span>` : '')
    );
  };

  // ---- inline icon set (crisp 1.7px strokes) ----
  const P = (d, extra) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra || ''}>${d}</svg>`;
  PM.ic = {
    chev: P('<path d="m7 10 5 5 5-5"/>', 'width="14" height="14" class="chev"'),
    check: P('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 'width="12" height="12" stroke-width="3"'),
    x: P('<path d="M6 6l12 12M18 6 6 18"/>', 'width="14" height="14"'),
    reset: P('<path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5"/><path d="M4 4v4.5h4.5"/>', 'width="14" height="14"'),
    left: P('<path d="m14 6-6 6 6 6"/>', 'width="18" height="18"'),
    right: P('<path d="m10 6 6 6-6 6"/>', 'width="18" height="18"'),
    plus: P('<path d="M12 5v14M5 12h14"/>', 'width="16" height="16" stroke-width="2"'),
    search: P('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>', 'width="15" height="15"'),
    genre: P('<rect x="3.5" y="4" width="17" height="16" rx="2.5"/><path d="M3.5 9h17M8 4v5M16 4v5M8 15h8" />'),
    globe: P('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.2-3.8-8.5S9.4 5.9 12 3.5Z"/>'),
    sliders: P('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
    sort: P('<path d="M7 5v14M7 19l-3-3M7 19l3-3M17 19V5M17 5l-3 3M17 5l3 3"/>'),
    play: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5Z"/></svg>',
    ext: P('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>', 'width="14" height="14"'),
    clock: P('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', 'width="14" height="14"'),
    cal: P('<rect x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>', 'width="14" height="14"'),
    tv: P('<rect x="3.5" y="5" width="17" height="11.5" rx="2.2"/><path d="M9 20h6M12 16.5V20"/>', 'width="15" height="15"'),
    ticket: P('<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h13A1.5 1.5 0 0 1 20 8.5v1.7a1.8 1.8 0 0 0 0 3.6v1.7a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 15.5v-1.7a1.8 1.8 0 0 0 0-3.6Z"/><path d="M14 7v10" stroke-dasharray="1.6 2.2"/>', 'width="15" height="15"'),
    user: P('<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.8-3.6 3.5-5.5 7-5.5s6.2 1.9 7 5.5"/>', 'width="22" height="22" stroke-width="1.4"'),
  };

  PM.header = (back) => `
  <div class="top wrap">
    <a class="brand" href="index.html" aria-label="Matinee home"><span>Matinee</span><i class="bdot"></i></a>
    <nav aria-label="Primary">
      <a class="on" href="index.html" aria-current="page">At Home</a>
      <span class="soon" title="Coming soon">In Theaters<small>Soon</small></span>
    </nav>
    <p class="tagline">New movies to watch at home, tonight.</p>
  </div>`;
  PM.footer = () => `
  <footer class="foot wrap">
    <div class="foot-brand"><span>Matinee</span><i class="bdot"></i></div>
    <div class="credits">
      <img class="tmdb" src="/tmdb-logo.svg" alt="TMDB" height="12">
      <p>This product uses the TMDB API but is not endorsed or certified by TMDB. Streaming data provided by JustWatch. Ratings via MDBList, Rotten Tomatoes and IMDb.</p>
    </div>
  </footer>`;

  // ---- poster card (grid) ----
  PM.card = (m, o) => {
    o = o || {};
    const d = o.sort === 'theatrical' ? (m.theatrical ? 'Theaters ' + PM.date(m.theatrical) : 'Streaming only') : PM.date(m.home);
    const sc = PM.scoresHTML(m, o.sort);
    const sub = [m.certification, PM.runtime(m.runtime), m.genres[0]].filter(Boolean).join(' · ');
    return `<a class="t" href="detail.html?id=${m.id}" data-id="${m.id}" style="--tone:${PM.tone(m.id)}">
      <div class="p"><img src="${PM.img('w342', m.poster)}" alt="${PM.esc(m.title)} poster" loading="lazy" decoding="async" onload="this.classList.add('ld')">${m.certification ? `<span class="cert-chip">${PM.esc(m.certification)}</span>` : ''}<div class="ov plaque">${sc || '<span class="noscore">No scores yet</span>'}</div></div>
      <div class="cap"><h3>${PM.esc(m.title)}</h3><div class="row"><span class="dt">${d}</span><span class="svcs">${PM.servicesHTML(m, o.sel, 4)}</span></div><p class="sub">${PM.esc(sub)}</p></div></a>`;
  };

  // ---- tooltip (hover, focus, tap) ----
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.setAttribute('role', 'tooltip');
  document.addEventListener('DOMContentLoaded', () => document.body.appendChild(tip));
  let cur = null, timer = null;
  function show(el) {
    const m = PM.byId(el.dataset.id), k = el.dataset.k, d = SC[k], v = m.scores[k];
    const trusted = PM.trusted(m, k);
    tip.innerHTML = `<span class="tt"><i>${d.icon(v)}</i><strong>${d.label} · ${d.fmt(v)}</strong></span><span>${d.src} · ${PM.countText(m, k)}</span>` +
      (trusted ? '' : `<em>Under your ${PM.num(PM.mins[k])}-${d.unit.replace(/s$/, '')} minimum: ignored when filtering and sorting.</em>`);
    tip.classList.add('on');
    const r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = Math.min(Math.max(8, r.left + r.width / 2 - tw / 2), innerWidth - tw - 8);
    let y = r.top - th - 10;
    if (y < 8) y = r.bottom + 10;
    tip.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
    cur = el;
  }
  function hide() { tip.classList.remove('on'); cur = null; clearTimeout(timer); }
  PM.hideTip = hide;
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
})();
