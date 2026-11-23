/** "Matinee" with the accent dot. */
export function Wordmark({ className = "text-4xl", dot = "size-[7.5px]" }: { className?: string; dot?: string }) {
  return (
    <span className={`inline-flex items-baseline font-serif leading-none tracking-[-0.012em] ${className}`}>
      Matinee
      <i aria-hidden className={`ml-0.5 inline-block shrink-0 rounded-full bg-accent ${dot}`} />
    </span>
  );
}
