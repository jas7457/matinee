// Living Room: detail page
(function () {
  const { M, esc, img, ic } = LR;
  const id = new URLSearchParams(location.search).get('id') || 1368337;
  const m = LR.byId(id) || LR.byId(1368337);
  document.body.insertAdjacentHTML('afterbegin', LR.header());
  document.title = m.title + ' · Matinee';
  const root = document.getElementById('app');
  root.style.setProperty('--tone', LR.tone(m.id));

  const year = (m.theatrical || m.home).slice(0, 4);
  const bigScore = (k) => {
    const d = LR.SC[k], v = m.scores[k];
    if (v == null) return `<div class="bigsc none"><span class="ico${k === 'imdb' ? ' imdb' : ''}">${d.icon(0)}</span><span class="n">–</span><span class="l">${d.label}</span><span class="c">No score yet</span></div>`;
    const ok = LR.trusted(m, k);
    return `<div class="bigsc${ok ? '' : ' dim'}"><span class="ico${k === 'imdb' ? ' imdb' : ''}">${d.icon(v)}</span><span class="n">${d.fmt(v)}</span><span class="l">${d.label}</span><span class="c"><i class="src">${d.src.replace('Rotten Tomatoes ', 'RT ')} · </i>${LR.countText(m, k)}</span>${ok ? '' : `<span class="warn">Few ${d.unit}: take with salt</span>`}</div>`;
  };

  const stream = m.services.filter((s) => s.included);
  const buy = m.services.filter((s) => s.paid && !s.included);
  const row = (s, note) => `<div class="wrow"><img src="${img('w92', s.logo)}" alt=""><div><b>${esc(s.name)}</b><small>${note}</small></div></div>`;
  const group = (title, list, note) => list.length ? `<div class="wgroup"><h4>${title}</h4>${list.map((s) => row(s, note)).join('')}</div>` : '';

  const ex = [];
  if (m.scores.metacritic != null) ex.push(`<span>Metacritic <b>${m.scores.metacritic}</b></span>`);
  if (m.scores.letterboxd != null) ex.push(`<span>Letterboxd <b>${m.scores.letterboxd.toFixed(1)}</b> / 5</span>`);

  root.innerHTML = `
  <div class="d-wrap">
    <a class="back" href="index.html">${ic.left}At Home</a>
    <div class="d-hero"><img src="${img('w1280', m.backdrop)}" alt=""></div>
    <div class="d-head2">
      <div class="d-poster"><img src="${img('w342', m.poster)}" alt="${esc(m.title)} poster"></div>
      <div class="d-info">
        <div class="d-kicker">${m.certification ? `<span class="cert">${esc(m.certification)}</span>` : ''}<span>${year}</span><span class="dot" style="margin:0"></span><span>${LR.runtime(m.runtime)}</span><span class="dot" style="margin:0"></span><span>${esc(LR.lang(m.language))}</span></div>
        <h1>${esc(m.title)}</h1>
        ${m.tagline ? `<p class="d-tag">${esc(m.tagline)}</p>` : ''}
        <div class="d-genres">${m.genres.map((g) => `<span>${esc(g)}</span>`).join('')}</div>
        <div class="d-scores">${['tomatometer', 'popcornmeter', 'imdb'].map(bigScore).join('')}</div>
        ${ex.length ? `<div class="d-extra">${ex.join('')}</div>` : ''}
        <div class="d-actions">
          ${m.trailer ? `<a class="btn dark" href="https://www.youtube.com/watch?v=${m.trailer}" target="_blank" rel="noopener">${ic.play}Watch trailer</a>` : ''}
          <a class="btn" href="https://www.imdb.com/title/${m.imdbId}/" target="_blank" rel="noopener">IMDb${ic.ext}</a>
        </div>
      </div>
    </div>
    <div class="d-body2">
      <div>
        <h2>The story</h2>
        <p class="d-over">${esc(m.overview)}</p>
        ${m.director && m.director.length ? `<p class="d-dir">Directed by <b>${m.director.map(esc).join(', ')}</b></p>` : ''}
        ${m.cast && m.cast.length ? `<div class="cast"><h2>Cast</h2><div class="cast-row">${m.cast.map((c) => `<div class="cm"><div class="ph">${c.profile ? `<img src="${img('w185', c.profile)}" alt="" loading="lazy">` : `<div class="nop">${esc(c.name[0])}</div>`}</div><b>${esc(c.name)}</b><span>${esc(c.character || '')}</span></div>`).join('')}</div></div>` : ''}
      </div>
      <aside class="watch" aria-labelledby="wTitle">
        <h2 id="wTitle">Where to watch</h2>
        <p class="when2">At home since ${LR.date(m.home, { month: 'long', day: 'numeric', year: 'numeric' })}${m.theatrical ? `<br>In theaters ${LR.date(m.theatrical, { month: 'long', day: 'numeric' })}` : ''}</p>
        ${group('Streaming, included', stream, 'With your subscription')}
        ${group('Rent or buy', buy, 'Pay per title')}
      </aside>
    </div>
    ${LR.footer().replace('class="foot"', 'class="foot" style="padding-left:0;padding-right:0"')}
  </div>`;
})();
