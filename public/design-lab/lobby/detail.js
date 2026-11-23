// Lobby: movie page (layered hero, scores, dense body)
(function () {
  const { M, esc, img, ic } = LB;
  const id = new URLSearchParams(location.search).get('id') || 1368337;
  const m = LB.byId(id) || LB.byId(1368337);
  document.title = m.title + ' · Matinee';

  const day = 864e5;
  const dt = (s) => new Date(s + 'T12:00:00');
  const full = { month: 'short', day: 'numeric', year: 'numeric' };
  const REF = dt(LB.REF);

  // ---------- hero scores ----------
  const bigScore = (k) => {
    const d = LB.SC[k], v = m.scores[k];
    const icon = `<span class="${k === 'imdb' ? 'imdb' : ''}">${d.icon(v == null ? 0 : v)}</span>`;
    if (v == null) return `<div class="ds none"><div class="ds-top">${icon}${d.label}</div><span class="ds-n">–</span><span class="ds-c">No score yet</span><div class="ds-m"></div></div>`;
    const ok = LB.trusted(m, k);
    const pct = k === 'imdb' ? v * 10 : v;
    const num = k === 'imdb' ? v.toFixed(1) + '<small>/10</small>' : v + '<small>%</small>';
    return `<div class="ds${ok ? '' : ' dim'}"><div class="ds-top">${icon}${d.label}</div><span class="ds-n">${num}</span><span class="ds-c">${LB.countText(m, k)}${ok ? '' : ' · <span class="few">few, take with salt</span>'}</span><div class="ds-m"><i style="width:${pct}%"></i></div></div>`;
  };

  // ---------- where to watch ----------
  const stream = m.services.filter((s) => s.included);
  const buy = m.services.filter((s) => s.paid && !s.included);
  const grp = (t, l, n) => l.length ? `<div class="wg"><h4>${t}</h4>${l.map((s) => `<div class="wr"><img src="${img('w92', s.logo)}" alt=""><div><b>${esc(s.name)}</b><small>${n}</small></div></div>`).join('')}</div>` : '';
  const watch = `<section class="card s-watch" aria-labelledby="wt"><h2 id="wt">Where to watch</h2>${grp('Stream', stream, 'Included with subscription')}${grp('Rent or buy', buy, 'Pay per title')}${!stream.length && !buy.length ? '<p class="none-w">Not available to watch at home yet.</p>' : ''}</section>`;

  // ---------- dates ----------
  const since = Math.round((REF - dt(m.home)) / day);
  const gapDays = m.theatrical ? Math.round((dt(m.home) - dt(m.theatrical)) / day) : null;
  const dates = `<section class="card s-dates"><h2>Release dates</h2><div class="tl">
      ${m.theatrical ? `<div class="tl-i"><small>In theaters</small><b>${LB.date(m.theatrical, full)}</b></div>` : ''}
      <div class="tl-i now"><small>At home</small><b>${LB.date(m.home, full)}</b></div></div>
      <p class="tl-gap">${gapDays != null && gapDays > 0 ? `<b>${gapDays} days</b> from theaters to your couch. ` : m.theatrical ? '' : 'Skipped theaters: made for home. '}${since <= 0 ? 'Landing today.' : `Landed ${since} ${since === 1 ? 'day' : 'days'} ago.`}</p></section>`;

  // ---------- facts ----------
  const facts = `<section class="card s-facts"><h2>Details</h2><dl class="facts">
      ${m.director && m.director.length ? `<div><dt>Director</dt><dd>${m.director.map(esc).join(', ')}</dd></div>` : ''}
      ${m.certification ? `<div><dt>Rated</dt><dd>${esc(m.certification)}</dd></div>` : ''}
      <div><dt>Runtime</dt><dd>${LB.runtime(m.runtime)}</dd></div>
      <div><dt>Original language</dt><dd>${esc(LB.lang(m.language))}</dd></div>
      <div><dt>Genres</dt><dd>${m.genres.map(esc).join(', ')}</dd></div>
      <div><dt>IMDb</dt><dd><a href="https://www.imdb.com/title/${m.imdbId}/" target="_blank" rel="noopener">${m.imdbId}${ic.ext}</a></dd></div></dl></section>`;

  // ---------- overview + credits ----------
  const starring = (m.cast || []).slice(0, 3).map((c) => c.name);
  const credits = `<div class="credits">
      ${m.director && m.director.length ? `<div class="cr"><i>${ic.film}</i><div><small>Directed by</small><b>${m.director.map(esc).join(', ')}</b></div></div>` : ''}
      ${starring.length ? `<div class="cr"><i>${ic.star}</i><div><small>Starring</small><b>${starring.map(esc).join(', ')}</b></div></div>` : ''}
      <div class="cr"><i>${ic.clock}</i><div><small>Runtime</small><b>${LB.runtime(m.runtime)}</b></div></div></div>`;
  const over = `<section class="block s-over"><div class="bh"><h2>The story</h2></div><p class="d-over">${esc(m.overview)}</p>${credits}</section>`;

  const trailer = m.trailer ? `<a class="block trailer s-trailer" href="https://www.youtube.com/watch?v=${m.trailer}" target="_blank" rel="noopener" aria-label="Watch the ${esc(m.title)} trailer on YouTube"><img src="${img('w1280', m.backdrop)}" alt="" loading="lazy"><span class="pl">${ic.playBig}</span><span class="tc"><b>Watch the trailer</b><span>YouTube${ic.ext}</span></span></a>` : '';

  const cast = m.cast && m.cast.length ? `<section class="block s-cast"><div class="bh"><h2>Cast</h2><span>${m.cast.length} billed</span></div><div class="cast">${m.cast.map((c) => `<div class="cm"><div class="ph2">${c.profile ? `<img src="${img('w185', c.profile)}" alt="${esc(c.name)}" loading="lazy">` : `<div class="nop">${esc(c.name[0])}</div>`}</div><b>${esc(c.name)}</b><span>${esc(c.character || '')}</span></div>`).join('')}</div></section>` : '';

  // ---------- ratings in detail ----------
  const rrow = (k) => {
    const d = LB.SC[k], v = m.scores[k];
    const cls = v == null ? ' none' : LB.trusted(m, k) ? '' : ' dim';
    return `<div class="rrow${cls}"><span class="ri ${k === 'imdb' ? 'imdb' : ''}">${d.icon(v == null ? 0 : v)}</span><div><b>${d.label}</b><small>${d.src.replace('Rotten Tomatoes ', 'RT ')} · ${v == null ? 'no score yet' : LB.countText(m, k)}</small></div><div class="mt">${v == null ? '' : `<i style="width:${k === 'imdb' ? v * 10 : v}%"></i>`}</div><div class="rv">${v == null ? '–' : d.fmt(v)}</div></div>`;
  };
  let verdict = '';
  const t = m.scores.tomatometer, p = m.scores.popcornmeter;
  if (t != null && p != null) {
    const diff = p - t, a = Math.abs(diff);
    const txt = a <= 8 ? '<b>Critics and audiences agree.</b> Both sides land within a few points of each other.'
      : diff > 0 ? `<b>Audiences like it more than critics.</b> The Popcornmeter runs ${a} points above the Tomatometer.`
      : `<b>Critics like it more than audiences.</b> The Tomatometer runs ${a} points above the Popcornmeter.`;
    verdict = `<div class="verdict"><span class="gap">${a <= 8 ? '≈' : (diff > 0 ? '+' : '−') + a}</span><p>${txt}</p></div>`;
  }
  const mc = m.scores.metacritic, lb = m.scores.letterboxd;
  const mcBg = mc >= 61 ? '#4fae2a' : mc >= 40 ? '#e0a800' : '#e03030';
  const stars = (v) => Array.from({ length: 5 }, (_, i) => `<span class="${i < Math.round(v) ? '' : 'off'}">${ic.star}</span>`).join('');
  const minis = (mc != null || lb != null) ? `<div class="mc-ls">
      ${mc != null ? `<div class="mini"><span class="badge" style="background:${mcBg}">${mc}</span><div><b>Metacritic</b><small>Weighted critic average, out of 100</small></div></div>` : ''}
      ${lb != null ? `<div class="mini"><span class="lb"><svg viewBox="0 0 40 24" width="36" height="22" aria-hidden="true"><circle cx="9" cy="12" r="7.5" fill="#ff8000"/><circle cx="20" cy="12" r="7.5" fill="#00e054"/><circle cx="31" cy="12" r="7.5" fill="#40bcf4"/></svg></span><div><b>Letterboxd ${lb.toFixed(1)} <span style="color:var(--tx3);font-weight:500">/ 5</span></b><div class="st5">${stars(lb)}</div></div></div>` : ''}
    </div>` : '';
  const ratings = `<section class="block s-ratings"><div class="bh"><h2>Ratings in detail</h2><span>Bars are out of 100</span></div><div class="rt">${LB.KEYS.map(rrow).join('')}</div>${verdict}</section>`;
  const moreRatings = minis ? `<section class="card s-more"><h2>More ratings</h2>${minis}</section>` : '';

  // ---------- more like this ----------
  const related = M.movies
    .filter((x) => x.id !== m.id && x.language === m.language)
    .map((x) => ({ x, n: x.genres.filter((g) => m.genres.includes(g)).length }))
    .filter((r) => r.n > 0)
    .sort((a, b) => b.n - a.n || (b.x.scores.tomatometer || 0) - (a.x.scores.tomatometer || 0))
    .slice(0, 6).map((r) => r.x);
  const tile = (x) => `<a class="t" href="detail.html?id=${x.id}"><div class="p"><img src="${img('w342', x.poster)}" alt="${esc(x.title)} poster" loading="lazy" onload="this.classList.add('ld')"><div class="ov" data-n="${LB.KEYS.filter((k) => x.scores[k] != null).length}">${LB.scoresHTML(x) || '<span class="noscore">No scores yet</span>'}</div></div><div class="cap"><h3>${esc(x.title)}</h3><div class="row"><span class="dt">${LB.date(x.home)}</span><span class="svcs">${LB.servicesHTML(x, null, 4)}</span></div></div></a>`;
  const relatedHTML = related.length ? `<section class="related"><div class="bh"><h2>More like this</h2><span>Shares ${esc(m.genres[0])}${m.genres[1] ? ' / ' + esc(m.genres[1]) : ''} and more</span></div><div class="wall">${related.map(tile).join('')}</div></section>` : '';

  // ---------- assemble ----------
    document.getElementById('app').innerHTML = `
    <section class="d-hero">
      <div class="bg"><img src="${img('w1280', m.backdrop)}" alt=""></div>
      <div class="hero-top">${LB.header('over')}</div>
      <div class="d-in">
        <a class="btn sm back" href="index.html">${ic.back}At Home</a>
        <div class="d-poster"><div class="pstack"><span class="pback"><img src="${img('w342', m.poster)}" alt=""></span><span class="pfront"><img src="${img('w500', m.poster)}" alt="${esc(m.title)} poster"></span></div></div>
        <div class="d-copy">
          <p class="eyebrow"><i></i>At home since ${LB.date(m.home, full)}${m.theatrical ? `<b>In theaters ${LB.date(m.theatrical)}</b>` : ''}</p>
          <h1 class="d-title">${esc(m.title)}</h1>
          ${m.tagline ? `<p class="d-tag">${esc(m.tagline)}</p>` : ''}
          <div class="infoline">${m.certification ? `<span class="cert">${esc(m.certification)}</span>` : ''}<span>${LB.year(m)}</span><span>${LB.runtime(m.runtime)}</span><span>${esc(LB.lang(m.language))}</span></div>
          <p class="d-genres">${m.genres.map(esc).join('<i></i>')}</p>
          <div class="d-scores">${LB.KEYS.map(bigScore).join('')}</div>
          <div class="d-actions">
            ${m.trailer ? `<a class="btn primary" href="https://www.youtube.com/watch?v=${m.trailer}" target="_blank" rel="noopener">${ic.play}Watch trailer</a>` : ''}
            <a class="btn" href="https://www.imdb.com/title/${m.imdbId}/" target="_blank" rel="noopener">IMDb${ic.ext}</a>
          </div>
        </div>
      </div>
    </section>
    <div class="d-body">
      <div class="col-l">${watch}${moreRatings}${dates}${facts}</div>
      <div class="col-r">${over}${trailer}${cast}${ratings}</div>
    </div>
    ${relatedHTML}
    ${LB.footer()}`;
})();
