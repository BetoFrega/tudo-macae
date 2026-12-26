import { Menu } from "lucide-react";
import type { ComponentProps } from "react";
import { Button } from "@tudomacae/react-primitives/button";

/** The mobile header holds this same button while the menu loads: a different width wraps the header into another row. */
export function MenuButton(props: Omit<ComponentProps<typeof Button>, "asChild" | "children" | "className" | "variant">) {
  return (
    <Button {...props} variant="ghost" className="min-h-11 min-w-11 gap-2 px-2">
      <Menu aria-hidden="true" className="size-5" />
      <span className="
        hidden
        min-[380px]:inline
      "
      >
        Menu
      </span>
    </Button>
  );
}
