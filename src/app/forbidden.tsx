import type { Metadata } from "next";
import { DeadEndPage } from "@/components/ui/dead-end-page";

export const metadata: Metadata = { title: "Sem acesso | Tudo Macaé" };

export default function ForbiddenAccessPage() {
  return <DeadEndPage title="Você não tem acesso a esta página" description="Sua conta não tem permissão para abrir este endereço." />;
}
