/* Score icons design lab: icon families + the Matinee surfaces they are shown on. Static, no app code. */
(function () {
  "use strict";

  /* ---------------- data (real TMDB art; scores as on the live site, a few illustrative states marked) ---------------- */
  const IMG = "https://image.tmdb.org/t/p/";
  const MOVIES = {
    odyssey: { title: "The Odyssey", poster: "/5rhTDKUhPYvpdQIijFIs5VoWsON.jpg", back: "/CB00q3rBf09v8OC0FVNPlBtwmN.jpg", chip: "Jul 15", tone: "#e08a4a", sub: "Amazon Video +4",
      s: { crit: { v: 94, n: "519", full: "519 reviews" }, aud: { v: 96, n: "25K+", full: "25K+ ratings" }, imdb: { v: 8.3, n: "627K", full: "627K votes" } } },
    badday: { title: "Bad Day", poster: "/73tLeWhmuXxpLvAIkhvy94h5HQ.jpg", chip: "5 days ago", tone: "#5fc7d6", sub: "Netflix",
      s: { crit: { v: 32, n: "28" }, aud: { v: 46, n: "250+" }, imdb: { v: 5.7, n: "9.5K" } } },
    rocky: { title: "I Play Rocky", poster: "/xE5tY3lppZUyG7WKKThsuYHuAHr.jpg", chip: "3 days ago", tone: "#c9ced8", sub: "Amazon Video +3",
      s: { crit: { v: 86, n: "237" }, aud: { v: 98, n: "2.5K+" }, imdb: { v: 8.2, n: "23K" } } },
    robbank: { title: "How to Rob a Bank", poster: "/8sMzu56Nok5WlEXCRdflEgshYQO.jpg", chip: "Nov 10", tone: "#d6a24a", sub: "Netflix",
      s: { crit: { v: 42, n: "134" }, aud: { v: 80, n: "500+" }, imdb: { v: 6.2, n: "12K" } } },
    queen: { title: "Queen at Sea", poster: "/ueYawr1nldKchzyP8Q9KJpn31SK.jpg", chip: "Sep 18", tone: "#6fa3d8", sub: "Kanopy",
      s: { crit: { v: 93, n: "59" } } },
    raygunn: { title: "Ray Gunn", poster: "/rpP29aOKpHy1FhX8OZQdUICEs2j.jpg", chip: "Today", tone: "#e0607a", sub: "Netflix",
      s: { crit: { v: 91, n: "3", faded: true }, aud: { v: 97, n: "12", faded: true }, imdb: { v: 7.6, n: "1.3K" } } },
    paper: { title: "Paper Tiger", poster: "/p6oLmq5KmuWY6uRXBQBL2q30jia.jpg", chip: "Nov 13", tone: "#b08a5a", sub: "Amazon Video +3",
      s: { crit: { v: 87, n: "191" }, aud: { v: 69, n: "250+" }, imdb: { v: 7.0, n: "6.6K" } } },
  };
  const poster = (m, w) => IMG + (w || "w342") + MOVIES[m].poster;

  /* ---------------- icon building blocks ---------------- */
  const HUE = { crit: "#8fa3ff", aud: "#3fe0c5", imdb: "#c8a2ff" }; // meaning hues: no red / green / yellow, so nothing echoes RT or IMDb
  const VERD = { good: "#35d489", mixed: "#ffa94d", bad: "#ff6459" }; // verdict colours
  const NAVY = "#0a0e24";
  const verdict = (k, v) => (k === "imdb" ? (v >= 7 ? "good" : v >= 5.5 ? "mixed" : "bad") : v >= 60 ? "good" : v >= 40 ? "mixed" : "bad");

  // lucide paths (ISC), copied from lucide-react
  const QUOTE = '<path d="M14 14a2 2 0 0 0 2-2V8h-2"/><path d="M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z"/><path d="M8 14a2 2 0 0 0 2-2V8H8"/>';
  const THUMB = '<path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/><path d="M7 10v12"/>';
    const USERS = '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/>';
    const STAR_D = "M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z";
  const GLYPH = { good: '<path d="M20 6 9 17l-5-5"/>', mixed: '<path d="M5 12h14"/>', bad: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>' };
  const LUC = { crit: QUOTE, aud: USERS, imdb: THUMB };

  const svg = (inner, r) => `<svg viewBox="${r && r.vb ? r.vb : "0 0 24 24"}" style="--r:${r && r.r ? r.r : 1}" aria-hidden="true">${inner}</svg>`;
  const line = (nodes, color, sw) => `<g fill="none" stroke="${color}" stroke-width="${sw || 2}" stroke-linecap="round" stroke-linejoin="round">${nodes}</g>`;
  let uid = 0;

  /* ---------------- the families ---------------- */
  const FAMS = [
    {
      id: "current", tag: "Today", name: "Current (uses RT/IMDb marks)", risk: "high", riskLabel: "High",
      pitch: "What ships today: a red tomato / green splat, a popcorn bucket (full / spilled) and a yellow \"IMDb\" badge. Hand-drawn, but built to evoke the real marks.",
      noText: true, labels: { crit: "Tomatometer", aud: "Popcornmeter", imdb: "IMDb rating" }, sortIcons: false,
      riskNote: [
        "Tomato / splat and popcorn bucket are Rotten Tomatoes' own trade dress, and the fresh / rotten flip is their \"Tomatometer\" idea. The yellow-and-black \"IMDb\" badge copies IMDb's logo. Together they say \"this is an RT / IMDb feature\".",
        "\"Tomatometer\" and \"Popcornmeter\" are RT's product names; our sort menu, filter pill and tooltips use them as our own labels.",
      ],
      icon(k, v) {
        if (k === "crit")
          return v >= 60
            ? svg('<circle cx="12" cy="13.5" r="8.5" fill="#fa320a"/><ellipse cx="9" cy="11" rx="2.2" ry="1.4" fill="#fff" opacity=".35" transform="rotate(-30 9 11)"/><path fill="#00912d" d="M12 5.2c-1.6-1.8-3.6-1.9-5.2-.9 1.4.3 2.3.9 2.8 1.9-1.6-.1-2.9.4-3.6 1.6 1.8-.3 3.3 0 4.3.8L12 7.2l1.7 1.4c1-.8 2.5-1.1 4.3-.8-.7-1.2-2-1.7-3.6-1.6.5-1 1.4-1.6 2.8-1.9-1.6-1-3.6-.9-5.2.9Z"/>')
            : svg('<path fill="#0fc755" d="M12 3.5c1 2.2 2.2 2.9 4.2 2.1-.5 2 .1 3 2.3 3.3-1.6 1.4-1.7 2.6-.3 4.2-2.1.1-2.9 1-2.6 3.1-1.9-1-3-.7-3.9 1.4-.8-2-2-2.5-3.9-1.5.3-2.1-.4-3-2.5-3.1 1.4-1.6 1.3-2.8-.3-4.2 2.2-.3 2.8-1.3 2.3-3.3 2 .8 3.2.1 4.7-2Z"/><circle cx="5" cy="19" r="1.4" fill="#0fc755"/><circle cx="19.5" cy="19.5" r="1" fill="#0fc755"/>');
        if (k === "aud") {
          const bucket = (b, s) => `<path d="M5 10h14l-1.8 12H6.8Z" fill="${b}"/><path d="M8.64 10h2.24l.29 12H9.5ZM13.12 10h2.24l-.86 12h-1.67Z" fill="${s}"/><rect x="4.2" y="9" width="15.6" height="2.2" rx="1.1" fill="${s}"/>`;
          return v >= 60
            ? svg(`<circle cx="7.4" cy="8" r="3.3" fill="#ffd45e"/><circle cx="12" cy="5.6" r="3.7" fill="#ffe28f"/><circle cx="16.6" cy="8" r="3.3" fill="#ffd45e"/><circle cx="12" cy="9" r="2.6" fill="#ffcb3d"/>${bucket("#fa320a", "#fff")}`)
            : svg(`<g transform="translate(4 -.5) rotate(-58 12 15.5)">${bucket("#f4f6f2", "#1fc85a")}</g><circle cx="3.9" cy="14.6" r="2.4" fill="#ffd45e"/><circle cx="5.2" cy="19.6" r="2.2" fill="#ffe28f"/><circle cx="9.6" cy="21" r="1.9" fill="#ffcb3d"/><circle cx="2.6" cy="19.4" r="1.4" fill="#ffe28f"/>`);
        }
        return svg('<rect width="40" height="20" rx="3.5" fill="#f5c518"/><text x="20" y="14.6" text-anchor="middle" font-family="Arial Black,Arial,sans-serif" font-weight="900" font-size="11.5" letter-spacing="-.4" fill="#000">IMDb</text>', { vb: "0 0 40 20", r: 2 });
      },
    },
    {
      id: "a", short: "Tiles", tag: "A", name: "Monogram tiles", risk: "low", riskLabel: "Low",
      pitch: "A solid rounded tile per source: C for critics, A for audience, a star for IMDb users' 10-point rating. One hue per source (periwinkle, teal, lilac), chosen to stay away from RT's red / green and IMDb's yellow.",
      labels: { crit: "Critics score", aud: "Audience score", imdb: "IMDb rating" }, sortIcons: true,
      riskNote: [
        "Generic app-badge letters. Nothing in the shape, colour or type resembles either company's marks, so it can't suggest they made or approved it.",
        "Weak spot isn't legal, it's learning: C / A mean nothing until you've seen the legend once, and \"A\" (audience) vs the IMDb star needs the legend too.",
      ],
      icon(k) {
        const rect = `<rect x="1" y="1" width="22" height="22" rx="6" fill="${HUE[k]}"/>`;
        if (k === "imdb") return svg(`${rect}<g transform="translate(4.6 4.4) scale(.617)" fill="${NAVY}" stroke="${NAVY}" stroke-width="1.6" stroke-linejoin="round"><path d="${STAR_D}"/></g>`);
        return svg(`${rect}<text x="12" y="17.6" text-anchor="middle" font-size="16" font-weight="800" fill="${NAVY}">${k === "crit" ? "C" : "A"}</text>`);
      },
    },
    {
      id: "b", short: "Meaning", tag: "B", name: "Meaning icons", risk: "low", riskLabel: "Low",
      pitch: "Line icons that say who is scoring: a quote bubble (critics are quoted), two people (audience), a thumbs-up (IMDb users vote). Same stroke as the rest of the app's lucide icons; one hue per source.",
      labels: { crit: "Critics score", aud: "Audience score", imdb: "IMDb rating" }, sortIcons: true,
      riskNote: [
        "Stock lucide glyphs (ISC licence) that every app uses. No resemblance to either brand; the least \"designed\" and so the safest.",
        "The thumbs-up is deliberately not a star: a star here would read as the viewer's own star rating (\"Your rating ★★★★★\" sits right next to the scores on the movie page). I tried a ballot box too: at 14px it reads as a laptop.",
      ],
      icon: (k) => svg(line(LUC[k], HUE[k], 2.4), { vb: "1 1 22 22" }),
    },
    {
      id: "c", short: "Rings", tag: "C", name: "Rings and a star", risk: "low", riskLabel: "Low",
      pitch: "A small ring filled to the percentage for critics and audience (audience has a dot in the middle), and a star filled to the rating out of ten for IMDb users. The icon is the data; the source is named only on detail pages.",
      labels: { crit: "Critics score", aud: "Audience score", imdb: "IMDb rating" }, sortIcons: true,
      riskNote: [
        "Progress rings and star meters are generic UI. Nothing here borrows either brand's look.",
        "Honest weakness: at 14px a periwinkle ring and a teal ring-with-dot are hard to tell apart, so on a poster you can't tell critics from audience without the colour. That is the price of \"source shown only on detail pages\".",
      ],
      icon(k, v) {
        if (k === "imdb") {
          const id = "cs" + ++uid;
          return svg(`<defs><clipPath id="${id}"><rect x="0" y="0" width="${(24 * v) / 10}" height="24"/></clipPath></defs><path d="${STAR_D}" fill="${HUE.imdb}" fill-opacity=".22"/><path d="${STAR_D}" fill="${HUE.imdb}" clip-path="url(#${id})"/><path d="${STAR_D}" fill="none" stroke="${HUE.imdb}" stroke-width="1.7" stroke-linejoin="round"/>`);
        }
        const C = 2 * Math.PI * 9;
        const h = HUE[k];
        return svg(`<circle cx="12" cy="12" r="9" fill="none" stroke="${h}" stroke-opacity=".28" stroke-width="3.6"/><circle cx="12" cy="12" r="9" fill="none" stroke="${h}" stroke-width="3.6" stroke-linecap="round" stroke-dasharray="${(C * v) / 100} ${C}" transform="rotate(-90 12 12)"/>${k === "aud" ? `<circle cx="12" cy="12" r="2.9" fill="${h}"/>` : ""}`);
      },
    },
    {
      id: "d", short: "Chips", tag: "D", name: "Plain-text chips", risk: "med", riskLabel: "Medium",
      pitch: "The sources' names as plain Geist text in a neutral grey pill: \"RT\" (filled = critics, outlined = audience) and \"IMDb\". No logo fonts, no brand colours.",
      labels: { crit: "Critics score", aud: "Audience score", imdb: "IMDb rating" }, sortIcons: true, chips: true,
      riskNote: [
        "Naming a source in plain words is the textbook nominative use, and a grey pill in our own font is not their logo. That is the strongest legal footing of any family.",
        "But: a rounded rectangle with \"IMDb\" in it is the *shape* of IMDb's badge even without the yellow, and \"RT\" on a chip reads as their app icon's abbreviation. It says \"from\" the source more loudly than a glyph does, so I rate it medium, not low. Needs the not-affiliated line right next to it.",
        "Fit: at 14px the chip text is ~8.5px and three chips + numbers just fit a 173px card. \"RT\" appears twice (critics and audience), told apart only by filled vs outline, which is easy to miss.",
      ],
      icon: (k) => `<span class="tchip${k === "aud" ? " out" : ""}">${k === "imdb" ? "IMDb" : "RT"}</span>`,
    },
    {
      id: "e", short: "Verdict", tag: "E", name: "Verdict shapes", risk: "low", riskLabel: "Low",
      pitch: "Colour carries the verdict, a neutral shape carries the source: square = critics, circle = audience, star = IMDb. Green with a check = good (60%+ / 7+), amber with a dash = mixed, red with a cross = bad. The glyph repeats the colour for colour-blind readers.",
      labels: { crit: "Critics score", aud: "Audience score", imdb: "IMDb rating" }, sortIcons: true, verdict: true,
      riskNote: [
        "A traffic light on basic shapes. It is the reverse of RT's code (their red tomato = good, green splat = bad), so it can't be mistaken for their fresh / rotten badge.",
        "Colour is the first thing you see on a poster strip: red and green dots give the \"is it good?\" answer at a glance, which is what the tomato did. On the sort menu and legend the shape alone says which source.",
        "Star can't hold a glyph at 14px, so for IMDb the verdict is colour only (the number is right next to it).",
      ],
      icon(k, v) {
        const col = VERD[verdict(k, v)];
        const g = `<g transform="translate(5.2 5.2) scale(.57)" fill="none" stroke="${NAVY}" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round">${GLYPH[verdict(k, v)]}</g>`;
        if (k === "crit") return svg(`<rect x="1.2" y="1.2" width="21.6" height="21.6" rx="6" fill="${col}"/>${g}`);
        if (k === "aud") return svg(`<circle cx="12" cy="12" r="11" fill="${col}"/>${g}`);
        return svg(`<path d="${STAR_D}" fill="${col}" stroke="${col}" stroke-width="1.8" stroke-linejoin="round"/>`);
      },
    },
    {
      id: "f", short: "Glyph + colour", tag: "F", name: "Meaning icon, verdict colour", risk: "low", riskLabel: "Low",
      pitch: "B and E combined: the same quote / people / thumbs-up glyphs, drawn in the verdict colour (green good, amber mixed, red bad). The glyph says who, the colour says how good.",
      labels: { crit: "Critics score", aud: "Audience score", imdb: "IMDb rating" }, sortIcons: true, verdict: true,
      riskNote: [
        "Same stock glyphs as B, recoloured by score. Nothing borrowed from either brand; red / green are generic traffic-light colours (and inverted against RT's usage).",
        "Best of both on a poster strip: identity from the glyph shape, the \"is it good\" answer from the colour, and every score still carries its number. The colour is a shortcut, not the only signal: colour-blind readers still have the glyph (who) and the number (how good), but not a verdict shape, which E has.",
        "Slightly lighter visual weight than tiles (line icons are ~1.4px at 14px), so the stroke is a bit heavier than the app's usual 1.5.",
      ],
      icon: (k, v) => svg(line(LUC[k], VERD[verdict(k, v)], 2.4), { vb: "1 1 22 22" }),
    },
  ];
  const FAM = Object.fromEntries(FAMS.map((f) => [f.id, f]));

  /* ---------------- helpers ---------------- */
  const KEYS = ["crit", "aud", "imdb"];
  const NAMES = {
    crit: { label: "Critics", src: "Rotten Tomatoes critics", noun: "reviews", nounOne: "review", full: "Critics' reviews" },
    aud: { label: "Audience", src: "Rotten Tomatoes audience", noun: "ratings", nounOne: "rating", full: "Audience ratings" },
    imdb: { label: "IMDb users", src: "IMDb users", noun: "votes", nounOne: "vote", full: "IMDb user votes (out of 10)" },
  };
  const fmt = (k, v) => (k === "imdb" ? v.toFixed(1) : v + "%");
  const ic = (f, k, v, cls) => `<i class="ic${cls ? " " + cls : ""}">${f.icon(k, v)}</i>`;
  const SAMPLE = { crit: 90, aud: 90, imdb: 8.4 };
  const EXT = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 2.5h-2v7h7v-2M7 2.5h2.5V5M9.5 2.5 5.5 6.5"/></svg>';
  const CHEV = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m2.5 4.5 3.5 3.5 3.5-3.5"/></svg>';
  const CHECK = '<svg class="ck" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
  const label = (f, k) => f.labels[k];

  /* ---------------- surfaces ---------------- */
  function strip(f, m) {
    const ks = KEYS.filter((k) => m.s[k]);
    if (!ks.length) return `<div class="strip none">No scores yet</div>`;
    return (
      `<div class="strip n${ks.length}">` +
      ks
        .map((k) => {
          const s = m.s[k];
          return `<span class="sc${s.faded ? " faded" : ""}" role="img" aria-label="${label(f, k)} ${fmt(k, s.v)}">${ic(f, k, s.v)}<span class="tx"><b>${fmt(k, s.v)}</b><small>${s.n}</small></span></span>`;
        })
        .join("") +
      `</div>`
    );
  }
  function card(f, id, w, cap) {
    const m = MOVIES[id];
    return `<figure style="--w:${w}px"><article class="card" style="--w:${w}px;--tone:${m.tone}"><div class="pf"><img src="${poster(id)}" alt="${m.title}" loading="lazy"><span class="dchip"><i></i>${m.chip}</span>${strip(f, m)}</div><h5>${m.title}</h5><p class="sub">${m.sub}</p></article>${cap ? `<figcaption>${cap}</figcaption>` : ""}</figure>`;
  }
  function cardRow(f, w, withCaps) {
    const set = w >= 190 ? ["odyssey", "badday", "rocky", "queen", "raygunn"] : ["odyssey", "badday", "queen", "raygunn"];
    const caps = { odyssey: "3 scores, all good", badday: "3 scores, mixed / bad", rocky: "3 scores on a bright poster", queen: "1 score", raygunn: "Dimmed: too few reviews (illustrative counts)" };
    return `<div class="cards">${set.map((id) => card(f, id, w, withCaps ? caps[id] : "")).join("")}</div>`;
  }

  function scoreRow(f, m, o) {
    o = o || {};
    const ks = (o.keys || KEYS).filter((k) => m.s[k]);
    return (
      `<ul class="srow${o.phone ? " phone" : ""}">` +
      ks
        .map((k) => {
          const s = m.s[k];
          const n = NAMES[k];
          const cls = ["sl", s.faded ? "faded" : "", o.state || ""].join(" ");
          return `<li><a class="${cls}" href="${k === "imdb" ? "https://www.imdb.com/" : "https://www.rottentomatoes.com/"}" target="_blank" rel="noopener noreferrer" aria-label="${n.src}: ${fmt(k, s.v)}, ${s.full || s.n} (opens in a new tab)">${ic(f, k, s.v, "l")}<span class="col"><span class="big num">${fmt(k, s.v)}</span><span class="cnt">${s.full || s.n}</span></span>${f.noText ? "" : `<span class="src"><u>${n.src}</u>${EXT}</span>`}</a></li>`;
        })
        .join("") +
      `</ul>`
    );
  }

  function hero(f, o) {
    o = o || {};
    const m = MOVIES.odyssey;
    return `<div class="hero${o.phone ? " phone" : ""}" style="--bd:url(${IMG}w1280${m.back})"><div class="hero-in"><h4 class="serif">The Odyssey</h4><p class="tag serif">Defy the gods.</p><p class="meta">R · 2026 · 2h 53m · Action, Adventure, Fantasy</p>${scoreRow(f, m, { phone: o.phone })}</div></div>`;
  }

  function states(f) {
    const m = { s: { crit: { v: 94, n: "519", full: "519 reviews" } } };
    const mk = (cls, faded, cap) => {
      const mm = { s: { crit: Object.assign({}, m.s.crit, faded ? { v: 94, full: "3 reviews", faded: true } : {}) } };
      return `<figure>${scoreRow(f, mm, { state: cls, keys: ["crit"] })}<figcaption>${cap}</figcaption></figure>`;
    };
    return `<div class="states">${mk("", false, "Rest")}${mk("hov", false, "Hover (wash + underline)")}${mk("foc", false, "Keyboard focus")}${mk("", true, "Dimmed: too few reviews")}</div>`;
  }

  const pills = (f) => {
    const t = f.labels;
    const pill = (txt, cls) => `<span class="pill ${cls || ""}">${txt}${CHEV}</span>`;
    return `<div class="pills">${pill("Any score")}${pill("Any score", "open")}${pill(t.crit.replace(" score", "") + " 80+", "on")}${pill(t.imdb.replace(" rating", "") + " 7.5+", "on")}${pill("2 minimums", "on")}</div>`;
  };

  function popover(f, sheet) {
    const t = f.labels;
    const sl = (k, val) => {
      const max = k === "imdb" ? 9 : 95;
      const pct = (val / max) * 100;
      const txt = val ? (k === "imdb" ? val.toFixed(1) : val + "%") + "+" : "Any";
      return `<div class="msl"><div class="mrow"><span class="ml">${ic(f, k, SAMPLE[k], "m")}<span><b>${t[k]}</b>${f.noText ? "" : `<em>${NAMES[k].src}</em>`}</span></span><span class="any">${txt}</span></div><div class="track">${val ? `<i style="width:${pct}%"></i>` : ""}<u style="left:${val ? pct : 0}%"></u></div></div>`;
    };
    const tr = (k, name, opts, on) => `<div class="tr"><span class="lab">${ic(f, k, SAMPLE[k], "m")}${name}</span><div class="seg">${opts.map((o) => `<span class="${o === on ? "on" : ""}">${o}</span>`).join("")}</div></div>`;
    return `<div class="pop${sheet ? " sheet" : ""}"><div class="ph"><b>Minimum scores</b><span>Reset</span></div><div class="pb">${sl("crit", 80)}${sl("aud", 0)}${sl("imdb", 0)}<div class="trust"><p><b>Hide titles with fewer reviews than</b>Hidden when no score has this many reviews. Thinner scores are also dimmed and skipped when filtering or sorting.</p>${tr("crit", "Critic reviews", ["Any", "5", "10", "20", "50", "100"], "5")}${tr("aud", "Audience ratings", ["Any", "100", "250", "500", "1K", "2.5K"], "100")}${tr("imdb", "IMDb votes", ["Any", "500", "1K", "5K", "10K"], "500")}</div></div></div>`;
  }

  function sortMenu(f, sheet) {
    const t = f.labels;
    const item = (txt, k, on) => `<div class="${on ? "on" : ""}">${f.sortIcons && k ? ic(f, k, SAMPLE[k], "m") : f.sortIcons ? '<span class="gap"></span>' : ""}<span>${txt}</span>${on ? CHECK : ""}</div>`;
    return `<div class="menu${sheet ? " sheet" : ""}">${item("Newest at home")}${item(t.crit, "crit", true)}${item(t.aud, "aud")}${item(t.imdb, "imdb")}${item("Most reviewed")}${item("Title A–Z")}</div>`;
  }

  function legend(f) {
    const rows = KEYS.map((k) => `<li>${ic(f, k, SAMPLE[k], "l")}<span class="t">${f.labels[k]}<em>${f.noText ? { crit: "Rotten Tomatoes: red tomato fresh, green splat rotten", aud: "Rotten Tomatoes: full popcorn bucket, spilled bucket", imdb: "IMDb: yellow badge" }[k] : NAMES[k].full + " · " + NAMES[k].src}</em></span></li>`).join("");
    const verd = f.verdict
      ? `<div class="verd">${["good", "mixed", "bad"].map((q) => `<span>${ic(f, "aud", q === "good" ? 90 : q === "mixed" ? 50 : 20, "s")}${q === "good" ? "Good (60%+, IMDb 7+)" : q === "mixed" ? "Mixed (40–59%, IMDb 5.5–6.9)" : "Bad (under 40%, IMDb under 5.5)"}</span>`).join("")}</div>`
      : "";
    return `<ul class="legend">${rows}</ul>${verd}<div class="verd"><span style="opacity:.55;gap:8px">${ic(f, "crit", 90, "s")}Dimmed = too few reviews to count</span></div>`;
  }

  const ATTR = `Scores from Rotten Tomatoes and IMDb, via <a href="https://mdblist.com" target="_blank" rel="noopener noreferrer">MDBList</a>. Matinee isn't affiliated with or endorsed by them.`;

  function credits(f) {
    return `<div class="panel"><h5>Scores</h5><p>${ATTR}</p>${f.noText ? "" : `<p class="fine" style="margin-top:12px">What the score icons mean</p>${legend(f)}`}<div class="foot" style="margin-top:16px"><a>About</a><a>Credits</a><a>Terms</a><a>Privacy</a><span>Streaming data provided by <a style="text-decoration:underline">JustWatch</a> · Scores via <a style="text-decoration:underline">MDBList</a></span></div></div>`;
  }

  function episodes(f) {
    const rows = [
      ["1", "Good News About Hell", 8.7],
      ["2", "Half Loop", 8.5],
      ["3", "In Perpetuity", 8.4, true],
    ];
    return `<div class="panel"><h5>Episodes</h5><p style="margin-bottom:6px">Season 1 · <span style="white-space:nowrap">${ic(f, "imdb", 8.5, "s")}</span> <span class="num"><b>8.6</b></span> avg</p><ul class="eps">${rows.map((r) => `<li><span class="n num">${r[0]}</span><span class="t">${r[1]}</span><span class="r${r[3] ? " faded" : ""}">${ic(f, "imdb", r[2], "s")}<span class="num">${r[2].toFixed(1)}</span></span></li>`).join("")}</ul><p class="fine" style="margin:8px 0 0">Illustrative ratings; the third is dimmed (too few votes).</p></div>`;
  }

  /* ---------------- risk table copy ---------------- */
  const RISKBOX = (f) => `<div class="riskbox"><b>Risk: ${f.riskLabel}.</b><ul>${f.riskNote.map((t) => `<li>${t}</li>`).join("")}</ul></div>`;
  const PHONE_URL = (f) => `/design-lab/_frame.html?src=${encodeURIComponent("/design-lab/score-icons/phone.html?f=" + f.id)}`;

  function famSection(f) {
    return `<section class="fam" id="fam-${f.id}">
      <div class="fhead"><div><h2>${f.id === "current" ? "" : f.tag + " · "}${f.name}</h2><p>${f.pitch}</p></div><span style="display:flex;gap:8px;flex-wrap:wrap">${f.id === "f" ? `<span class="risk" style="color:var(--accent-hi);background:rgb(255 77 125/.12)"><i></i>Recommended</span>` : ""}<span class="risk ${f.risk}"><i></i>Trademark risk: ${f.riskLabel}</span></span></div>
      ${RISKBOX(f)}
      <h3>1 · Poster strip, real size</h3>
      <p class="label">Desktop card, 190px (what the browse grid uses at 1440)</p>${cardRow(f, 190, true)}
      <p class="label" style="margin-top:18px">Phone card, 173px (two across at 390)</p>${cardRow(f, 173, false)}
      <h3>2 · Movie page score row${f.noText ? " (today: icons only, no source text)" : ": icon + number + count + source named in plain text"}</h3>
      <div class="two"><div>${hero(f)}${states(f)}</div><div>${episodes(f)}</div></div>
      <h3>3 · Score filter pill, Minimum scores popover (it doubles as a legend), Sort menu</h3>
      <div class="three"><div>${popover(f)}</div><div>${sortMenu(f)}</div><div><p class="label">Score pill: default, open, one minimum, two</p>${pills(f)}${f.noText ? "" : `<p class="fine" style="margin-top:12px">The pill stays text-only: the active pill is white, and a coloured icon would lose contrast there. Names are neutral (\"Critics 80+\"), not \"Tomatometer\".</p>`}</div></div>
      <h3>4 · Credits wording and legend · 5 · Phone, 390px</h3>
      <div class="two"><div>${credits(f)}</div><div class="panel"><h5>Phone, 390px</h5><p>Browse grid, movie page, filter sheet, sort sheet and credits, in the 390px frame.</p><p class="links"><a href="/design-lab/score-icons/phone.html?f=${f.id}">Open phone page</a><a href="${PHONE_URL(f)}">In the 390px frame</a></p><a class="shot" href="/design-lab/score-icons/shots/phone-${f.id}.jpg" target="_blank"><img loading="lazy" src="/design-lab/score-icons/shots/phone-${f.id}.jpg" alt="${f.name}, phone view"></a></div></div>
    </section>`;
  }

  /* ---------------- pages ---------------- */
  function renderMain() {
    const nav = `<nav class="top"><b>Matinee</b>${[["#glance", "At a glance"], ["#table", "Compared"], ...FAMS.map((f) => ["#fam-" + f.id, f.id === "current" ? "Current" : f.tag + " · " + f.short]), ["#rec", "Recommendation"]].map((x) => `<a href="${x[0]}">${x[1]}</a>`).join("")}</nav>`;
    const glance = `<section id="glance" style="padding-top:26px"><div class="glance">${FAMS.map((f) => `<figure style="margin:0">${card(f, "odyssey", 190)}<figcaption style="max-width:190px"><b>${f.id === "current" ? "Current" : f.tag + " · " + f.name}</b><span class="risk ${f.risk}" style="padding:2px 9px 2px 8px;font-size:11.5px;margin-top:4px"><i></i>${f.riskLabel}</span></figcaption></figure>`).join("")}</div></section>`;
    const table = `<section id="table" class="fam"><h2>Compared</h2><p class="note" style="margin-top:6px">Same card, same data. "14px" is the size the icon has on a phone card (16px on desktop).</p>
    <table class="cmp"><tr><th>Family</th><th>Trademark risk</th><th>Tells the three sources apart at 14px</th><th>"Is it good?" at a glance</th><th>Colour-blind safe</th><th>Detail-page text needed</th></tr>
    <tr><td>Current</td><td>High: tomato, popcorn, IMDb badge are their marks</td><td>Yes, instantly (borrowed recognition)</td><td>Yes (tomato fresh / splat)</td><td>Mostly (shape changes)</td><td>No (that's the problem: brands speak for themselves)</td></tr>
    <tr><td>A · Monogram tiles</td><td>Low</td><td>Yes once learned (C / A / ★ on three hues)</td><td>No (colour = source)</td><td>Yes</td><td>Legend once</td></tr>
    <tr><td>B · Meaning icons</td><td>Low</td><td>Good (quote / people / thumb)</td><td>No</td><td>Yes</td><td>Legend once</td></tr>
    <tr><td>C · Rings and star</td><td>Low</td><td>Weak (critics ring vs audience ring)</td><td>Partly (fill level)</td><td>Yes</td><td>Always: source only on detail</td></tr>
    <tr><td>D · Text chips</td><td>Medium: badge shape + brand names</td><td>Only by filled vs outlined "RT"</td><td>No</td><td>Yes</td><td>Fewest, the chip is the name</td></tr>
    <tr><td>E · Verdict shapes</td><td>Low</td><td>Good (square / circle / star)</td><td>Yes (green / amber / red + glyph)</td><td>Mostly (glyph in the square / circle; the star is colour only, the number always shows)</td><td>Legend once</td></tr>
    <tr><td>F · Meaning icon, verdict colour</td><td>Low</td><td>Good (glyph shapes)</td><td>Yes (colour)</td><td>Mostly (colour is a shortcut; the glyph names the source and the number gives the score)</td><td>Legend once</td></tr></table></section>`;
    const intro = `<h1>Score icons <span class="muted" style="font-size:16px;font-weight:400">design lab</span></h1>
      <p class="lead">Matinee may go public. Rotten Tomatoes' and IMDb's logos and look-alikes (a tomato or splat, a popcorn bucket, a yellow "IMDb" badge) imply a partnership, which is the highest trademark risk. The safer pattern is <b>neutral icons of our own, with the source named in plain text</b> (nominative use), links to their pages, and a not-affiliated line. Cards in the browse grid have no room for words, so they need an icon; detail pages get icon <i>and</i> text.</p>
      <p class="banner"><b>Not legal advice.</b> The risk notes are a designer's reading of the research, not an opinion from a lawyer. Also: <i>Tomatometer</i> and <i>Popcornmeter</i> are Rotten Tomatoes' own product names; every family here uses neutral labels instead (<i>Critics score</i>, <i>Audience score</i>, <i>IMDb rating</i>), with "Rotten Tomatoes" / "IMDb" named in plain text next to the number. Score links point at the sites' home pages here (the real ones go to the title's own RT / IMDb page). Cards below use the real poster-strip CSS (190px / 173px), real TMDB posters and the live site's scores; the dimmed and one-score cards are illustrative.</p>`;
    const rec = `<section id="rec" class="fam"><h2>Recommendation</h2><div class="rec" style="margin-top:12px">
      <p><b>Ship F · Meaning icon, verdict colour</b> on poster cards, filters and sorts, with <b>source names in plain text on every detail page</b> and a short legend on the credits page.</p>
      <ul>
        <li><b>Why F:</b> low trademark risk (stock quote / people / thumbs-up glyphs, our colours), and it keeps what the tomato did well: the colour answers "is this good?" before you read the number, while the glyph says which source. It stays readable at 14px, and colour-blind users still have glyph + number.</li>
        <li><b>Why not the others:</b> D (text chips) is the only one with real legal friction, and it doesn't fit a 173px card gracefully. C can't tell critics from audience on a poster. A and B are safe but "colour = source" gives up the at-a-glance verdict. E is close behind F; choose it if you want shapes to carry the source (it has the loudest colour).</li>
        <li><b>Rename the labels:</b> sort, filter pill, Settings, tooltips and aria-labels become <i>Critics score</i>, <i>Audience score</i>, <i>IMDb rating</i> (drop "Tomatometer" / "Popcornmeter"). Detail pages name "Rotten Tomatoes critics", "Rotten Tomatoes audience", "IMDb users" as plain links to their pages.</li>
        <li><b>Credits and footer:</b> the line "${ATTR.replace(/<[^>]+>/g, "")}" on /credits with a one-time legend of the icons, and "Scores via MDBList" next to the JustWatch line in the footer.</li>
        <li><b>Where the swap lands in code (later, not in this lab):</b> <code>score-icons.tsx</code>, <code>scores.tsx</code> (<code>ScoreIcon</code>, <code>scoreSpecs</code> labels), <code>movie-card.tsx</code>'s strip, <code>score-row.tsx</code>, <code>filter-popovers.tsx</code> (sliders, trust rows), <code>filter-labels.ts</code>, the sort labels in <code>movie-filters.ts</code> / <code>show-filters.ts</code> / <code>list-view.ts</code> / <code>activity-view.ts</code>, the hover preview panel, home-sections carousel, filmography, Settings → Browsing and episode ratings (<code>imdb-rating.tsx</code>).</li>
      </ul></div></section>`;
    document.getElementById("app").innerHTML = nav + `<main>${intro}${glance}${table}${FAMS.map(famSection).join("")}${rec}</main>`;
  }

  function renderPhone(id) {
    const f = FAM[id] || FAM.f;
    document.body.classList.add("phonepage");
    const title = f.id === "current" ? "Current (uses RT/IMDb marks)" : f.tag + " · " + f.name;
    const grid = ["odyssey", "badday", "queen", "raygunn", "rocky", "robbank"].map((i) => card(f, i, 173)).join("");
    document.getElementById("app").innerHTML = `<main>
      <div class="ph-top"><h1>${title}</h1><p>Score icons · phone, 390px · <a href="/design-lab/score-icons#fam-${f.id}">back to the lab</a></p></div>
      <div class="phs"><h3>Browse grid, two across</h3><div class="grid2">${grid}</div></div>
      <div class="phs"><h3>Filter bar, Score pill</h3><div class="pills scroll"><span class="pill">Any score${CHEV}</span><span class="pill">All genres${CHEV}</span><span class="pill">Any year${CHEV}</span><span class="pill on">${f.labels.crit.replace(" score", "")} 80+${CHEV}</span></div></div>
      <div class="phs"><h3>Movie page</h3>${hero(f, { phone: true })}</div>
      <div class="phs"><h3>Minimum scores sheet</h3>${popover(f, true)}</div>
      <div class="phs"><h3>Sort sheet</h3>${sortMenu(f, true)}</div>
      <div class="phs"><h3>Credits</h3>${credits(f)}</div>
    </main>`;
  }

  window.ScoreLab = { renderMain, renderPhone };
})();
