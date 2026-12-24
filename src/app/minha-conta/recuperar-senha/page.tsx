import type { Metadata } from "next";
import { PasswordRecoveryPage } from "@/features/authentication/components/PasswordRecoveryPage";

export const metadata: Metadata = { title: "Recuperar acesso | Tudo Macaé" };

export default function Page() {
  return (
    <main className="container mx-auto max-w-lg px-4 py-8">
      <h1 className="text-2xl font-bold">Recuperar acesso</h1>
      <p className="mt-2 text-muted-foreground">Informe o e-mail da sua conta. Vamos enviar um link para você criar uma nova senha.</p>
      <PasswordRecoveryPage />
    </main>
  );
}
