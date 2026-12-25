export function AdFormCharacterCount({ value, maximum }: { value: string | undefined; maximum: number }) {
  return (
    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
      {value?.length ?? 0}
      /
      {maximum}
    </span>
  );
}
