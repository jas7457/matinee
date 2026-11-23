/** Small hand-drawn score icons (in the spirit of RT / IMDb, not their official artwork). */

export function TomatoIcon({ fresh, className = "size-4" }: { fresh: boolean; className?: string }) {
  if (!fresh) {
    // Rotten: green splat
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path
          fill="#0fc755"
          d="M12 3.5c1 2.2 2.2 2.9 4.2 2.1-.5 2 .1 3 2.3 3.3-1.6 1.4-1.7 2.6-.3 4.2-2.1.1-2.9 1-2.6 3.1-1.9-1-3-.7-3.9 1.4-.8-2-2-2.5-3.9-1.5.3-2.1-.4-3-2.5-3.1 1.4-1.6 1.3-2.8-.3-4.2 2.2-.3 2.8-1.3 2.3-3.3 2 .8 3.2.1 4.7-2Z"
        />
        <circle cx="5" cy="19" r="1.4" fill="#0fc755" />
        <circle cx="19.5" cy="19.5" r="1" fill="#0fc755" />
      </svg>
    );
  }
  // Fresh: red tomato with a green top
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="13.5" r="8.5" fill="#fa320a" />
      <ellipse cx="9" cy="11" rx="2.2" ry="1.4" fill="#fff" opacity=".35" transform="rotate(-30 9 11)" />
      <path fill="#00912d" d="M12 5.2c-1.6-1.8-3.6-1.9-5.2-.9 1.4.3 2.3.9 2.8 1.9-1.6-.1-2.9.4-3.6 1.6 1.8-.3 3.3 0 4.3.8L12 7.2l1.7 1.4c1-.8 2.5-1.1 4.3-.8-.7-1.2-2-1.7-3.6-1.6.5-1 1.4-1.6 2.8-1.9-1.6-1-3.6-.9-5.2.9Z" />
    </svg>
  );
}

function Bucket({ body, stripe }: { body: string; stripe: string }) {
  return (
    <>
      <path d="M5 10h14l-1.8 12H6.8Z" fill={body} />
      <path d="M8.64 10h2.24l.29 12H9.5ZM13.12 10h2.24l-.86 12h-1.67Z" fill={stripe} />
      <rect x="4.2" y="9" width="15.6" height="2.2" rx="1.1" fill={stripe} />
    </>
  );
}

export function PopcornIcon({ full, className = "size-4" }: { full: boolean; className?: string }) {
  if (!full) {
    // Spilled: bucket on its side
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <g transform="translate(4 -.5) rotate(-58 12 15.5)">
          <Bucket body="#f4f6f2" stripe="#1fc85a" />
        </g>
        <circle cx="3.9" cy="14.6" r="2.4" fill="#ffd45e" />
        <circle cx="5.2" cy="19.6" r="2.2" fill="#ffe28f" />
        <circle cx="9.6" cy="21" r="1.9" fill="#ffcb3d" />
        <circle cx="2.6" cy="19.4" r="1.4" fill="#ffe28f" />
      </svg>
    );
  }
  // Full: striped bucket with popcorn on top
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="7.4" cy="8" r="3.3" fill="#ffd45e" />
      <circle cx="12" cy="5.6" r="3.7" fill="#ffe28f" />
      <circle cx="16.6" cy="8" r="3.3" fill="#ffd45e" />
      <circle cx="12" cy="9" r="2.6" fill="#ffcb3d" />
      <Bucket body="#fa320a" stripe="#fff" />
    </svg>
  );
}

export function ImdbIcon({ className = "h-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 20" className={className} aria-hidden="true">
      <rect width="40" height="20" rx="3.5" fill="#f5c518" />
      <text
        x="20"
        y="14.6"
        textAnchor="middle"
        fontFamily="Arial Black, Arial, sans-serif"
        fontWeight="900"
        fontSize="11.5"
        letterSpacing="-.4"
        fill="#000"
      >
        IMDb
      </text>
    </svg>
  );
}
