// Living Room: home page
(function () {
  const { M, esc, img, ic } = LR;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const KEYS = ['tomatometer', 'popcornmeter', 'imdb'];
  const SORTS = [
    ['new', 'Newest at home'],
    ['theatrical', 'Theatrical date'],
    ['tomatometer', 'Tomatometer'],
    ['popcornmeter', 'Popcornmeter'],
    ['imdb', 'IMDb rating'],
    ['az', 'A to Z'],
  ];
  const STEPS = { tomatometer: [0, 50, 60, 70, 80, 90], popcornmeter: [0, 50, 60, 70, 80, 90], imdb: [0, 5, 6, 7, 8] };
  const MIN_OPTS = { tomatometer: [0, 10, 20, 50, 100], popcornmeter: [0, 100, 250, 500, 1000, 2500], imdb: [0, 500, 1000, 5000, 10000] };
  const MIN_LABEL = { tomatometer: 'Critic reviews', popcornmeter: 'Audience ratings', imdb: 'IMDb votes' };

  const state = { services: new Set(), genres: new Set(), langs: new Set(['en']), min: { tomatometer: 0, popcornmeter: 0, imdb: 0 }, sort: 'new' };

  // ---------- shell ----------
  document.body.insertAdjacentHTML('afterbegin', LR.header('home'));
  const featuredServices = LR.FEATURED.map((k) => M.services.find((s) => s.key === k)).filter(Boolean);
  const moreServices = M.services.filter((s) => !LR.FEATURED.includes(s.key));

  $('#bar').innerHTML = `
    <div class="bar-in">
      <div class="strip" id="strip" role="group" aria-label="My streaming services">
        <span class="strip-label">My services</span>
        ${featuredServices.map((s) => svcBtn(s)).join('')}
        <button class="morebtn" id="moreBtn" aria-haspopup="true" aria-expanded="false">${ic.plus}<span>More</span></button>
      </div>
      <div class="bar-tools">
        <button class="tool langbtn" id="langBtn" title="Original language"><span class="k">Language</span><span id="langLabel">English</span></button>
        <button class="tool" id="sortBtn" aria-haspopup="true" aria-expanded="false" aria-label="Sort">${ic.sort}<span class="lbl"><span class="k">Sort</span><span id="sortLabel">Newest at home</span></span>${ic.chev}</button>
        <button class="tool primary" id="filtersBtn" aria-label="Filters">${ic.sliders}<span class="lbl">Filters</span><span class="badge" id="badge" hidden>0</span></button>
      </div>
    </div>`;

  function svcBtn(s) {
    return `<button class="svc" data-key="${s.key}" aria-pressed="false" title="${esc(s.name)}"><img src="${img('w92', s.logo)}" alt="${esc(s.name)}"><i class="tick">${ic.check}</i></button>`;
  }

  // popover (sort + more services), fixed-positioned so the scrolling strip never clips it
  const pop = document.createElement('div');
  pop.className = 'pop';
  document.body.appendChild(pop);
  let popFor = null;
  function openPop(btn, html, cls) {
    closePop();
    pop.className = 'pop on ' + (cls || '');
    pop.innerHTML = html;
    popFor = btn; btn.setAttribute('aria-expanded', 'true');
    const r = btn.getBoundingClientRect();
    const w = pop.offsetWidth;
    pop.style.top = Math.round(r.bottom + 8) + 'px';
    pop.style.left = Math.round(Math.min(Math.max(10, cls === 'right' ? r.right - w : r.left), innerWidth - w - 10)) + 'px';
  }
  function closePop() {
    if (popFor) popFor.setAttribute('aria-expanded', 'false');
    popFor = null; pop.classList.remove('on');
  }
  document.addEventListener('click', (e) => { if (popFor && !pop.contains(e.target) && !popFor.contains(e.target)) closePop(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closePop(); closeDrawer(); } });
  addEventListener('scroll', () => { if (popFor) closePop(); }, { passive: true });
  addEventListener('resize', closePop);

  $('#sortBtn').addEventListener('click', (e) => {
    if (popFor === e.currentTarget) return closePop();
    openPop(e.currentTarget, `<div class="menu" role="menu">${SORTS.map(([k, l]) => `<button role="menuitemradio" aria-checked="${state.sort === k}" data-sort="${k}"><span>${l}</span>${state.sort === k ? ic.check : ''}</button>`).join('')}</div>`, 'right');
  });
  $('#moreBtn').addEventListener('click', (e) => {
    const b = e.currentTarget;
    if (popFor === b) return closePop();
    openPop(b, `<p class="pop-h">More services</p><div class="more-grid">${moreServices.map((s) => `<button class="more-item${state.services.has(s.key) ? ' on' : ''}" data-key="${s.key}" aria-pressed="${state.services.has(s.key)}"><img src="${img('w92', s.logo)}" alt=""><span>${esc(s.name)}</span><i class="tick">${ic.check}</i></button>`).join('')}</div>`, 'left');
  });
  pop.addEventListener('click', (e) => {
    const s = e.target.closest('[data-sort]');
    if (s) { state.sort = s.dataset.sort; closePop(); update(); return; }
    const m = e.target.closest('.more-item');
    if (m) { toggle(state.services, m.dataset.key); m.classList.toggle('on', state.services.has(m.dataset.key)); m.setAttribute('aria-pressed', state.services.has(m.dataset.key)); update(); }
  });
  $('#strip').addEventListener('click', (e) => {
    const b = e.target.closest('.svc');
    if (b) { toggle(state.services, b.dataset.key); update(); }
  });
  const stripEl = $('#strip');
  const stripEnd = () => stripEl.classList.toggle('end', stripEl.scrollLeft + stripEl.clientWidth >= stripEl.scrollWidth - 4);
  stripEl.addEventListener('scroll', stripEnd, { passive: true });
  addEventListener('resize', stripEnd);
  setTimeout(stripEnd, 0);
  $('#langBtn').addEventListener('click', () => openDrawer('sec-lang'));
  $('#filtersBtn').addEventListener('click', () => openDrawer());

  function toggle(set, v) { set.has(v) ? set.delete(v) : set.add(v); }

  // sticky shadow
  const sentinel = document.createElement('div');
  sentinel.style.cssText = 'height:1px;margin-bottom:-1px';
  $('#bar').before(sentinel);
  new IntersectionObserver(([e]) => $('#bar').classList.toggle('stuck', !e.isIntersecting)).observe(sentinel);

  // ---------- drawer ----------
  const genreCounts = {};
  M.movies.forEach((m) => m.genres.forEach((g) => (genreCounts[g] = (genreCounts[g] || 0) + 1)));
  const langCounts = {};
  M.movies.forEach((m) => (langCounts[m.language] = (langCounts[m.language] || 0) + 1));
  const langs = M.languages.slice().sort((a, b) => (a.code === 'en' ? -1 : b.code === 'en' ? 1 : (langCounts[b.code] || 0) - (langCounts[a.code] || 0) || b.count - a.count));

  document.body.insertAdjacentHTML('beforeend', `
    <div class="scrim" id="scrim"></div>
    <aside class="drawer" id="drawer" role="dialog" aria-modal="true" aria-labelledby="dTitle" aria-hidden="true" tabindex="-1">
      <div class="grab" aria-hidden="true"></div>
      <div class="d-head"><h2 id="dTitle">Filters</h2><button class="icon-btn" id="dClose" aria-label="Close">${ic.x}</button></div>
      <div class="d-body" id="dBody">
        <section id="sec-genre"><h3>Genre</h3><div class="chips" id="genreChips">${M.genres.map((g) => `<button class="chip${genreCounts[g] ? '' : ' none'}" data-genre="${esc(g)}" aria-pressed="false">${esc(g)}</button>`).join('')}</div></section>
        <section id="sec-lang"><h3>Original language</h3><p class="help">Movies are hidden unless their original language is ticked. English is on by default.</p>
          <div class="langs" id="langList">${langs.map((l) => `<label class="lrow${langCounts[l.code] ? '' : ' none'}"><input type="checkbox" value="${l.code}"><span class="box">${ic.check}</span><span class="nm">${esc(LR.lang(l.code))}</span><small>${langCounts[l.code] || 0}</small></label>`).join('')}</div></section>
        <section id="sec-score"><h3>Minimum scores</h3>
          ${KEYS.map((k) => `<div class="step-row" data-k="${k}"><div class="step-name">${LR.SC[k].icon(100)}<span>${LR.SC[k].label}</span></div><div class="seg" role="radiogroup" aria-label="Minimum ${LR.SC[k].label}">${STEPS[k].map((v) => `<button role="radio" data-v="${v}" aria-checked="false">${v === 0 ? 'Any' : k === 'imdb' ? v + '.0+' : v + '%'}</button>`).join('')}</div></div>`).join('')}
        </section>
        <details class="adv" id="adv"><summary><span>Advanced: review-count minimums</span>${ic.chev}</summary>
          <p class="help">Only trust a score once it has at least this many reviews. Thinner scores are dimmed on the posters and ignored when filtering and sorting.</p>
          ${KEYS.map((k) => `<label class="min-row"><span class="step-name">${LR.SC[k].icon(100)}<span>${MIN_LABEL[k]}</span></span><span class="sel"><select data-min="${k}">${MIN_OPTS[k].map((n) => `<option value="${n}"${n === LR.DEFAULT_MINS[k] ? ' selected' : ''}>${n === 0 ? 'No minimum' : LR.num(n) + (k === 'popcornmeter' ? '+' : '+')}</option>`).join('')}</select>${ic.chev}</span></label>`).join('')}
        </details>
      </div>
      <div class="d-foot"><button class="link" id="dReset">Reset all</button><button class="cta" id="dShow">Show movies</button></div>
    </aside>`);

  function openDrawer(sec) {
    document.body.classList.add('drawer-open');
    $('#drawer').setAttribute('aria-hidden', 'false');
    LR.hideTip(); closePop();
    const body = $('#dBody');
    if (sec) { const t = document.getElementById(sec); body.scrollTo({ top: t.offsetTop - 8, behavior: 'smooth' }); }
    else body.scrollTop = 0;
    setTimeout(() => $('#drawer').focus({ preventScroll: true }), 50);
  }
  function closeDrawer() {
    document.body.classList.remove('drawer-open');
    $('#drawer').setAttribute('aria-hidden', 'true');
  }
  $('#scrim').addEventListener('click', closeDrawer);
  $('#dClose').addEventListener('click', closeDrawer);
  $('#dShow').addEventListener('click', closeDrawer);
  $('#dReset').addEventListener('click', resetAll);

  $('#genreChips').addEventListener('click', (e) => { const b = e.target.closest('.chip'); if (b) { toggle(state.genres, b.dataset.genre); update(); } });
  $('#langList').addEventListener('change', (e) => {
    const c = e.target; toggle(state.langs, c.value);
    if (!state.langs.size) { state.langs.add(c.value); }
    update();
  });
  $('#sec-score').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-v]'); if (!b) return;
    state.min[b.closest('.step-row').dataset.k] = Number(b.dataset.v); update();
  });
  $('#adv').addEventListener('change', (e) => { const s = e.target.closest('select'); if (s) { LR.mins[s.dataset.min] = Number(s.value); update(); } });

  function resetAll() {
    state.services.clear(); state.genres.clear(); state.langs = new Set(['en']);
    state.min = { tomatometer: 0, popcornmeter: 0, imdb: 0 };
    Object.assign(LR.mins, LR.DEFAULT_MINS);
    update();
  }

  // ---------- filtering / sorting ----------
  function passes(m, skipLang) {
    if (!skipLang && !state.langs.has(m.language)) return false;
    if (state.services.size && !m.services.some((s) => state.services.has(s.key))) return false;
    if (state.genres.size && !m.genres.some((g) => state.genres.has(g))) return false;
    for (const k of KEYS) if (state.min[k] > 0 && !(LR.trusted(m, k) && m.scores[k] >= state.min[k])) return false;
    return true;
  }
  function sorted(list) {
    const a = list.slice(), t = (x, y) => x.title.localeCompare(y.title);
    const by = (k) => (x, y) => {
      const xv = LR.trusted(x, k) ? x.scores[k] : -1, yv = LR.trusted(y, k) ? y.scores[k] : -1;
      return yv - xv || t(x, y);
    };
    switch (state.sort) {
      case 'theatrical': return a.sort((x, y) => (y.theatrical || '').localeCompare(x.theatrical || '') || t(x, y));
      case 'az': return a.sort(t);
      case 'new': return a.sort((x, y) => y.home.localeCompare(x.home) || t(x, y));
      default: return a.sort(by(state.sort));
    }
  }

  // ---------- render ----------
  function card(m) {
    const d = state.sort === 'theatrical'
      ? (m.theatrical ? 'Theaters ' + LR.date(m.theatrical) : 'Streaming only')
      : 'Home ' + LR.date(m.home);
    return `<a class="card" href="detail.html?id=${m.id}" style="--tone:${LR.tone(m.id)}">
      <div class="poster"><img src="${img('w342', m.poster)}" alt="${esc(m.title)} poster" loading="lazy" decoding="async"><div class="scores">${LR.scoresHTML(m) || '<span class="noscore">No scores yet</span>'}</div></div>
      <h3>${esc(m.title)}</h3>
      <p class="sub">${d}<span class="dot"></span>${LR.runtime(m.runtime)}</p>
      <div class="svcs">${LR.servicesHTML(m, state.services, 6)}</div></a>`;
  }
  function feature(m) {
    const note = m.tagline ? esc(m.tagline) : esc(m.overview);
    return `<a class="fcard" href="detail.html?id=${m.id}" style="--tone:${LR.tone(m.id)}">
      <div class="fimg"><img src="${img('w780', m.backdrop)}" alt="" loading="lazy" decoding="async"><span class="when">${LR.date(m.home)}</span><div class="scores">${LR.scoresHTML(m)}</div></div>
      <div class="ftxt"><h3>${esc(m.title)}</h3><p class="fnote${m.tagline ? ' tag' : ''}">${note}</p>
      <div class="frow"><span class="sub">${[m.certification, LR.runtime(m.runtime), m.genres.slice(0, 2).join(', ')].filter(Boolean).join(' · ')}</span><span class="svcs">${LR.servicesHTML(m, state.services, 4)}</span></div></div></a>`;
  }

  function activeFilterCount() {
    let n = state.genres.size;
    n += KEYS.filter((k) => state.min[k] > 0).length;
    if (state.langs.size !== 1 || !state.langs.has('en')) n++;
    n += KEYS.filter((k) => LR.mins[k] !== LR.DEFAULT_MINS[k]).length ? 1 : 0;
    return n;
  }
  function langText() {
    const names = Array.from(state.langs).map(LR.lang);
    return names.length === 1 ? names[0] : names.length === 2 ? names.join(' + ') : names[0] + ' + ' + (names.length - 1);
  }

  function update() {
    // controls
    $$('.svc').forEach((b) => { const on = state.services.has(b.dataset.key); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    $('#strip').classList.toggle('has-sel', state.services.size > 0);
    $('#moreBtn').classList.toggle('on', Array.from(state.services).some((k) => !LR.FEATURED.includes(k)));
    $('#sortLabel').textContent = SORTS.find((s) => s[0] === state.sort)[1];
    $('#langLabel').textContent = langText();
    $('#langBtn').classList.toggle('changed', !(state.langs.size === 1 && state.langs.has('en')));
    const n = activeFilterCount();
    $('#badge').hidden = !n; $('#badge').textContent = n;
    $('#filtersBtn').classList.toggle('active', n > 0);
    $$('.chip[data-genre]').forEach((c) => { const on = state.genres.has(c.dataset.genre); c.classList.toggle('on', on); c.setAttribute('aria-pressed', on); });
    $$('#langList input').forEach((i) => (i.checked = state.langs.has(i.value)));
    $$('.step-row').forEach((r) => $$('button', r).forEach((b) => { const on = Number(b.dataset.v) === state.min[r.dataset.k]; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }));
    $$('select[data-min]').forEach((s) => (s.value = LR.mins[s.dataset.min]));

    const list = sorted(M.movies.filter((m) => passes(m)));
    const hiddenByLang = M.movies.filter((m) => passes(m, true) && !state.langs.has(m.language)).length;

    // feature row: only on the default browse view
    const pure = state.sort === 'new' && !state.genres.size && !state.services.size && KEYS.every((k) => state.min[k] === 0);
    const refT = new Date(LR.REF + 'T12:00:00').getTime();
    const feats = pure
      ? M.movies.filter((m) => state.langs.has(m.language) && m.backdrop && (refT - new Date(m.home + 'T12:00:00').getTime()) / 864e5 <= 7)
          .sort((a, b) => b.home.localeCompare(a.home) || (b.scores.tomatometer || 0) - (a.scores.tomatometer || 0)).slice(0, 6)
      : [];
    $('#featured').hidden = !feats.length;
    if (feats.length) {
      $('#fsub').textContent = `Landed at home since ${LR.date(new Date(refT - 7 * 864e5).toISOString().slice(0, 10))}`;
      $('#frow').innerHTML = feats.map(feature).join('');
    }

    $('#count').textContent = `${list.length} ${list.length === 1 ? 'movie' : 'movies'}`;
    $('#title').textContent = pure || !feats.length ? 'At home' : 'At home';
    const chips = [];
    chips.push(`<button class="fchip lang" data-act="lang"><span>Original language</span> ${esc(langText())}${ic.chev}</button>`);
    state.genres.forEach((g) => chips.push(`<button class="fchip on" data-act="genre" data-v="${esc(g)}">${esc(g)}${ic.x}</button>`));
    KEYS.forEach((k) => { if (state.min[k] > 0) chips.push(`<button class="fchip on" data-act="min" data-v="${k}"><i class="ico">${LR.SC[k].icon(100)}</i>${k === 'imdb' ? state.min[k] + '.0' : state.min[k] + '%'}+${ic.x}</button>`); });
    if (n || state.services.size) chips.push(`<button class="fchip reset" data-act="reset">Reset</button>`);
    $('#chips').innerHTML = chips.join('');
    $('#hint').innerHTML = hiddenByLang ? `<button class="link" data-act="lang">${hiddenByLang} more in other languages</button>` : '';

    const grid = $('#grid');
    if (list.length) {
      grid.className = 'grid';
      grid.innerHTML = list.map(card).join('');
      $('#empty').hidden = true;
    } else {
      grid.className = ''; grid.innerHTML = '';
      const e = $('#empty'); e.hidden = false;
      e.innerHTML = `<div class="e-art" aria-hidden="true"><svg viewBox="0 0 120 80" width="120" height="80"><rect x="14" y="30" width="92" height="38" rx="14" fill="#e9dfd0"/><rect x="6" y="38" width="22" height="34" rx="10" fill="#dfd2bf"/><rect x="92" y="38" width="22" height="34" rx="10" fill="#dfd2bf"/><rect x="26" y="20" width="68" height="26" rx="12" fill="#eee5d7"/><rect x="22" y="66" width="5" height="10" rx="2" fill="#b9a88f"/><rect x="93" y="66" width="5" height="10" rx="2" fill="#b9a88f"/></svg></div>
        <h3>Nothing on the couch for that</h3>
        <p>${hiddenByLang ? `${hiddenByLang} ${hiddenByLang === 1 ? 'movie matches' : 'movies match'} if you include other original languages.` : 'No movie matches every filter at once. Try loosening a score minimum or clearing a genre.'}</p>
        <div class="e-act">${hiddenByLang ? `<button class="cta sm" data-act="alllang">Include all languages</button>` : ''}<button class="cta sm ghost" data-act="reset">Reset filters</button></div>`;
    }
    $('#dShow').textContent = list.length ? `Show ${list.length} ${list.length === 1 ? 'movie' : 'movies'}` : 'No matches';
    $('#dShow').disabled = false;
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    const act = a.dataset.act;
    if (act === 'reset') resetAll();
    else if (act === 'genre') { state.genres.delete(a.dataset.v); update(); }
    else if (act === 'min') { state.min[a.dataset.v] = 0; update(); }
    else if (act === 'lang') openDrawer('sec-lang');
    else if (act === 'alllang') { M.languages.forEach((l) => state.langs.add(l.code)); update(); }
  });

  // feature row arrows
  const frow = $('#frow');
  const slide = (d) => frow.scrollBy({ left: d * (frow.clientWidth * 0.8), behavior: 'smooth' });
  $('#fprev').innerHTML = ic.left; $('#fnext').innerHTML = ic.right;
  $('#fprev').addEventListener('click', () => slide(-1));
  $('#fnext').addEventListener('click', () => slide(1));
  const fArrows = () => { $('#fprev').disabled = frow.scrollLeft < 8; $('#fnext').disabled = frow.scrollLeft + frow.clientWidth > frow.scrollWidth - 8; };
  frow.addEventListener('scroll', fArrows, { passive: true });
  new MutationObserver(fArrows).observe(frow, { childList: true });
  addEventListener('resize', fArrows);

  $('#page').insertAdjacentHTML('beforeend', LR.footer());
  update();
  fArrows();
  if (location.hash === '#filters') openDrawer();
})();
