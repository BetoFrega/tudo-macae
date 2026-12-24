import { DeadEndPage } from "@/components/ui/dead-end-page";
import { SiteSearchForm } from "@/components/site-search/SiteSearchForm";

export default function NotFound() {
  return (
    <DeadEndPage title="Perfil não encontrado" description="O perfil de anunciante que você está procurando não existe ou está indisponível.">
      <SiteSearchForm surface="not_found" className="mt-6" />
    </DeadEndPage>
  );
}
