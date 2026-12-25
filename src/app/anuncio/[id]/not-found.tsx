import type { Metadata } from "next";
import { DeadEndPage } from "@/components/ui/dead-end-page";
import { SiteSearchForm } from "@/components/site-search/SiteSearchForm";

export const metadata: Metadata = { title: "Anúncio não encontrado | Tudo Macaé" };

export default function NotFound() {
  return (
    <DeadEndPage title="Anúncio não encontrado" description="O anúncio que você está procurando não existe ou foi removido.">
      <SiteSearchForm surface="not_found" className="mt-6" />
    </DeadEndPage>
  );
}
