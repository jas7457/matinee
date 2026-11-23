/* Swiss: movie detail */
(function () {
  const { D, IMG, esc, SC, fmtFull, dateParts, hm, langName, icon, initTip } = SW;
  const id = +new URLSearchParams(location.search).get('id') || 1368337;
  const m = D.movies.find((x) => x.id === id) || D.movies.find((x) => x.id === 1368337);
  document.title = m.title + ' — Matinee';
  const hd = dateParts(m.home), th = dateParts(m.theatrical);
  const year = (th || hd).year;

  const scoreCell = (t) => {
    const s = SC[t], v = m.scores[s.key], n = m.scores[s.count];
    const big = v == null ? '–' : (t === 'imdb' ? v.toFixed(1) : v) + (s.unit ? '<i>' + s.unit + '</i>' : '');
    const sub = v == null ? 'No score yet' : '<b>' + (n == null ? '' : fmtFull(n) + (s.plus ? '+' : '') + '</b> ' + s.noun);
    return '<div class="d-sc ' + t + '"><span class="ic">' + icon(t, v) + '</span><span class="big' + (v == null ? ' none' : '') + '">' + big + '</span><div><h3>' + s.name + '</h3><p>' + s.src + '</p><p>' + sub + '</p></div></div>';
  };
  const stream = m.services.filter((s) => s.included), paid = m.services.filter((s) => !s.included);
  const chip = (s) => '<span class="watch-i"><img src="' + IMG + 'w92' + s.logo + '" alt="">' + esc(s.name) + '</span>';
  const watch = (stream.length ? '<div class="watch-g"><h4>Stream</h4><div class="watch-l">' + stream.map(chip).join('') + '</div></div>' : '') +
    (paid.length ? '<div class="watch-g paid"><h4>Rent or buy</h4><div class="watch-l">' + paid.map(chip).join('') + '</div></div>' : '') +
    (!stream.length && !paid.length ? '<p class="nowatch">Not available at home yet.</p>' : '');
  const extras = [['Metacritic', m.scores.metacritic], ['Letterboxd', m.scores.letterboxd != null ? m.scores.letterboxd.toFixed(1) + ' / 5' : null]].filter((x) => x[1] != null);
  const dir = (m.director || []).join(', ');

  const meta = [year, m.certification, hm(m.runtime), m.genres.join(', ')].filter(Boolean).map((x) => '<span>' + esc(x) + '</span>').join('');

  document.getElementById('detail').innerHTML =
    '<a class="back" href="index.html" style="display:inline-block;margin-top:16px;font-weight:600"><span>←</span> All films</a>' +
    '<div class="d-hero"><div class="d-poster">' + (m.poster ? '<img src="' + IMG + 'w500' + m.poster + '" alt="Poster for ' + esc(m.title) + '">' : '') +
    '<div class="d-date"><small>At home</small><b>' + hd.day + '</b><span>' + hd.mon + ' ' + hd.year + '</span>' + (th ? '<em>In theaters<br>' + th.mon + ' ' + th.day + ', ' + th.year + '</em>' : '') + '</div></div>' +
    '<div class="d-main">' +
    '<div class="d-kicker"><b>At home ' + hd.long + '</b>' + (th ? '<span>In theaters ' + th.long + '</span>' : '') + '<span>' + esc(langName(m.language)) + '</span></div>' +
    '<h1>' + esc(m.title) + '</h1>' + (m.tagline ? '<p class="d-tag">' + esc(m.tagline) + '</p>' : '') +
    '<div class="d-meta">' + meta + '</div>' +
    '<div class="d-scores">' + ['tomato', 'pop', 'imdb'].map(scoreCell).join('') + '</div>' +
    (extras.length ? '<div class="d-extra">' + extras.map((x) => '<div><span>' + x[0] + '</span><b>' + x[1] + '</b></div>').join('') + '</div>' : '') +
    '<section class="d-sec"><h2>Where to watch</h2><div>' + watch + '</div></section>' +
    '<section class="d-sec"><h2>Overview</h2><p class="d-overview">' + esc(m.overview) + '</p></section>' +
    '<section class="d-sec"><h2>Details</h2><dl class="facts">' +
    (dir ? '<dt>Director</dt><dd>' + esc(dir) + '</dd>' : '') +
    '<dt>Original language</dt><dd>' + esc(langName(m.language)) + '</dd>' +
    (m.certification ? '<dt>Rated</dt><dd>' + esc(m.certification) + '</dd>' : '') +
    (m.runtime ? '<dt>Runtime</dt><dd>' + hm(m.runtime) + ' (' + m.runtime + ' min)</dd>' : '') +
    '</dl></section>' +
    '<section class="d-sec"><h2>Links</h2><div class="links">' +
    (m.trailer ? '<a href="https://www.youtube.com/watch?v=' + esc(m.trailer) + '" target="_blank" rel="noopener">Watch trailer →</a>' : '') +
    (m.imdbId ? '<a href="https://www.imdb.com/title/' + esc(m.imdbId) + '/" target="_blank" rel="noopener">IMDb →</a>' : '') +
    '</div></section>' +
    '</div></div>' +
    (m.cast && m.cast.length ? '<section class="d-sec" style="grid-template-columns:1fr;padding-bottom:64px;border:0"><h2 style="margin-bottom:18px;font-size:14px;font-weight:700;border-top:2px solid var(--ink);padding-top:14px">Cast</h2><div class="cast">' +
      m.cast.map((c) => '<div class="cast-i">' + (c.profile ? '<img src="' + IMG + 'w185' + c.profile + '" alt="" loading="lazy">' : '<span class="ph"></span>') + '<div><b>' + esc(c.name) + '</b><span>' + esc(c.character || '') + '</span></div></div>').join('') + '</div></section>' : '');
  initTip();
})();
