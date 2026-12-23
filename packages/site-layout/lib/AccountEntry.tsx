"use client";

import { Button } from "@tudomacae/react-primitives/button";

export function AccountEntry({ onLogin }: { onLogin: () => void }) {
  return (
    <Button
      variant="ghost"
      onClick={onLogin}
      className="
        min-h-11 px-2
        md:px-4
      "
    >
      Entrar
    </Button>
  );
}
