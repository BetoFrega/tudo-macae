import type { Metadata } from "next";
import { Suspense } from "react";
import { forbidden, unauthorized } from "next/navigation";
import { Loading } from "@/components/ui/loading";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { ConnectorConsent } from "@/features/authentication/connector/ConnectorConsent";
import { redirectHost, searchParamsOf } from "@/features/authentication/connector/authorizationQuery";

export const metadata: Metadata = { title: "Conectar | Tudo Macaé" };

/** The OAuth consent page. Only administrators may publish through the connector, so others stop here. */
export default function ConnectorConsentPage({ searchParams }: PageProps<"/conectar/permitir">) {
  return (
    <main className="container mx-auto max-w-xl px-4 py-12">
      <Suspense fallback={<Loading />}>
        <ConsentContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function ConsentContent({ searchParams }: Pick<PageProps<"/conectar/permitir">, "searchParams">) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!user.isAdmin) return forbidden();
  const params = await searchParams;
  const host = redirectHost(params);
  return (
    <section className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold">Conectar o Claude ao Tudo Macaé</h1>
      <p>
        {host ? `O conector que volta para ${host} pede` : "O conector pede"}
        {" para publicar Negócios reivindicáveis em seu nome, como "}
        <strong>{user.email}</strong>
        .
      </p>
      <ul className="list-disc pl-6 text-muted-foreground">
        <li>Cada Negócio criado fica registrado com você como autor e o canal MCP.</li>
        <li>Possíveis duplicados não são criados: você decide em Perfis de Anunciantes.</li>
        <li>O acesso dura até você sair da conta ou remover o conector no Claude.</li>
      </ul>
      <ConnectorConsent oauthQuery={searchParamsOf(params).toString()} />
    </section>
  );
}
