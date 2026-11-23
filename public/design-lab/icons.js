// Shared score icons (hand-drawn, in the spirit of Rotten Tomatoes / IMDb; not official artwork).
// Usage: el.innerHTML = MATINEE_ICONS.tomato(score >= 60)  → <svg> sized by CSS (width/height on the svg or parent).
window.MATINEE_ICONS = {
  tomato(fresh) {
    return fresh
      ? `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13.5" r="8.5" fill="#fa320a"/><ellipse cx="9" cy="11" rx="2.2" ry="1.4" fill="#fff" opacity=".35" transform="rotate(-30 9 11)"/><path fill="#00912d" d="M12 5.2c-1.6-1.8-3.6-1.9-5.2-.9 1.4.3 2.3.9 2.8 1.9-1.6-.1-2.9.4-3.6 1.6 1.8-.3 3.3 0 4.3.8L12 7.2l1.7 1.4c1-.8 2.5-1.1 4.3-.8-.7-1.2-2-1.7-3.6-1.6.5-1 1.4-1.6 2.8-1.9-1.6-1-3.6-.9-5.2.9Z"/></svg>`
      : `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#0fc755" d="M12 3.5c1 2.2 2.2 2.9 4.2 2.1-.5 2 .1 3 2.3 3.3-1.6 1.4-1.7 2.6-.3 4.2-2.1.1-2.9 1-2.6 3.1-1.9-1-3-.7-3.9 1.4-.8-2-2-2.5-3.9-1.5.3-2.1-.4-3-2.5-3.1 1.4-1.6 1.3-2.8-.3-4.2 2.2-.3 2.8-1.3 2.3-3.3 2 .8 3.2.1 4.7-2Z"/><circle cx="5" cy="19" r="1.4" fill="#0fc755"/><circle cx="19.5" cy="19.5" r="1" fill="#0fc755"/></svg>`;
  },
  popcorn(full) {
    return full
      ? `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="7.5" r="2.6" fill="#ffe7a3"/><circle cx="12" cy="6" r="3" fill="#ffd56b"/><circle cx="16" cy="7.5" r="2.6" fill="#ffe7a3"/><circle cx="10" cy="9" r="2.2" fill="#ffd56b"/><circle cx="14" cy="9" r="2.2" fill="#ffd56b"/><path d="M5.5 9.5h13L16.8 22H7.2Z" fill="#fff" stroke="#ddd" stroke-width=".4"/><path d="M8.3 9.5l.7 12.5h1.8L10.5 9.5Zm5.2 0-.3 12.5H15l.7-12.5Z" fill="#fa320a"/></svg>`
      : `<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="rotate(-75 12 14)"><path d="M6.5 9h11l-1.6 11.5H8.1Z" fill="#fff" stroke="#ddd" stroke-width=".4"/><path d="M9.2 9l.6 11.5h1.6L11 9Zm3.8 0-.4 11.5h1.6L15 9Z" fill="#0fc755"/></g><circle cx="17.5" cy="19" r="1.6" fill="#ffd56b"/><circle cx="20.5" cy="17" r="1.3" fill="#ffd56b"/><circle cx="19.8" cy="20.6" r="1.1" fill="#ffd56b"/></svg>`;
  },
  imdb() {
    return `<svg viewBox="0 0 40 20" aria-hidden="true"><rect width="40" height="20" rx="3.5" fill="#f5c518"/><text x="20" y="14.6" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="11.5" letter-spacing="-.4" fill="#000">IMDb</text></svg>`;
  },
};
