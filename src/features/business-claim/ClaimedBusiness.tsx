import Link from "next/link";
import { Button } from "@tudomacae/react-primitives/button";

/** The page changed hands: shown only once the site has recorded the transfer to this account. */
export function ClaimedBusiness({ business, Heading }: { business: { id: string; title: string }; Heading: "h1" | "h3" }) {
  return (
    <div>
      <Heading
        tabIndex={-1}
        className={Heading === "h1"
          ? `mt-6 text-3xl font-semibold tracking-tight wrap-anywhere`
          : `text-xl font-semibold wrap-anywhere`}
      >
        Página assumida
      </Heading>
      <p className="mt-3 wrap-anywhere">
        A página de
        {" "}
        <strong>{business.title}</strong>
        {" "}
        agora é administrada pela sua conta. A edição já está liberada.
      </p>
      <div className="
        mt-5 flex flex-col gap-3
        sm:flex-row
      "
      >
        <Button asChild wrap className="min-h-11"><Link href={`/minha-conta/perfis/${business.id}/editar`}>Editar a página</Link></Button>
        <Button asChild wrap variant="outline" className="min-h-11"><Link href={`/minha-conta/negocios/${business.id}/assumido`}>Ver os próximos passos</Link></Button>
      </div>
    </div>
  );
}
