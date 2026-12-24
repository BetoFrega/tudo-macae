import type { Metadata } from "next";
import { PageExits } from "@/components/ui/page-exits";
import { SiteSearchForm } from "@/components/site-search/SiteSearchForm";

export const metadata: Metadata = { title: "Perfil não encontrado | Tudo Macaé" };

export default function NotFound() {
  return (
    <main className="container mx-auto max-w-2xl px-4 py-12">
      <h1 className="text-3xl font-bold tracking-tight text-balance">Perfil não encontrado</h1>
      <p className="mt-2 text-muted-foreground">
        O perfil de anunciante que você está procurando não existe ou está indisponível.
      </p>
      <SiteSearchForm surface="not_found" className="mt-6" />
      <PageExits />
    </main>
  );
}
