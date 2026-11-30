import { Suspense } from "react";
import { redirect, unauthorized } from "next/navigation";
import { Loading } from "@/components/ui/loading";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { authorizationRestart } from "@/features/authentication/connector/authorizationQuery";

/** The OAuth login page: after the login modal reloads it, the connector's request continues to consent. */
export default function ConnectorLoginPage({ searchParams }: PageProps<"/conectar">) {
  return (
    <Suspense fallback={<Loading />}>
      <ConnectorLogin searchParams={searchParams} />
    </Suspense>
  );
}

async function ConnectorLogin({ searchParams }: Pick<PageProps<"/conectar">, "searchParams">) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  return redirect(authorizationRestart(await searchParams));
}
