import "./signage.css";

export type SignTone = "go" | "hold" | "alert";

/**
 * A departure-board sign strip: an optional code tile, a label, and a status at the right ("Reply by 3 Mar", "Closes 1 Apr").
 * Flap colours in the departure-hall skin; a quiet accent strip in the classic one. The text reads as ordinary text.
 */
export function Signage({ code, label, status, tone = "hold", className = "" }: { code?: string; label: string; status?: string; tone?: SignTone; className?: string }) {
  return (
    <div className={`signage ${className}`}>
      {code && <span className="sg-code">{code}</span>}
      <span className="sg-label">{label}</span>
      {status && <span className={`sg-status sg-${tone}`}>{status}</span>}
    </div>
  );
}
