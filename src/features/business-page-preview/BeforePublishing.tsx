"use client";

import Link from "next/link";
import { Button } from "@tudomacae/react-primitives/button";
import { useAuth } from "@/features/authentication/AuthContext";
import { stepFocusId } from "./PreviewQuestions";
import { openStep } from "./previewStep";

/** What is left between the preview and the published page, said before the account form opens. */
export function BeforePublishing({ draftId, preparingPhoto, proceed }: { draftId: string | undefined; preparingPhoto: boolean; proceed: () => void }) {
  const { user } = useAuth();
  const nextLabel = user ? "Continuar" : "Criar a conta ou entrar";
  return (
    <div className="space-y-5">
      <h1
        id={stepFocusId}
        tabIndex={-1}
        className="text-3xl font-semibold tracking-tight"
      >
        Falta pouco para publicar
      </h1>
      <ol className="list-decimal space-y-2 pl-6 text-lg/8">
        {!user && <li>Criar a conta</li>}
        <li>Dizer que tipo de negócio é o seu, para o cliente achar você</li>
        <li>Publicar. Só aí os outros passam a ver.</li>
      </ol>
      <p className="font-semibold">Criar e manter a página básica no ar é grátis.</p>
      <p className="text-sm/6 text-muted-foreground">
        Quem responde pelo Tudo Macaé é Roberto Ritzmann Frega. Veja como cuidamos dos seus dados na
        {" "}
        <Link
          href="/politica-de-privacidade"
          className="font-medium text-primary underline underline-offset-4"
        >
          Política de Privacidade
        </Link>
        .
      </p>
      <div className="flex flex-wrap gap-3">
        <Button
          wrap
          type="button"
          size="lg"
          className="min-h-12 flex-[1_1_12rem]"
          // The publication opens on another page, which would not see a photo still in preparation.
          disabled={preparingPhoto}
          onClick={proceed}
        >
          {preparingPhoto ? "Preparando a foto…" : nextLabel}
        </Button>
        <Button
          wrap
          type="button"
          size="lg"
          variant="outline"
          className="min-h-12 flex-[1_1_8rem]"
          onClick={() => openStep("pagina", draftId)}
        >
          Voltar à página
        </Button>
      </div>
    </div>
  );
}
