// Daylight: detail page
(function () {
  const { M, esc, img, ic } = NT;
  const id = new URLSearchParams(location.search).get('id') || 1368337;
  const m = NT.byId(id) || NT.byId(1368337);
  document.title = m.title + ' · Matinee';
  document.getElementById('top').innerHTML = NT.header();
  const root = document.getElementById('app');
  root.style.setProperty('--tone', NT.tone(m.id));

  const year = (m.theatrical || m.home).slice(0, 4);
  const fmtD = (s) => NT.date(s, { month: 'short', day: 'numeric', year: 'numeric' });
  const BAR = { tomatometer: (v) => (v >= 60 ? '#fa320a' : '#1fb35a'), popcornmeter: (v) => (v >= 60 ? '#f5a524' : '#1fb35a'), imdb: () => '#f5c518' };

  const big = (k) => {
    const d = NT.SC[k], v = m.scores[k];
    const ico = `<span class="ico${k === 'imdb' ? ' imdb' : ''}">${d.icon(v == null ? 0 : v)}</span>`;
    const top = `<div class="sb-top">${ico}<span><b>${d.label}</b><small>${d.src}</small></span></div>`;
    if (v == null) return `<div class="sb none">${top}<div class="sb-mid"><span class="sb-n">–</span><span class="sb-c">No score yet</span></div><div class="sb-bar"><i></i></div></div>`;
    const ok = NT.trusted(m, k), c = m.scores[d.count];
    const num = k === 'imdb' ? `${Number(v).toFixed(1)}<span class="of">/10</span>` : `${v}<sup>%</sup>`;
    const pct = k === 'imdb' ? v * 10 : v;
    return `<div class="sb${ok ? '' : ' dim'}">${top}
      <div class="sb-mid"><span class="sb-n">${num}</span><span class="sb-c"><b>${c == null ? '–' : (d.plus ? NT.num(c) + '+' : NT.num(c))}</b>${d.unit}</span></div>
      <div class="sb-bar"><i style="width:${pct}%;--bc:${BAR[k](v)}"></i></div>
      ${ok ? '' : `<div class="few">${ic.info}<span>Under your ${NT.num(NT.mins[k])}-${d.unit.replace(/s$/, '')} minimum</span></div>`}</div>`;
  };

  const mc = m.scores.metacritic, lb = m.scores.letterboxd;
  const mcCol = mc == null ? '' : mc >= 61 ? '#22a559' : mc >= 40 ? '#f0ad00' : '#e5484d';
  const lbIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="7" cy="12" r="4.6" fill="#ff8000"/><circle cx="17" cy="12" r="4.6" fill="#40bcf4"/><path d="M12 7.9a4.6 4.6 0 0 1 0 8.2 4.6 4.6 0 0 1 0-8.2Z" fill="#00e054"/></svg>';
  const alsoRated = `<div class="sb alsor">
    <div class="ar">${mc == null ? '<span class="mcb" style="background:var(--soft);color:var(--faint)">–</span>' : `<span class="mcb" style="background:${mcCol}">${mc}</span>`}<span class="at"><b>Metacritic</b><small>${mc == null ? 'No score yet' : 'Weighted critic average'}</small></span></div>
    <div class="ar"><span class="lbx">${lbIcon}</span><span class="at"><b>${lb == null ? 'Letterboxd' : `Letterboxd <span style="font-weight:700">${lb.toFixed(1)}</span>`}</b>${lb == null ? '<small>No score yet</small>' : `<small><span class="stars">★★★★★<i style="width:${(lb / 5) * 100}%">★★★★★</i></span> out of 5</small>`}</span></div></div>`;

  const stream = m.services.filter((s) => s.included), buy = m.services.filter((s) => !s.included);
  const grp = (t, l, n, mine) => l.length ? `<div class="wg"><h4>${t}<em>${l.length}</em></h4>${l.map((s) => `<div class="wr"><img src="${img('w154', s.logo)}" alt=""><div><b>${esc(s.name)}</b><small>${n}</small></div><span class="go">${ic.ext}</span></div>`).join('')}</div>` : '';

  // release timeline
  let rel;
  if (m.theatrical && m.theatrical < m.home) {
    const days = Math.round((new Date(m.home) - new Date(m.theatrical)) / 864e5);
    rel = `<div class="tl-t" data-d="${days} days"><i></i><i></i></div><div class="tl-l"><div><b>${fmtD(m.theatrical)}</b><small>In theaters</small></div><div><b>${fmtD(m.home)}</b><small>At home</small></div></div>`;
  } else {
    rel = `<div class="solo"><div><b>${fmtD(m.home)}</b><small>At home</small></div>${m.theatrical ? `<div style="text-align:right"><b>${fmtD(m.theatrical)}</b><small>In theaters</small></div>` : '<div style="text-align:right"><small>Never in theaters</small><small>Straight to streaming</small></div>'}</div>`;
  }

  const facts = [
    ['Directed by', m.director && m.director.length ? esc(m.director.join(', ')) : 'Unknown'],
    ['Original language', esc(NT.lang(m.language))],
    ['Runtime', NT.runtime(m.runtime) || '–'],
    ['Rated', m.certification ? esc(m.certification) : 'Not rated'],
    ['At home', NT.date(m.home, { month: 'short', day: 'numeric', year: 'numeric' })],
    ['In theaters', m.theatrical ? NT.date(m.theatrical, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Streaming only'],
    ['Genres', esc(m.genres.slice(0, 2).join(', ') || '–')],
    ['IMDb', `<a href="https://www.imdb.com/title/${m.imdbId}/" target="_blank" rel="noopener">${m.imdbId}</a>`],
  ];

  // more like this: shared genres, then critic score
  const like = M.movies.filter((o) => o.id !== m.id).map((o) => ({ o, s: o.genres.filter((g) => m.genres.includes(g)).length * 100 + (o.language === m.language ? 50 : 0) + (o.scores.tomatometer || 0) / 10 }))
    .filter((x) => x.s >= 100).sort((a, b) => b.s - a.s).slice(0, 5).map((x) => x.o);

  const trailer = m.trailer ? `<section class="card tcard"><h2>Trailer</h2><a class="trail" href="https://www.youtube.com/watch?v=${m.trailer}" target="_blank" rel="noopener" aria-label="Watch the trailer on YouTube"><img src="https://i.ytimg.com/vi/${m.trailer}/maxresdefault.jpg" alt="" onerror="this.onerror=null;this.src='${img('w780', m.backdrop)}'"><span class="pl">${ic.playBig}</span><span class="tc">Watch on YouTube</span></a></section>` : '';

  root.innerHTML = `
    <section class="dh">
      <div class="dh-bg"><img src="${img('w1280', m.backdrop)}" alt="" onload="this.classList.add('ld')"><a class="back" href="index.html">${ic.left}At Home</a></div>
      <div class="wrap">
        <div class="dh-in" id="dhin">
          <div class="pw"><div class="poster" id="poster"><img src="${img('w500', m.poster)}" alt="${esc(m.title)} poster"></div></div>
          <div class="d-info">
            <h1>${esc(m.title)}</h1>
            ${m.tagline ? `<p class="d-tag">${esc(m.tagline)}</p>` : ''}
            <div class="d-meta">${m.certification ? `<span class="cert">${esc(m.certification)}</span>` : ''}<span>${year}</span><i></i><span>${NT.runtime(m.runtime)}</span><i></i><span>${esc(NT.lang(m.language))}</span></div>
          </div>
          <div class="d-extra">
            <div class="d-genres">${m.genres.map((g) => `<span>${esc(g)}</span>`).join('')}</div>
            <div class="d-act">
              ${m.trailer ? `<a class="btn ink" href="https://www.youtube.com/watch?v=${m.trailer}" target="_blank" rel="noopener">${ic.play}Watch trailer</a>` : ''}
              <a class="btn" href="https://www.imdb.com/title/${m.imdbId}/" target="_blank" rel="noopener">IMDb${ic.ext}</a>
            </div>
          </div>
          <div class="scores"><div class="sgrid">${NT.KEYS.map(big).join('')}</div>${alsoRated}</div>
          <div class="d-main">
            <section class="blk"><h2>Overview</h2><p class="over">${esc(m.overview)}</p>
              <div class="facts">${facts.map(([k, v]) => `<div class="fact"><small>${k}</small><b>${v}</b></div>`).join('')}</div>
            </section>
            ${m.cast && m.cast.length ? `<section class="blk"><h2>Cast <small>${m.cast.length} billed</small></h2><div class="cast">${m.cast.map((c) => `<div class="cm"><div class="ph2">${c.profile ? `<img src="${img('w185', c.profile)}" alt="" loading="lazy">` : `<div class="nop">${esc(c.name[0])}</div>`}</div><div><b>${esc(c.name)}</b><span>${esc(c.character || '')}</span></div></div>`).join('')}</div></section>` : ''}
            ${like.length ? `<section class="blk"><h2>More like this</h2><div class="more-grid">${like.map((o) => `<a class="mm t" href="detail.html?id=${o.id}"><div class="p"><img src="${img('w342', o.poster)}" alt="" loading="lazy" onload="this.classList.add('ld')"><div class="ov">${['tomatometer', 'popcornmeter', 'imdb'].map((k) => NT.scoreHTML(o, k)).join('')}</div></div><div class="cap"><h3>${esc(o.title)}</h3><div class="row"><span class="dt">${NT.date(o.home)}</span></div></div></a>`).join('')}</div></section>` : ''}
          </div>
          <aside class="d-side"><div class="stick">
            <section class="card wcard" aria-labelledby="wt"><h2 id="wt">Where to watch</h2><p class="sub">Available now in the United States</p>
              ${grp('Stream', stream, 'Included with subscription')}
              ${grp('Rent or buy', buy, 'Pay per title')}
              ${!stream.length && !buy.length ? '<div class="wg"><p class="sub">Not available at home yet.</p></div>' : ''}
            </section>
            <section class="card rel"><h2>Release</h2>${rel}</section>
            ${trailer}
          </div></aside>
        </div>
      </div>
    </section>
    ${NT.footer()}`;

  // pointer-driven depth on the poster (desktop only)
  const hero = document.getElementById('dhin'), poster = document.getElementById('poster');
  if (matchMedia('(hover: hover) and (min-width: 761px)').matches) {
    hero.addEventListener('pointermove', (e) => {
      const r = poster.getBoundingClientRect();
      const dx = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / 600));
      const dy = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / 500));
      poster.classList.add('live');
      poster.style.transform = `rotate(-2deg) rotateY(${(9 + dx * 7).toFixed(2)}deg) rotateX(${(2 - dy * 5).toFixed(2)}deg)`;
    });
    hero.addEventListener('pointerleave', () => { poster.classList.remove('live'); poster.style.transform = ''; });
  }
})();
