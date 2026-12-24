import type { Metadata } from "next";
import { DeadEndPage } from "@/components/ui/dead-end-page";
import { SiteSearchForm } from "@/components/site-search/SiteSearchForm";

export const metadata: Metadata = { title: "Página não encontrada | Tudo Macaé" };

export default function NotFound() {
  return (
    <DeadEndPage title="Página não encontrada" description="O endereço pode estar errado, ou o conteúdo saiu do ar.">
      <SiteSearchForm surface="not_found" className="mt-6" />
    </DeadEndPage>
  );
}
