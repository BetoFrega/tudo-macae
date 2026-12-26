/** How many items of a menu entry wait for action; nothing when none does. `one` and `many` name them to screen readers. */
export function CountBadge({ count, one, many }: { count: number; one: string; many: string }) {
  if (!count) return null;
  return (
    <span className="
      ml-2 inline-flex min-w-6 justify-center rounded-full bg-primary px-2
      text-sm font-medium text-primary-foreground
    "
    >
      {count}
      <span className="sr-only">{` ${count === 1 ? one : many}`}</span>
    </span>
  );
}
