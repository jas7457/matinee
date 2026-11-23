/* Swiss: shared helpers (data, formatting, score markup, tooltip) */
(function () {
  const D = window.MATINEE, I = window.MATINEE_ICONS;
  const IMG = D.imageBase;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const FEATURED = ['netflix', 'prime-video', 'apple-tv', 'disney-plus', 'hbo-max', 'hulu'];
  const svcByKey = Object.fromEntries(D.services.map((s) => [s.key, s]));

  // The three scores. `min` is the review-count threshold key in state.
  const SC = {
    tomato: { id: 'tomato', key: 'tomatometer', count: 'tomatometerCount', name: 'Tomatometer', src: 'Rotten Tomatoes critics', noun: 'reviews', unit: '%', minKey: 'minC' },
    pop: { id: 'pop', key: 'popcornmeter', count: 'popcornmeterCount', name: 'Popcornmeter', src: 'Rotten Tomatoes audience', noun: 'ratings', unit: '%', plus: true, minKey: 'minA' },
    imdb: { id: 'imdb', key: 'imdb', count: 'imdbVotes', name: 'IMDb rating', src: 'IMDb users', noun: 'votes', unit: '', minKey: 'minV' },
  };

  function fmtNum(n) {
    if (n == null) return '';
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 1000) return (n / 1000).toFixed(n < 10000 ? 1 : 0).replace(/\.0$/, '') + 'K';
    return String(n);
  }
  const fmtFull = (n) => n.toLocaleString('en-US');
  const dateParts = (iso) => {
    if (!iso) return null;
    const d = new Date(iso + 'T00:00:00Z');
    return {
      day: String(d.getUTCDate()),
      mon: d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }),
      year: d.getUTCFullYear(),
      long: d.toLocaleString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }),
    };
  };
  const shortDate = (iso) => { const p = dateParts(iso); return p ? p.mon + ' ' + p.day : '–'; };
  const hm = (min) => (min ? Math.floor(min / 60) + 'h ' + String(min % 60).padStart(2, '0') + 'm' : '');
  let dn = null;
  try { dn = new Intl.DisplayNames(['en'], { type: 'language' }); } catch (e) {}
  const langName = (c) => { try { return (dn && dn.of(c)) || c; } catch (e) { return c; } };

  // value only counts if it has enough reviews
  function trusted(m, t, mins) {
    const s = SC[t], v = m.scores[s.key];
    if (v == null) return null;
    const n = m.scores[s.count];
    if (n == null || n < mins[s.minKey]) return null;
    return v;
  }

  function tipText(m, t, mins) {
    const s = SC[t], v = m.scores[s.key], n = m.scores[s.count];
    if (v == null) return s.name + '\n' + s.src + ' · no score yet';
    const val = v + s.unit;
    const cnt = n == null ? '' : ' · ' + fmtFull(n) + (s.plus ? '+' : '') + ' ' + s.noun;
    let out = s.name + ' ' + val + '\n' + s.src + cnt;
    if (mins && (n == null || n < mins[s.minKey])) out += '\nBelow your minimum of ' + fmtFull(mins[s.minKey]) + ' ' + s.noun + ': ignored in filters';
    return out;
  }


  // Bolder popcorn (legible at 14px): outlined bucket, wide stripes, chunky kernels.
  const KERN = (cx, cy, r) => '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="#ffd34d" stroke="#c28f00" stroke-width=".9"/>';
  const BUCKET = (stripe) => '<path d="M5 10.5h14l-1.9 11.5H6.9Z" fill="#fff" stroke="#4a4338" stroke-width="1.2" stroke-linejoin="round"/><path d="M7.8 10.5h2.8l.38 11.5H8.94ZM13.4 10.5h2.8l-1.14 11.5h-2.04Z" fill="' + stripe + '"/>';
  const POP = {
    full: '<svg viewBox="0 0 24 24" aria-hidden="true">' + KERN(7.2, 7.4, 3.1) + KERN(16.8, 7.4, 3.1) + KERN(12, 5.4, 3.5) + KERN(9.6, 9, 2.5) + KERN(14.6, 9, 2.5) + BUCKET('#e5251b') + '</svg>',
    spilled: '<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="rotate(-68 13 15)">' + BUCKET('#12a84b') + '</g>' + KERN(4.6, 11, 2.4) + KERN(3.6, 16.2, 2.2) + KERN(6.2, 20, 2.3) + KERN(9.6, 21.2, 1.7) + '</svg>',
  };

  function icon(t, v) {
    if (t === 'tomato') return I.tomato(v != null && v >= 60);
    if (t === 'pop') return v != null && v >= 60 ? POP.full : POP.spilled;
    return I.imdb();
  }

  // <span class="sc"> icon + number, with tooltip
  function scoreHTML(m, t, mins, big) {
    const s = SC[t], v = m.scores[s.key], n = m.scores[s.count];
    const none = v == null;
    const weak = !none && (n == null || n < mins[s.minKey]);
    const cls = 'sc sc-' + t + (none ? ' is-none' : '') + (weak ? ' is-weak' : '');
    const num = none ? '–' : (t === 'imdb' ? v.toFixed(1) : v);
    const unit = !none && s.unit ? '<i>' + s.unit + '</i>' : '';
    const cnt = '<small>' + (none || n == null ? '&nbsp;' : fmtNum(n) + (s.plus ? '+' : '')) + '</small>';
    return '<span class="' + cls + '" tabindex="0" data-tip="' + esc(tipText(m, t, mins)) + '"><span class="ic">' + icon(t, v) + '</span><span class="nm"><b>' + num + '</b>' + unit + cnt + '</span></span>';
  }

  function logos(m, max, cls) {
    const list = m.services.filter((s) => s.logo);
    const inc = list.filter((s) => s.included), paid = list.filter((s) => !s.included);
    const all = inc.concat(paid);
    const shown = all.slice(0, max);
    let h = shown.map((s) => '<img class="lg' + (s.included ? '' : ' paid') + '" src="' + IMG + 'w92' + s.logo + '" alt="' + esc(s.name) + '" title="' + esc(s.name) + (s.included ? '' : ' (rent or buy)') + '" loading="lazy">').join('');
    if (all.length > max) h += '<span class="more">+' + (all.length - max) + '</span>';
    return '<span class="logos ' + (cls || '') + '">' + h + '</span>';
  }

  // ---- tooltip (hover, focus, tap) ----
  function initTip() {
    const tip = document.createElement('div');
    tip.className = 'tip'; tip.setAttribute('role', 'tooltip');
    document.body.appendChild(tip);
    let cur = null;
    function show(el) {
      cur = el;
      const lines = el.getAttribute('data-tip').split('\n');
      tip.innerHTML = lines.map((l, i) => '<div class="t' + (i + 1) + '">' + esc(l) + '</div>').join('');
      tip.classList.add('on');
      const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
      let x = r.left + r.width / 2 - w / 2;
      x = Math.max(8, Math.min(innerWidth - w - 8, x));
      let y = r.top - h - 8, below = false;
      if (y < 8) { y = r.bottom + 8; below = true; }
      tip.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
    }
    function hide() { cur = null; tip.classList.remove('on'); }
    const touch = () => matchMedia('(hover: none)').matches;
    document.addEventListener('mouseover', (e) => { if (touch()) return; const el = e.target.closest('[data-tip]'); if (el) show(el); else hide(); });
    document.addEventListener('focusin', (e) => { const el = e.target.closest && e.target.closest('[data-tip]'); if (el) show(el); });
    document.addEventListener('focusout', hide);
    document.addEventListener('click', (e) => {
      const el = e.target.closest('[data-tip]');
      if (touch()) {
        if (el) { e.preventDefault(); e.stopPropagation(); cur === el ? hide() : show(el); } else hide();
      }
    }, true);
    addEventListener('scroll', hide, { passive: true });
  }

  window.SW = { D, I, IMG, esc, FEATURED, svcByKey, SC, fmtNum, fmtFull, dateParts, shortDate, hm, langName, trusted, tipText, icon, scoreHTML, logos, initTip };
})();
