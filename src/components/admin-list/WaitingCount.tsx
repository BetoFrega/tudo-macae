/** The badge of a navigation item whose queue waits for an administrator. */
export function WaitingCount({ count, one, many }: { count: number; one: string; many: string }) {
  return (
    <span className={`
      ml-2 inline-flex min-w-6 justify-center rounded-full bg-primary px-2
      text-sm font-medium text-primary-foreground
    `}
    >
      {count}
      <span className="sr-only">{` ${count === 1 ? one : many}`}</span>
    </span>
  );
}
