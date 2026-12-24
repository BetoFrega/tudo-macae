import type { Metadata } from "next";
import { PageExits } from "@/components/ui/page-exits";

export const metadata: Metadata = { title: "Sem acesso | Tudo Macaé" };

export default function ForbiddenAccessPage() {
  return (
    <main className="container mx-auto max-w-2xl px-4 py-12">
      <h1 className="text-3xl font-bold tracking-tight text-balance">
        Você não tem acesso a esta página
      </h1>
      <p className="mt-2 text-muted-foreground">
        Sua conta não tem permissão para abrir este endereço.
      </p>
      <PageExits />
    </main>
  );
}
