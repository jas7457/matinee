// Premiere: movie page
(function () {
  const { M, esc, img, ic } = PM;
  const id = new URLSearchParams(location.search).get('id') || 1368337;
  const m = PM.byId(id) || PM.byId(1368337);
  document.title = m.title + ' · Matinee';
  const root = document.getElementById('app');
  root.style.setProperty('--tone', PM.tone(m.id));
  document.getElementById('top').innerHTML = PM.header();
  document.getElementById('foot').innerHTML = PM.footer();

  const year = PM.year(m);
  const meta = `<div class="d-meta">${m.certification ? `<span class="cert" title="MPA rating">${esc(m.certification)}</span>` : ''}<span>${year}</span><i></i><span>${PM.runtime(m.runtime)}</span><i></i><span>${esc(PM.lang(m.language))}</span></div>
    <div class="genres">${m.genres.map((g) => `<span class="g">${esc(g)}</span>`).join('')}</div>`;

  // ---- scores ----
  const meterColor = (k, v) => (k === 'imdb' ? '#f5c518' : v >= 60 ? (k === 'tomatometer' ? '#fa320a' : '#ffc233') : '#23c961');
  const bs = (k) => {
    const d = PM.SC[k], v = m.scores[k];
    const ico = `<span class="ico${k === 'imdb' ? ' imdb' : ''}">${d.icon(v == null ? 0 : v)}</span>`;
    const lbl = `<span><b class="lbl">${d.label}</b><span class="src">${d.src}</span></span>`;
    if (v == null) return `<div class="bs none"><div class="top2">${ico}${lbl}</div><div class="big">–</div><div class="meter"></div><div class="cnt"><span>No score yet</span></div></div>`;
    const ok = PM.trusted(m, k), c = m.scores[d.count];
    const w = k === 'imdb' ? v * 10 : v;
    const num = k === 'imdb' ? Number(v).toFixed(1) : v + '<u>%</u>';
    return `<div class="bs${ok ? '' : ' dim'}" style="--mc:${meterColor(k, v)}"><div class="top2">${ico}${lbl}</div>
      <div class="big">${num}${k === 'imdb' ? '<sub>/ 10</sub>' : ''}</div><div class="meter"><i style="width:${w}%"></i></div>
      <div class="cnt"><span><b>${c == null ? '–' : (d.plus ? PM.num(c) + '+' : PM.num(c))}</b> ${d.unit}</span>${ok ? '' : '<span class="few">Few ' + d.unit + '</span>'}</div></div>`;
  };

  // ---- where to watch ----
  const stream = m.services.filter((s) => s.included), buy = m.services.filter((s) => !s.included);
  const grp = (t, sub, l) => l.length ? `<div class="wg"><h4>${t}<small>${l.length}</small></h4>${l.map((s) => `<div class="wr"><img src="${img('w92', s.logo)}" alt=""><div><b>${esc(s.name)}</b><small>${sub}</small></div></div>`).join('')}</div>` : '';
  const gap = m.theatrical ? Math.round((new Date(m.home) - new Date(m.theatrical)) / 864e5) : null;

  // ---- other ratings ----
  const mc = m.scores.metacritic, lb = m.scores.letterboxd;
  const mcCol = mc == null ? '' : mc >= 61 ? '#5fc23a' : mc >= 40 ? '#f2b705' : '#e5392f';
  const more = [];
  if (mc != null) more.push(`<div class="mr"><span class="mk" style="background:${mcCol};${mc >= 40 && mc < 61 ? 'color:#1a1200' : ''}">${mc}</span><div class="mtx"><b>Metacritic</b><small>Metascore, weighted critics</small></div><span class="val">${mc}<small> / 100</small></span></div>`);
  if (lb != null) more.push(`<div class="mr"><span class="mk lbx"><svg viewBox="0 0 30 18" width="28" height="17" aria-hidden="true"><circle cx="8" cy="9" r="6.5" fill="#ff8000"/><circle cx="22" cy="9" r="6.5" fill="#40bcf4"/><circle cx="15" cy="9" r="6.5" fill="#00e054"/><path d="M11 12.8a6.5 6.5 0 0 1 0-7.6 6.5 6.5 0 0 1 0 7.6ZM19 5.2a6.5 6.5 0 0 1 0 7.6 6.5 6.5 0 0 1 0-7.6Z" fill="#fff" opacity=".0"/></svg></span><div class="mtx"><b>Letterboxd</b><small>Average member rating</small></div><span class="val">${lb.toFixed(1)}<small> / 5</small></span></div>`);

  // ---- facts ----
  const dr = m.director && m.director.length ? m.director : [];
  const fact = (icn, t, v, s, cls) => `<div class="f${cls ? ' ' + cls : ''}"><dt>${icn}${t}</dt><dd>${v}${s ? `<small>${s}</small>` : ''}</dd></div>`;
  const facts = [
    fact(ic.user.replace('width="22" height="22"', 'width="14" height="14"'), dr.length > 1 ? 'Directors' : 'Director', dr.length ? esc(dr.join(', ')) : 'Not listed'),
    fact(ic.tv, 'At home', PM.date(m.home, { month: 'short', day: 'numeric', year: 'numeric' }), PM.ago(m.home)),
    fact(ic.ticket, 'In theaters', m.theatrical ? PM.date(m.theatrical, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Streaming original', gap != null && gap > 0 ? gap + ' days before home' : gap === 0 ? 'Same day as home' : ''),
    fact(ic.clock, 'Runtime', PM.runtime(m.runtime) || '–', m.runtime ? m.runtime + ' minutes' : ''),
    fact(ic.globe, 'Original language', esc(PM.lang(m.language))),
    fact(ic.cal, 'Rated', m.certification ? esc(m.certification) : 'Not rated', ''),
  ].join('');

  // ---- related ----
  const rel = M.movies.filter((x) => x.id !== m.id && x.language === 'en')
    .map((x) => ({ x, s: x.genres.filter((g) => m.genres.includes(g)).length * 10 + (x.scores.tomatometer || 0) / 20 }))
    .sort((a, b) => b.s - a.s).slice(0, 8).map((o) => o.x);

  root.innerHTML = `
    <section class="d-hero">
      <img src="${img('w1280', m.backdrop)}" alt="" onload="this.classList.add('ld')">
      <a class="back" href="index.html">${ic.left}At Home</a>
    </section>
    <div class="wrap">
      <div class="stage">
        <div class="pw"><div class="poster3d"><div class="face"><img src="${img('w500', m.poster)}" srcset="${img('w342', m.poster)} 342w, ${img('w500', m.poster)} 500w" sizes="340px" alt="${esc(m.title)} poster"></div></div></div>
        <div class="hd">
          <h1>${esc(m.title)}</h1>
          ${m.tagline ? `<p class="d-tag">${esc(m.tagline)}</p>` : ''}
          <div class="dm">${meta}</div>
        </div>
        <div class="m-meta">${meta}</div>
        <div class="hd2">
          <div class="bscores">${PM.KEYS.map(bs).join('')}</div>
          <div class="acts">
            ${m.trailer ? `<a class="btn hot" href="https://www.youtube.com/watch?v=${m.trailer}" target="_blank" rel="noopener">${ic.play}Watch trailer</a>` : ''}
            <a class="btn" href="https://www.imdb.com/title/${m.imdbId}/" target="_blank" rel="noopener">IMDb page${ic.ext}</a>
          </div>
        </div>
      </div>

      <div class="d-body">
        <div class="ov dsec"><h2>Overview</h2><p class="d-over">${esc(m.overview)}</p></div>
        <div class="facts dsec"><dl>${facts}</dl></div>
        ${m.cast && m.cast.length ? `<div class="cast dsec"><h2>Cast<small>${m.cast.length} billed</small></h2><div class="castg">${m.cast.map((c) => `<div class="cm"><div class="ph2">${c.profile ? `<img src="${img('w185', c.profile)}" alt="" loading="lazy">` : ic.user}</div><div><b>${esc(c.name)}</b><span>${esc(c.character || '')}</span></div></div>`).join('')}</div></div>` : ''}
        <aside>
          <section class="card" aria-labelledby="wt">
            <h2 id="wt">Where to watch</h2>
            <p class="dts"><span>${ic.tv}At home ${PM.date(m.home, { month: 'short', day: 'numeric' })}</span>${m.theatrical ? `<span>${ic.ticket}Theaters ${PM.date(m.theatrical, { month: 'short', day: 'numeric' })}</span>` : ''}</p>
            ${grp('Stream', 'Included with subscription', stream)}${grp('Rent or buy', 'Pay per title', buy)}
            ${m.services.length ? '' : '<p class="nosvc">Not available at home in the US yet.</p>'}
            <span class="jw">Streaming data provided by <a href="https://www.justwatch.com" target="_blank" rel="noopener">JustWatch</a></span>
          </section>
          ${more.length ? `<section class="card more-r" aria-labelledby="mt"><h2 id="mt">More ratings</h2><div style="height:8px"></div>${more.join('')}</section>` : ''}
        </aside>
      </div>

      <section class="related dsec"><div class="sec-h" style="margin-top:20px"><h2>More to watch</h2><span class="sub">Similar genres, new at home</span></div>
        <div class="prail">${rel.map((x) => PM.card(x, {})).join('')}</div></section>
    </div>`;
})();
