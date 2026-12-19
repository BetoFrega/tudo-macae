import { qrModules } from "../../businessPromotion";

/** Crisp vector QR for screen and print; each dark module is one unit square. */
export function QrCode({ value, label, className }: { value: string; label: string; className?: string }) {
  const modules = qrModules(value);
  const path = modules.flatMap((row, y) => row.map((dark, x) => dark ? `M${x} ${y}h1v1h-1z` : "")).join("");
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${modules.length} ${modules.length}`}
      shapeRendering="crispEdges"
      className={className}
    >
      <rect width="100%" height="100%" fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
