/**
 * Split-flap readout (departure-hall skin). Each character is a tile; a tile whose character changes remounts and
 * plays the flip. The element's text content is exactly `text`, and assistive tech reads it as one label.
 */
export function Flap({ text, className = "" }: { text: string; className?: string }) {
  return (
    <span className={`flap ${className}`} role="img" aria-label={text}>
      {Array.from(text).map((ch, i) => (
        <span key={`${i}:${ch}`} className={ch === " " ? "fl sp" : /[0-9]/.test(ch) ? "fl" : "fl sym"}>{ch}</span>
      ))}
    </span>
  );
}
