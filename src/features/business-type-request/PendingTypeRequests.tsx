import Link from "next/link";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import type { PendingBusinessTypeRequest } from "@tudomacae/advertiser-identity/businessTypeRequest";
import { Button } from "@tudomacae/react-primitives/button";
import { closeBusinessTypeRequest } from "./actions";
import { TypeDecision } from "./TypeDecision";

interface Category { id: string; name: string; isActive: boolean; subcategories: { id: string; name: string; isActive: boolean }[] }

export function PendingTypeRequests({ requests, categories }: { requests: PendingBusinessTypeRequest[]; categories: Category[] }) {
  if (!requests.length) return null;
  // A page takes only an active type; the current one is named even when inactive.
  const choices = categories.filter(category => category.isActive).map(category => ({ ...category, subcategories: category.subcategories.filter(subcategory => subcategory.isActive) }));
  const typeName = ({ categoryId, subcategoryId }: PendingBusinessTypeRequest["activityAreas"][number]) =>
    categories.find(category => category.id === categoryId)?.subcategories.find(subcategory => subcategory.id === subcategoryId)?.name;
  return (
    <section
      aria-labelledby="pedidos-de-tipo"
      className="space-y-3 rounded-lg border p-4 wrap-anywhere"
    >
      <h3 id="pedidos-de-tipo" className="text-xl font-semibold">Pedidos de tipo novo</h3>
      <p className="text-sm text-muted-foreground">Ao responder com um tipo, o dono recebe um e-mail. “Marcar como resolvido” fecha o pedido sem mudar nada.</p>
      <ul className="space-y-2">
        {requests.map(request => (
          <li
            key={request.businessId}
            className="space-y-3 rounded-sm bg-muted p-3"
          >
            <div className="min-w-0">
              <p className="font-medium">{request.text}</p>
              <p className="text-sm">
                <Link
                  href={businessCanonicalPath({ id: request.businessId, title: request.businessName })}
                  prefetch={false}
                  className="underline"
                >
                  {request.businessName}
                </Link>
                {`, hoje em ${request.activityAreas.map(typeName).filter(Boolean).join(", ") || "nenhum tipo"}`}
              </p>
            </div>
            <TypeDecision businessId={request.businessId} requestedAt={request.requestedAt} businessName={request.businessName} requested={request.text} categories={choices} />
            <form action={closeBusinessTypeRequest.bind(null, request.businessId)}>
              <Button type="submit" variant="outline" wrap className="min-h-11" aria-label={`Marcar como resolvido o pedido de ${request.businessName}`}>Marcar como resolvido</Button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}
