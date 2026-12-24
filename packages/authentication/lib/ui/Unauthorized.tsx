"use client";
import { useEffect } from "react";
import { LogIn } from "lucide-react";
import { Button } from "@tudomacae/react-primitives/button";
import { useLoginModal } from "./LoginModalContext";
export function Unauthorized() {
  const { openLoginModal, registerDefaultOnSuccess } = useLoginModal();
  useEffect(() => registerDefaultOnSuccess(() => window.location.reload()), [registerDefaultOnSuccess]);
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight text-balance">Entre para continuar</h1>
      <p className="mt-2 text-muted-foreground">
        Esta página faz parte da sua conta. Depois de entrar, você volta para ela.
      </p>
      <Button className="mt-6 min-h-11" onClick={() => openLoginModal()}>
        Entrar ou criar conta
        {" "}
        <LogIn aria-hidden="true" className="ml-2 size-4" />
      </Button>
    </>
  );
}
