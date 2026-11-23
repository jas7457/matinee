// Night: detail page
(function () {
  const { M, esc, img, ic } = NT;
  const id = new URLSearchParams(location.search).get('id') || 1368337;
  const m = NT.byId(id) || NT.byId(1368337);
  document.title = m.title + ' · Matinee';
  document.querySelector('.bar-in').innerHTML = NT.header();
  document.documentElement.style.setProperty('--live', NT.tone(m.id));
  const root = document.getElementById('app');
  root.style.cssText = `--tone:${NT.tone(m.id)};--tm:${NT.toneD(m.id)}`;

  const year = (m.theatrical || m.home).slice(0, 4);
  const bs = (k) => {
    const d = NT.SC[k], v = m.scores[k];
    const ico = `<span class="ico${k === 'imdb' ? ' imdb' : ''}">${d.icon(v == null ? 0 : v)}</span>`;
    if (v == null) return `<div class="bs none">${ico}<span class="n">–</span><span class="t2"><b>${d.label}</b>No score yet</span></div>`;
    const ok = NT.trusted(m, k);
    return `<div class="bs${ok ? '' : ' dim'}">${ico}<span class="n">${d.fmt(v)}</span><span class="t2"><b>${d.label}</b>${d.src.replace('Rotten Tomatoes ', 'RT ')} · ${NT.countText(m, k)}${ok ? '' : `<br><span class="few">Few ${d.unit}, take with salt</span>`}</span></div>`;
  };
  const extra = [];
  if (m.scores.metacritic != null) extra.push(`Metacritic <b>${m.scores.metacritic}</b>`);
  if (m.scores.letterboxd != null) extra.push(`Letterboxd <b>${m.scores.letterboxd.toFixed(1)}</b>`);

  const stream = m.services.filter((s) => s.included), buy = m.services.filter((s) => s.paid && !s.included);
  const grp = (t, l, n) => l.length ? `<div class="wg"><h4>${t}</h4>${l.map((s) => `<div class="wr"><img src="${img('w92', s.logo)}" alt=""><div><b>${esc(s.name)}</b><small>${n}</small></div></div>`).join('')}</div>` : '';

  root.innerHTML = `
    <section class="d-hero">
      <img src="${img('w1280', m.backdrop)}" alt="" onload="this.classList.add('ld')">
      <div class="in">
        <a class="back" href="index.html">${ic.left}At Home</a>
        <h1>${esc(m.title)}</h1>
        ${m.tagline ? `<p class="d-tag">${esc(m.tagline)}</p>` : ''}
        <div class="d-meta">${m.certification ? `<span class="cert">${esc(m.certification)}</span>` : ''}<span>${year}</span><i></i><span>${NT.runtime(m.runtime)}</span><i></i><span>${esc(NT.lang(m.language))}</span></div>
        <p class="d-genres">${esc(m.genres.join('  ·  '))}</p>
      </div>
    </section>
    <div class="d-wrap">
      <div class="d-bar">
        ${['tomatometer', 'popcornmeter', 'imdb'].map(bs).join('')}
        <div class="d-act">
          ${m.trailer ? `<a class="btn hot" href="https://www.youtube.com/watch?v=${m.trailer}" target="_blank" rel="noopener">${ic.play}Trailer</a>` : ''}
          <a class="btn" href="https://www.imdb.com/title/${m.imdbId}/" target="_blank" rel="noopener">IMDb${ic.ext}</a>
        </div>
      </div>
      <div class="d-cols">
        <div>
          <div class="sec"><h2>Overview</h2><p class="d-over">${esc(m.overview)}</p>
            <div class="d-credits">${m.director && m.director.length ? `<span>Directed by <b>${m.director.map(esc).join(', ')}</b></span>` : ''}${extra.map((e) => `<span>${e}</span>`).join('')}</div>
          </div>
          ${m.cast && m.cast.length ? `<div class="sec cast"><h2>Cast</h2><div class="cast-row">${m.cast.map((c) => `<div class="cm"><div class="ph2">${c.profile ? `<img src="${img('w185', c.profile)}" alt="" loading="lazy">` : `<div class="nop">${esc(c.name[0])}</div>`}</div><b>${esc(c.name)}</b><span>${esc(c.character || '')}</span></div>`).join('')}</div></div>` : ''}
        </div>
        <aside class="watch" aria-labelledby="wt">
          <h2 id="wt">Where to watch</h2>
          <p class="dts">At home since ${NT.date(m.home, { month: 'short', day: 'numeric', year: 'numeric' })}${m.theatrical ? `<br>In theaters ${NT.date(m.theatrical, { month: 'short', day: 'numeric' })}` : ''}</p>
          ${grp('Stream', stream, 'Included with subscription')}
          ${grp('Rent or buy', buy, 'Pay per title')}
        </aside>
      </div>
      ${NT.footer().replace('class="foot"', 'class="foot" style="padding-left:0;padding-right:0"')}
    </div>`;
})();
