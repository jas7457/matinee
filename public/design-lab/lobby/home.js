// Lobby: home page (hero carousel, services strip, filter bar, rail, grid)
(function () {
  const { M, esc, img, ic } = LB;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const KEYS = LB.KEYS;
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
  const state = { services: new Set(), genres: new Set(), langs: new Set(['en']), min: { tomatometer: 0, popcornmeter: 0, imdb: 0 }, sort: 'new' };

  const featured = LB.FEATURED.map((k) => M.services.find((s) => s.key === k)).filter(Boolean);
  const others = M.services.filter((s) => !LB.FEATURED.includes(s.key));
  const svcByKey = {};
  M.services.forEach((s) => (svcByKey[s.key] = s));

  const genreCount = {}, langCount = {};
  M.movies.forEach((m) => { m.genres.forEach((g) => (genreCount[g] = (genreCount[g] || 0) + 1)); langCount[m.language] = (langCount[m.language] || 0) + 1; });
  const langs = M.languages.slice().sort((a, b) => (a.code === 'en' ? -1 : b.code === 'en' ? 1 : (langCount[b.code] || 0) - (langCount[a.code] || 0) || b.count - a.count));

  // ======================================================= HERO
  const heroList = M.movies
    .filter((m) => m.language === 'en' && m.backdrop && m.poster)
    .sort((a, b) => b.home.localeCompare(a.home) || (b.scores.imdbVotes || 0) - (a.scores.imdbVotes || 0))
    .slice(0, 5);
  let hi = 0;

  function heroScore(m, k) {
    const d = LB.SC[k], v = m.scores[k];
    if (v == null) return `<div class="hs none"><i class="hi">${d.icon(0)}</i><div><b>–</b><span class="hl">${d.label}</span><span class="hc">No score yet</span></div></div>`;
    const c = m.scores[d.count];
    return `<div class="hs${LB.trusted(m, k) ? '' : ' dim'}"><i class="hi hi-${k}">${d.icon(v)}</i><div><b>${d.fmt(v)}</b><span class="hl">${d.label}</span><span class="hc">${c == null ? 'No count' : LB.countText(m, k)}</span></div></div>`;
  }
  function slideHTML(m, i) {
    const next = heroList[(i + 1) % heroList.length];
    const onList = m.services.filter((s) => s.included);
    const logos = (onList.length ? onList : m.services).slice(0, 5);
    const cert = m.certification ? `<span class="cert">${esc(m.certification)}</span>` : '';
    return `<article class="slide${i === 0 ? ' on' : ''}" data-i="${i}" role="group" aria-roledescription="slide" aria-label="${i + 1} of ${heroList.length}"${i ? ' aria-hidden="true" inert' : ''}>
      <div class="bg"><img src="${img('w1280', m.backdrop)}" alt="" ${i === 0 ? 'fetchpriority="high"' : ''}></div>
      <div class="slide-in">
        <div class="copy">
          <p class="eyebrow"><i></i>New at home<b>${LB.date(m.home)}</b></p>
          <h2 class="h-title"><a href="detail.html?id=${m.id}">${esc(m.title)}</a></h2>
          ${m.tagline ? `<p class="h-tag">${esc(m.tagline)}</p>` : ''}
          <div class="infoline">${cert}<span>${LB.year(m)}</span><span>${LB.runtime(m.runtime)}</span><span>${esc(LB.lang(m.language))}</span></div>
          <p class="h-genres">${m.genres.map(esc).join('<i></i>')}</p>
          <div class="h-scores">${KEYS.map((k) => heroScore(m, k)).join('')}</div>
          <div class="h-actions">
            <a class="btn primary" href="detail.html?id=${m.id}">Details${ic.arrow}</a>
            ${m.trailer ? `<a class="btn" href="https://www.youtube.com/watch?v=${m.trailer}" target="_blank" rel="noopener">${ic.play}Trailer</a>` : ''}
            <span class="h-on"><span>Watch on</span>${logos.map((s) => `<img src="${img('w92', s.logo)}" alt="${esc(s.name)}" title="${esc(s.name)}">`).join('')}${m.services.length > logos.length ? `<em>+${m.services.length - logos.length}</em>` : ''}</span>
          </div>
        </div>
        <div class="side">
          <a class="pstack" href="detail.html?id=${m.id}" aria-label="${esc(m.title)} details" tabindex="-1">
            <span class="pback"><img src="${img('w342', next.poster)}" alt=""></span>
            <span class="pfront"><img src="${img('w500', m.poster)}" alt="${esc(m.title)} poster"></span>
          </a>
          <div class="hctl">
            <button class="rb" data-step="-1" aria-label="Previous">${ic.left}</button>
            <div class="bars" role="tablist">${heroList.map((x, j) => `<button class="bar-i${j === i ? ' on' : ''}" data-go="${j}" role="tab" aria-selected="${j === i}" aria-label="${esc(x.title)}"><i></i></button>`).join('')}</div>
            <button class="rb" data-step="1" aria-label="Next">${ic.right}</button>
          </div>
        </div>
      </div>
    </article>`;
  }
  const hero = $('#hero');
  hero.innerHTML = `<div class="hero-top">${LB.header('over')}</div><div class="slides">${heroList.map(slideHTML).join('')}</div>`;
  function go(n) {
    hi = (n + heroList.length) % heroList.length;
    $$('.slide', hero).forEach((s, i) => {
      const on = i === hi;
      s.classList.toggle('on', on);
      s.setAttribute('aria-hidden', on ? 'false' : 'true');
      if (on) s.removeAttribute('inert'); else s.setAttribute('inert', '');
    });
  }
  hero.addEventListener('click', (e) => {
    const s = e.target.closest('[data-step]'), g = e.target.closest('[data-go]');
    if (s) go(hi + Number(s.dataset.step));
    else if (g) go(Number(g.dataset.go));
  });
  let tx = null, ty = null;
  hero.addEventListener('touchstart', (e) => { tx = e.touches[0].clientX; ty = e.touches[0].clientY; }, { passive: true });
  hero.addEventListener('touchend', (e) => {
    if (tx == null) return;
    const dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) go(hi + (dx < 0 ? 1 : -1));
    tx = null;
  }, { passive: true });
  document.addEventListener('keydown', (e) => {
    if (open || e.target.closest('input,select,textarea') || scrollY > hero.offsetHeight * 0.7) return;
    if (e.key === 'ArrowRight') go(hi + 1);
    if (e.key === 'ArrowLeft') go(hi - 1);
  });

  // ======================================================= STATE HELPERS
  const same = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
  const langDefault = () => same(state.langs, new Set(['en']));
  const minsDefault = () => KEYS.every((k) => LB.mins[k] === LB.DEFAULT_MINS[k]);
  const scoresActive = () => KEYS.some((k) => state.min[k] > 0) || !minsDefault();
  const filtersActive = () => state.services.size || state.genres.size || scoresActive();
  const anyActive = () => filtersActive() || !langDefault();
  const fmtMin = (k, v) => (k === 'imdb' ? v.toFixed(1) : v + '%') + '+';

  // ======================================================= SERVICES STRIP
  const strip = $('#strip');
  function renderStrip() {
    const n = state.services.size;
    const extra = [...state.services].filter((k) => !LB.FEATURED.includes(k)).length;
    strip.innerHTML = `<div class="strip-in">
      <div class="strip-h"><h2>Your services</h2>
        <p id="stripNote">${n ? `Showing movies on ${n} ${n === 1 ? 'service' : 'services'}. <button class="txt" data-clear="services">Clear</button>` : 'Tap the ones you pay for.'}</p></div>
      <div class="svc-row" role="group" aria-label="Featured services">
        ${featured.map((s) => {
          const on = state.services.has(s.key);
          return `<button class="svc${on ? ' on' : ''}" data-svc="${s.key}" aria-pressed="${on}" title="${esc(s.name)}"><img src="${img('w92', s.logo)}" alt=""><span>${esc(s.name)}</span><i class="ck">${ic.check}</i></button>`;
        }).join('')}
        <button class="svc more${extra ? ' on' : ''}" data-menu="services" aria-haspopup="dialog" aria-expanded="${!!(open && open.name === 'services')}" title="More services"><i class="mi">${ic.plus}</i><span>More</span>${extra ? `<i class="ck num">${extra}</i>` : ''}</button>
      </div></div>`;
  }

  // ======================================================= FILTER BAR + POPOVERS
  $('#bar').innerHTML = `<div class="bar-in">
      <div class="menus" id="menus" role="toolbar" aria-label="Filters and sort"></div>
      <div class="bar-end"><span class="bcount" id="bcount"></span><button class="reset" id="resetBtn" hidden>${ic.reset}<span>Reset</span></button></div>
    </div>`;
  const pop = document.createElement('div');
  pop.className = 'pop'; pop.id = 'pop'; pop.setAttribute('role', 'dialog');
  const shade = document.createElement('div');
  shade.className = 'shade';
  document.body.append(shade, pop);
  let open = null; // { name, from }

  function renderBar() {
    const sv = [...state.services].map((k) => svcByKey[k]).filter(Boolean);
    const gen = [...state.genres];
    const ln = [...state.langs].map(LB.lang);
    const sc = KEYS.filter((k) => state.min[k] > 0);
    const btn = (name, icon, cls, label, val) =>
      `<button class="mb${cls ? ' ' + cls : ''}${open && open.name === name ? ' open' : ''}" data-menu="${name}" aria-haspopup="dialog" aria-expanded="${!!(open && open.name === name)}"><i class="mi">${icon}</i><span class="l">${label}</span>${val || ''}<i class="cv">${ic.chev}</i></button>`;
    $('#menus').innerHTML =
      btn('services', ic.tv, sv.length ? 'on' : '', 'Services', sv.length ? `<span class="v stack">${sv.slice(0, 3).map((s) => `<img src="${img('w92', s.logo)}" alt="${esc(s.name)}">`).join('')}${sv.length > 3 ? `<em>+${sv.length - 3}</em>` : ''}</span>` : '<span class="v dflt">All</span>') +
      btn('genre', ic.film, gen.length ? 'on' : '', 'Genre', `<span class="v${gen.length ? '' : ' dflt'}">${gen.length === 0 ? 'All' : gen.length === 1 ? esc(gen[0]) : gen.length + ' selected'}</span>`) +
      btn('language', ic.globe, langDefault() ? 'dfl' : 'on', 'Language', `<span class="v${langDefault() ? ' lang-d' : ''}">${esc(ln.length > 2 ? ln[0] + ' +' + (ln.length - 1) : ln.join(', '))}</span>`) +
      btn('scores', ic.sliders, scoresActive() ? 'on' : '', 'Scores', sc.length ? `<span class="v ic">${sc.map((k) => `<i>${LB.SC[k].icon(100)}${fmtMin(k, state.min[k])}</i>`).join('')}</span>` : !minsDefault() ? '<span class="v">custom</span>' : '<span class="v dflt">Any</span>') +
      '<span class="sep"></span>' +
      btn('sort', ic.sort, '', 'Sort', `<span class="v">${SORTS.find((s) => s[0] === state.sort)[1]}</span>`);
    $('#resetBtn').hidden = !anyActive();
  }

  const tile = (s, big) => {
    const on = state.services.has(s.key);
    return `<button class="stile${big ? ' big' : ''}${on ? ' on' : ''}" data-svc="${s.key}" aria-pressed="${on}"><img src="${img('w92', s.logo)}" alt=""><span>${esc(s.name)}</span><i class="ck">${ic.check}</i></button>`;
  };
  const row = (attr, val, label, on, count) => `<button class="crow${on ? ' on' : ''}" ${attr}="${esc(val)}" role="checkbox" aria-checked="${on}"><i class="box">${ic.check}</i><span>${esc(label)}</span>${count != null ? `<small>${count}</small>` : ''}</button>`;
  const head = (t, clearAttr, show) => `<div class="ph"><b>${t}</b>${show ? `<button class="txt" ${clearAttr}>Clear</button>` : '<span></span>'}</div>`;

  function content(name) {
    if (name === 'services' && open && open.from === 'strip') {
      const n = others.filter((o) => state.services.has(o.key)).length;
      return head('More services', 'data-clear="services"', state.services.size) +
        `<div class="pb"><p class="note">Everything else we track. Pick any that you subscribe to or rent from.${n ? ' ' + n + ' selected.' : ''}</p><div class="tiles2">${others.map((s) => tile(s)).join('')}</div></div>`;
    }
    if (name === 'services') {
      return head('My services', 'data-clear="services"', state.services.size) +
        `<div class="pb"><div class="tiles">${featured.map((s) => tile(s, true)).join('')}</div><p class="sm">More services</p><div class="tiles2">${others.map((s) => tile(s)).join('')}</div></div>`;
    }
    if (name === 'genre') {
      return head('Genre', 'data-clear="genre"', state.genres.size) +
        `<div class="pb"><div class="cols">${M.genres.map((g) => row('data-genre', g, g, state.genres.has(g), genreCount[g] || 0)).join('')}</div></div>`;
    }
    if (name === 'language') {
      return head('Original language', 'data-clear="language"', !langDefault()) +
        `<div class="pb"><p class="note">Only movies originally made in a ticked language are shown. English is the default, so foreign-language films stay hidden until you add them.</p><div class="cols one">${langs.map((l) => row('data-lang', l.code, LB.lang(l.code), state.langs.has(l.code), langCount[l.code] || 0)).join('')}</div></div>`;
    }
    if (name === 'scores') {
      return head('Minimum scores', 'data-clear="scores"', scoresActive()) +
        `<div class="pb">${KEYS.map((k) => {
          const sl = SLIDER[k], v = state.min[k], p = (v / sl.max) * 100;
          return `<div class="srow" data-k="${k}"><div class="sl"><span class="sn">${LB.SC[k].icon(100)}<b>${LB.SC[k].label}</b></span><output>${v ? fmtMin(k, v) : 'Any'}</output></div><input type="range" min="0" max="${sl.max}" step="${sl.step}" value="${v}" style="--p:${p}%" aria-label="Minimum ${LB.SC[k].label}"></div>`;
        }).join('')}
        <div class="trust"><p><b>Only trust scores with at least</b><span>Thinner scores are dimmed and skipped when filtering or sorting.</span></p>
        <div class="mins">${KEYS.map((k) => `<label><span class="sn">${LB.SC[k].icon(100)}${LB.SC[k].noun}</span><span class="sel"><select data-min="${k}">${MIN_OPTS[k].map((n) => `<option value="${n}"${n === LB.mins[k] ? ' selected' : ''}>${n === 0 ? 'No minimum' : LB.num(n)}</option>`).join('')}</select>${ic.chev}</span></label>`).join('')}</div></div></div>`;
    }
    if (name === 'sort') {
      return `<div class="pb sortlist" role="radiogroup">${SORTS.map(([k, l]) => `<button class="srt${state.sort === k ? ' on' : ''}" role="radio" aria-checked="${state.sort === k}" data-sort="${k}"><span>${l}</span>${state.sort === k ? ic.check : ''}</button>`).join('')}</div>`;
    }
    return '';
  }
  const widths = { services: 450, genre: 380, language: 320, scores: 410, sort: 240 };
  const anchor = () => {
    if (!open) return null;
    if (open.from === 'strip') return $('.svc.more');
    const b = $(`.mb[data-menu="${open.name}"]`);
    return b && b.offsetParent ? b : $('.svc.more');
  };
  function renderPop(keepScroll) {
    if (!open) return;
    const sc = keepScroll && $('.pb', pop) ? $('.pb', pop).scrollTop : 0;
    const n = current().length;
    pop.innerHTML = '<i class="grab" aria-hidden="true"></i>' + content(open.name) + `<button class="sheet-done" data-close>Show ${n} ${n === 1 ? 'movie' : 'movies'}</button>`;
    if (sc) $('.pb', pop).scrollTop = sc;
    place();
  }
  function place() {
    if (!open) return;
    const a = anchor();
    if (!a) return;
    const r = a.getBoundingClientRect();
    const w = Math.min(widths[open.name], innerWidth - 20);
    pop.style.width = w + 'px';
    pop.style.top = Math.round(r.bottom + 10) + 'px';
    const x = open.from === 'strip' ? r.right - w : r.left;
    pop.style.left = Math.round(Math.min(Math.max(10, x), innerWidth - w - 10)) + 'px';
    pop.style.maxHeight = Math.max(280, innerHeight - r.bottom - 24) + 'px';
  }
  function openMenu(name, from) {
    if (open && open.name === name && open.from === from) return closeMenu();
    LB.hideTip();
    open = { name, from };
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
    const mb = e.target.closest('.mb, .svc.more');
    if (mb) return openMenu(mb.dataset.menu, mb.classList.contains('svc') ? 'strip' : 'bar');
    if (e.target.closest('[data-close]') || e.target === shade) return closeMenu();
    if (open && !e.composedPath().includes(pop)) closeMenu();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { closeMenu(); } });
  addEventListener('resize', () => open && renderPop(true));
  addEventListener('scroll', () => { if (open && innerWidth > 700) place(); }, { passive: true });

  const toggle = (set, v) => (set.has(v) ? set.delete(v) : set.add(v));
  const clearOf = (c) => {
    if (c === 'services') state.services.clear();
    if (c === 'genre') state.genres.clear();
    if (c === 'language') state.langs = new Set(['en']);
    if (c === 'scores') { state.min = { tomatometer: 0, popcornmeter: 0, imdb: 0 }; Object.assign(LB.mins, LB.DEFAULT_MINS); }
  };
  strip.addEventListener('click', (e) => {
    const t = e.target.closest('[data-svc],[data-clear]');
    if (!t) return;
    if (t.dataset.svc) toggle(state.services, t.dataset.svc);
    else clearOf(t.dataset.clear);
    update(true);
  });
  pop.addEventListener('click', (e) => {
    const t = e.target.closest('[data-svc],[data-genre],[data-lang],[data-sort],[data-clear]');
    if (!t) return;
    if (t.dataset.svc) toggle(state.services, t.dataset.svc);
    else if (t.dataset.genre) toggle(state.genres, t.dataset.genre);
    else if (t.dataset.lang) { toggle(state.langs, t.dataset.lang); if (!state.langs.size) state.langs.add(t.dataset.lang); }
    else if (t.dataset.sort) { state.sort = t.dataset.sort; update(); return closeMenu(); }
    else if (t.dataset.clear) clearOf(t.dataset.clear);
    update(true);
  });
  pop.addEventListener('input', (e) => {
    const r = e.target.closest('input[type=range]'); if (!r) return;
    const rw = r.closest('.srow'), k = rw.dataset.k, v = Number(r.value);
    state.min[k] = v;
    r.style.setProperty('--p', (v / SLIDER[k].max) * 100 + '%');
    $('output', rw).textContent = v ? fmtMin(k, v) : 'Any';
    update(false, true);
  });
  pop.addEventListener('change', (e) => {
    const s = e.target.closest('select[data-min]'); if (!s) return;
    LB.mins[s.dataset.min] = Number(s.value); update(true);
  });
  $('#resetBtn').addEventListener('click', resetAll);
  function resetAll() {
    state.services.clear(); state.genres.clear(); state.langs = new Set(['en']);
    state.min = { tomatometer: 0, popcornmeter: 0, imdb: 0 };
    Object.assign(LB.mins, LB.DEFAULT_MINS);
    update(true);
  }

  // Services button in the sticky bar appears once the big strip has scrolled away
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([en]) => {
      document.body.classList.toggle('strip-gone', !en.isIntersecting && en.boundingClientRect.bottom < 0);
    }, { threshold: 0 }).observe(strip);
  }

  // ======================================================= FILTERING
  function passes(m, skipLang) {
    if (!skipLang && !state.langs.has(m.language)) return false;
    if (state.services.size && !m.services.some((s) => state.services.has(s.key))) return false;
    if (state.genres.size && !m.genres.some((g) => state.genres.has(g))) return false;
    for (const k of KEYS) if (state.min[k] > 0 && !(LB.trusted(m, k) && m.scores[k] >= state.min[k])) return false;
    return true;
  }
  function sorted(list) {
    const a = list.slice(), t = (x, y) => x.title.localeCompare(y.title);
    const by = (k) => (x, y) => (LB.trusted(y, k) ? y.scores[k] : -1) - (LB.trusted(x, k) ? x.scores[k] : -1) || t(x, y);
    switch (state.sort) {
      case 'theatrical': return a.sort((x, y) => (y.theatrical || '').localeCompare(x.theatrical || '') || t(x, y));
      case 'az': return a.sort(t);
      case 'new': return a.sort((x, y) => y.home.localeCompare(x.home) || t(x, y));
      default: return a.sort(by(state.sort));
    }
  }
  const current = () => sorted(M.movies.filter((m) => passes(m)));
  const REFT = new Date(LB.REF + 'T12:00:00');
  const daysAgo = (m) => Math.round((REFT - new Date(m.home + 'T12:00:00')) / 864e5);

  // ======================================================= RAIL + GRID
  function railCard(m) {
    const meta = [m.certification, LB.runtime(m.runtime), m.genres.slice(0, 2).join(', ')].filter(Boolean).map(esc).join('<i></i>');
    return `<a class="rc" href="detail.html?id=${m.id}">
      <div class="rc-img"><img src="${img('w780', m.backdrop)}" alt="${esc(m.title)}" loading="lazy" onload="this.classList.add('ld')"><span class="rc-date">${LB.date(m.home)}</span></div>
      <div class="rc-body"><h3>${esc(m.title)}</h3><p class="rc-meta">${meta}</p>
      <div class="rc-foot"><span class="scs">${LB.scoresHTML(m) || '<span class="noscore">No scores yet</span>'}</span><span class="svcs">${LB.servicesHTML(m, state.services, 4)}</span></div></div></a>`;
  }
  function renderRail() {
    const sec = $('#railSec');
    const list = M.movies.filter((m) => daysAgo(m) <= 7 && state.langs.has(m.language)).sort((a, b) => b.home.localeCompare(a.home) || (b.scores.imdbVotes || 0) - (a.scores.imdbVotes || 0));
    if (filtersActive() || !list.length) { sec.hidden = true; return; }
    const oldest = list[list.length - 1].home;
    const was = sec.hidden || !$('.rail', sec);
    sec.hidden = false;
    const keep = $('.rail', sec) ? $('.rail', sec).scrollLeft : 0;
    sec.innerHTML = `<div class="sec-h"><div><h2>New this week</h2><p>${list.length} landed at home ${LB.date(oldest)} to ${LB.date(LB.REF)}</p></div>
      <div class="arrows"><button class="rb" data-rail="-1" aria-label="Scroll left">${ic.left}</button><button class="rb" data-rail="1" aria-label="Scroll right">${ic.right}</button></div></div>
      <div class="rail" tabindex="-1">${list.map(railCard).join('')}</div>`;
    const rail = $('.rail', sec);
    rail.scrollLeft = keep;
    const sync = () => {
      const [l, r] = $$('.rb', sec);
      l.disabled = rail.scrollLeft < 4;
      r.disabled = rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 4;
      sec.classList.toggle('noscroll', rail.scrollWidth <= rail.clientWidth + 4);
    };
    rail.addEventListener('scroll', sync, { passive: true });
    sync(); requestAnimationFrame(sync);
  }
  $('#railSec').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rail]'); if (!b) return;
    const rail = $('.rail', $('#railSec'));
    const card = $('.rc', rail);
    rail.scrollBy({ left: Number(b.dataset.rail) * (card.offsetWidth + 16) * (innerWidth > 900 ? 2 : 1), behavior: 'smooth' });
  });

  function tile2(m) {
    const d = state.sort === 'theatrical' ? (m.theatrical ? 'Theaters ' + LB.date(m.theatrical) : 'Streaming only') : LB.date(m.home);
    const sc = LB.scoresHTML(m, state.sort);
    return `<a class="t" href="detail.html?id=${m.id}" data-id="${m.id}">
      <div class="p"><img src="${img('w342', m.poster)}" alt="${esc(m.title)} poster" loading="lazy" decoding="async" onload="this.classList.add('ld')"><div class="ov" data-n="${KEYS.filter((k) => m.scores[k] != null).length}">${sc || '<span class="noscore">No scores yet</span>'}</div></div>
      <div class="cap"><h3>${esc(m.title)}</h3><div class="row"><span class="dt">${d}</span><span class="svcs">${LB.servicesHTML(m, state.services, 4)}</span></div></div></a>`;
  }

  function update(rerenderPop, keepPop) {
    renderStrip(); renderBar(); renderRail();
    const list = current();
    const hidden = M.movies.filter((m) => passes(m, true) && !state.langs.has(m.language)).length;
    const n = `${list.length} ${list.length === 1 ? 'movie' : 'movies'}`;
    $('#bcount').innerHTML = `<b>${list.length}</b> ${list.length === 1 ? 'movie' : 'movies'}`;
    $('#gTitle').textContent = anyActive() ? 'Matching your filters' : 'At home';
    $('#gSub').textContent = `${n}, sorted by ${SORTS.find((s) => s[0] === state.sort)[1].toLowerCase()}`;
    $('#gHint').innerHTML = hidden ? `<button class="lnk" data-act="alllang">+${hidden} in other languages</button>` : '';

    const grid = $('#grid');
    if (list.length) {
      grid.innerHTML = list.map(tile2).join(''); $('#empty').hidden = true;
    } else {
      grid.innerHTML = ''; const e = $('#empty'); e.hidden = false;
      e.innerHTML = `<svg viewBox="0 0 64 48" width="64" height="48" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="6" y="6" width="52" height="36" rx="4"/><path d="M6 15h52M6 33h52M16 6v9M26 6v9M36 6v9M46 6v9M16 33v9M26 33v9M36 33v9M46 33v9" opacity=".55"/></svg>
        <h3>Nothing's playing</h3>
        <p>${hidden ? `${hidden} ${hidden === 1 ? 'movie matches' : 'movies match'} if you include other original languages.` : 'No movie passes every filter at once. Loosen a score, or clear a genre.'}</p>
        <div class="e-act">${hidden ? '<button class="btn" data-act="alllang">Include all languages</button>' : ''}<button class="btn ghost" data-act="reset">Reset filters</button></div>`;
    }
    if (open && rerenderPop && !keepPop) renderPop(true);
    else if (open && keepPop) { const b = $('.sheet-done', pop); if (b) b.textContent = `Show ${list.length} ${list.length === 1 ? 'movie' : 'movies'}`; }
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'reset') resetAll();
    if (a.dataset.act === 'alllang') { M.languages.forEach((l) => state.langs.add(l.code)); update(true); }
  });

  $('#page').insertAdjacentHTML('beforeend', LB.footer());
  update();
  const h = location.hash.slice(1);
  if (['services', 'genre', 'language', 'scores', 'sort'].includes(h)) openMenu(h, 'bar');
})();
