import { FormLabel } from "@tudomacae/react-primitives/form";

interface AdFormCountedLabelProps {
  label: string;
  value: string | undefined;
  maximum: number;
}

export function AdFormCountedLabel({ label, value, maximum }: AdFormCountedLabelProps) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4">
      <FormLabel>{label}</FormLabel>
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
        {value?.length ?? 0}
        /
        {maximum}
      </span>
    </div>
  );
}
