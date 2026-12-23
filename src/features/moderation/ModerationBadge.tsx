import { EyeOff } from "lucide-react";
import { Badge } from "@tudomacae/react-primitives/badge";

export function ModerationBadge() {
  return (
    <Badge variant="destructive" className="gap-1">
      <EyeOff aria-hidden="true" className="size-3" />
      Oculto
    </Badge>
  );
}
