import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@tudomacae/react-primitives/button";
import { Loading } from "@/components/ui/loading";

export const metadata: Metadata = { title: "Denúncia enviada | Tudo Macaé", robots: { index: false, follow: false } };

type ReportSentPageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default function ReportSentPage(props: ReportSentPageProps) {
  return <Suspense fallback={<Loading className="min-h-96" />}><Confirmation {...props} /></Suspense>;
}

async function Confirmation({ searchParams }: ReportSentPageProps) {
  const mode = (await searchParams)["forma"];
  const identified = typeof mode === "string" && mode.startsWith("identificada");
  return (
    <main className="
      container mx-auto max-w-2xl px-4 py-8
      sm:py-12
    "
    >
      <h1 className="text-3xl font-semibold tracking-tight wrap-anywhere">Denúncia enviada</h1>
      <p className="mt-4 text-lg/8 text-muted-foreground">
        {identified
          ? "Enviamos uma confirmação para o seu e-mail. A decisão chega no mesmo endereço."
          : "Obrigado por avisar. Como o envio foi anônimo, não temos como responder a você."}
      </p>
      {mode === "identificada-fotos" && (
        <p className="mt-4 rounded-md bg-muted px-3 py-2 font-medium">
          Se a nossa equipe não decidir antes, as fotos que você marcou saem do site em até 2 horas.
        </p>
      )}
      {mode === "identificada-julgadas" && (
        <p className="mt-4 rounded-md bg-muted px-3 py-2 font-medium">
          Já analisamos essas fotos antes, então elas continuam no site até a nossa equipe decidir de novo.
        </p>
      )}
      <Button asChild wrap variant="outline" className="mt-6 min-h-11"><Link href="/">Ir para a página inicial</Link></Button>
    </main>
  );
}
