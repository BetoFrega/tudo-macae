import { Eye } from "lucide-react";
import { businessMissingRequirements } from "@tudomacae/advertiser-identity/businessPresentation";

export function CatalogVisibility({ visible, missing }: {
  visible: boolean;
  missing: Parameters<typeof businessMissingRequirements>[0];
}) {
  if (visible) {
    return (
      <p className="flex items-center gap-2 text-sm text-primary">
        <Eye aria-hidden="true" className="size-4 shrink-0" />
        Visível no catálogo
      </p>
    );
  }
  // Nothing is missing, so the profile is hidden and its owner must not be told.
  if (missing.length === 0) return null;
  return (
    <p className="
      rounded-md bg-muted px-3 py-2 text-sm/relaxed wrap-anywhere
      text-foreground
    "
    >
      Para aparecer no catálogo, falta:
      {" "}
      {businessMissingRequirements(missing)}
      .
    </p>
  );
}
