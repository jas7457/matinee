/* Ledger: movie detail */
(function () {
  const { D, IMG, esc, SC, fmtFull, dateParts, hm, langName, icon, initTip } = LG;
  const id = +new URLSearchParams(location.search).get('id') || 1368337;
  const m = D.movies.find((x) => x.id === id) || D.movies.find((x) => x.id === 1368337);
  document.title = m.title + ' — Matinee';
  const hd = dateParts(m.home), th = dateParts(m.theatrical);
  const year = (th || hd).year;

  const scoreRow = (t) => {
    const s = SC[t], v = m.scores[s.key], n = m.scores[s.count];
    const val = v == null ? '<div class="val none">–</div>' : '<div class="val">' + (t === 'imdb' ? v.toFixed(1) : v) + (s.unit ? '<i>' + s.unit + '</i>' : '') + '</div>';
    const cnt = v == null ? 'No score yet' : (n == null ? '' : fmtFull(n) + (s.plus ? '+' : '') + ' ' + s.noun);
    const pct = v == null ? 0 : (t === 'imdb' ? v * 10 : v);
    return '<div class="sr ' + t + '"><span class="ic">' + icon(t, v) + '</span><div class="who"><b>' + s.name + '</b><span>' + s.src + '</span></div><div class="cnt">' + cnt + '</div>' + val + '<div class="dbar"><u style="width:' + pct + '%"></u></div></div>';
  };
  const extra = [];
  if (m.scores.metacritic != null) extra.push(['Metacritic', m.scores.metacritic, 'Metacritic critics, 0–100']);
  if (m.scores.letterboxd != null) extra.push(['Letterboxd', m.scores.letterboxd.toFixed(1), 'Letterboxd members, out of 5']);
  const extraRows = extra.map((x) => '<div class="sr sec2"><span></span><div class="who"><b>' + x[0] + '</b><span>' + x[2] + '</span></div><div class="val">' + x[1] + '</div></div>').join('');

  const watch = m.services.slice().sort((a, b) => (b.included ? 1 : 0) - (a.included ? 1 : 0))
    .map((s) => '<div class="w-row"><img src="' + IMG + 'w92' + s.logo + '" alt=""><b>' + esc(s.name) + '</b><span class="w-tag' + (s.included ? ' s' : '') + '">' + (s.included ? 'Stream' : 'Rent / buy') + '</span></div>').join('');
  const dir = (m.director || []).join(', ');
  const meta = [year, m.certification, hm(m.runtime), langName(m.language)].filter(Boolean).map((x) => '<span>' + esc(x) + '</span>').join('');
  const kv = (k, v, mono) => v ? '<dt>' + k + '</dt><dd' + (mono ? ' class="mono"' : '') + '>' + v + '</dd>' : '';

  document.getElementById('detail').innerHTML =
    '<div class="crumbs"><a href="index.html">At Home</a><span>/</span><span>' + esc(m.title) + '</span></div>' +
    '<div class="d-grid">' +
    '<aside class="d-side">' + (m.poster ? '<img class="d-poster" src="' + IMG + 'w500' + m.poster + '" alt="Poster for ' + esc(m.title) + '">' : '') +
    '<div class="d-btns">' + (m.trailer ? '<a class="btn primary" href="https://www.youtube.com/watch?v=' + esc(m.trailer) + '" target="_blank" rel="noopener">Watch trailer <span>↗</span></a>' : '') +
    (m.imdbId ? '<a class="btn" href="https://www.imdb.com/title/' + esc(m.imdbId) + '/" target="_blank" rel="noopener">Open on IMDb <span>↗</span></a>' : '') + '</div></aside>' +
    '<div class="d-body">' +
    '<h1 class="d-title">' + esc(m.title) + '</h1>' + (m.tagline ? '<p class="d-tag">' + esc(m.tagline) + '</p>' : '') +
    '<div class="d-meta">' + meta + '</div>' +
    '<div class="d-genres">' + m.genres.map((g) => '<span>' + esc(g) + '</span>').join('') + '</div>' +
    '<section class="panel"><h2>Scores</h2>' + ['tomato', 'pop', 'imdb'].map(scoreRow).join('') + extraRows + '</section>' +
    (m.services.length ? '<section class="panel"><h2>Where to watch</h2>' + watch + '</section>' : '') +
    '<section class="panel"><h2>Overview</h2><p class="d-over">' + esc(m.overview) + '</p></section>' +
    '<section class="panel"><h2>Details</h2><dl class="kv">' +
    kv('At home', hd.long, true) + kv('In theaters', th && th.long, true) + kv('Director', esc(dir)) + kv('Runtime', m.runtime ? hm(m.runtime) + ' · ' + m.runtime + ' min' : '', true) +
    kv('Rated', esc(m.certification || '')) + kv('Original language', esc(langName(m.language))) + '</dl></section>' +
    (m.cast && m.cast.length ? '<section class="panel"><h2>Cast</h2><div class="cast">' + m.cast.map((c) => '<div class="cast-r">' + (c.profile ? '<img src="' + IMG + 'w185' + c.profile + '" alt="" loading="lazy">' : '<span class="ph"></span>') + '<div><b>' + esc(c.name) + '</b><span>' + esc(c.character || '') + '</span></div></div>').join('') + '</div></section>' : '') +
    '<p class="foot d-foot">Movie data and images from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB. Streaming data provided by JustWatch. Scores via MDBList.</p>' +
    '</div></div>';
  initTip();
})();
