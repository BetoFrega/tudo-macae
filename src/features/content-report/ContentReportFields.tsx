"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { reportCategories, type ReportCategory } from "@tudomacae/advertiser-identity/reportCategories";
import { Button } from "@tudomacae/react-primitives/button";
import { useLoginModal } from "@/features/authentication/LoginModalContext";
import { reportContinuation } from "./reportPath";
import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";

export type ReportMode = "anonymous" | "identified";
export interface ReportAccount { emailVerified: boolean }

const commonCategories: ReportCategory[] = ["fraud", "prohibited", "incorrect", "spam", "ownership", "other"];
const urgentCategories: ReportCategory[] = ["intimate", "violence_against_women", "child_safety"];

function Option({ name, value, checked, onSelect, describedBy, children }: { name: string; value: string; checked: boolean; onSelect: () => void; describedBy: string | undefined; children: ReactNode }) {
  return (
    <label className="
      flex min-h-11 cursor-pointer items-start gap-3 rounded-md border
      border-border px-3 py-2.5
      has-checked:border-primary has-checked:bg-primary/5
      has-focus-visible:outline-2 has-focus-visible:outline-offset-2
    "
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        aria-describedby={describedBy}
        onChange={onSelect}
        className="mt-1 size-4 shrink-0 accent-primary"
      />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </label>
  );
}

export function CategoryOptions({ kind, value, onChange, describedBy }: { kind: ModerationTargetKind; value: ReportCategory | undefined; onChange: (value: ReportCategory) => void; describedBy: string | undefined }) {
  const options = (categories: ReportCategory[]) => categories.map(category => (
    <Option key={category} name="category" value={category} checked={value === category} onSelect={() => onChange(category)} describedBy={describedBy}>{reportCategories[category].label}</Option>
  ));
  return (
    <fieldset className="space-y-2">
      <legend className="mb-3 text-xl font-semibold">O que aconteceu?</legend>
      {options(commonCategories.filter(category => kind === "business" || !reportCategories[category].ownership))}
      <div
        role="group"
        aria-labelledby="casos-urgentes"
        className="space-y-2 pt-4"
      >
        <p id="casos-urgentes" className="font-semibold">Casos urgentes</p>
        {options(urgentCategories)}
      </div>
    </fieldset>
  );
}

const guidance: Partial<Record<ReportCategory, ReactNode>> = {
  ownership: "Este motivo pede seu nome e uma conta com e-mail confirmado, para a nossa equipe responder. O envio não passa a página para você. Se a página oferecer a opção de assumir, faça o pedido por lá.",
  intimate: "Marque as fotos. Se você enviar com identificação e a nossa equipe não decidir antes, elas saem do site em até 2 horas. O restante da página continua publicado.",
  violence_against_women: (
    <>
      A Central de Atendimento à Mulher atende de graça, 24 horas por dia, pelo telefone
      {" "}
      <a href="tel:180" className="font-medium underline underline-offset-4">Ligue 180</a>
      . Se há perigo agora, ligue 190.
    </>
  ),
  child_safety: (
    <>
      Não copie nem compartilhe o material. Você também pode denunciar pelo
      {" "}
      <a href="tel:100" className="font-medium underline underline-offset-4">Disque 100</a>
      . Se há perigo agora, ligue 190.
    </>
  ),
};

/** The region stays mounted, because a screen reader may miss one that arrives already filled; empty, it takes no space but keeps its place in the accessibility tree. */
export function CategoryGuidance({ category }: { category: ReportCategory | undefined }) {
  return (
    <div role="status" className="empty:sr-only">
      {category && guidance[category] && (
        <p className="rounded-md bg-muted px-3 py-2">
          {guidance[category]}
        </p>
      )}
    </div>
  );
}

export function ModeOptions({ value, onChange, describedBy }: { value: ReportMode | undefined; onChange: (value: ReportMode) => void; describedBy: string | undefined }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-3 text-xl font-semibold">Como você quer enviar?</legend>
      <Option name="mode" value="anonymous" checked={value === "anonymous"} onSelect={() => onChange("anonymous")} describedBy={describedBy}>
        <span className="block font-medium">Sem me identificar</span>
        <span className="block text-sm text-muted-foreground">Não guardamos sua conta nem seu contato com a denúncia. Por isso, não temos como responder.</span>
      </Option>
      <Option name="mode" value="identified" checked={value === "identified"} onSelect={() => onChange("identified")} describedBy={describedBy}>
        <span className="block font-medium">Com meu nome e e-mail</span>
        <span className="block text-sm text-muted-foreground">Vale como notificação formal de conteúdo criminoso ou ilícito. Você recebe a confirmação e a decisão por e-mail.</span>
      </Option>
    </fieldset>
  );
}

/** The answers above stay on the page while the person signs in. */
export function ReportAccountStep({ account, kind, id, onLeave }: { account: ReportAccount | null; kind: ModerationTargetKind; id: string; onLeave: () => void }) {
  const { openLoginModal } = useLoginModal();
  const router = useRouter();
  if (account) return (
    <div className="space-y-3">
      <p>Confirme seu e-mail para enviar com identificação. É nele que você recebe a decisão. Suas respostas ficam guardadas nesta aba.</p>
      <Button asChild wrap className="min-h-11"><Link href={`/minha-conta/verificar-email?report=${encodeURIComponent(reportContinuation(kind, id))}`} onClick={onLeave}>Confirmar e-mail</Link></Button>
    </div>
  );
  return (
    <div className="space-y-3">
      <p>Entre na sua conta para enviar com identificação.</p>
      <Button type="button" wrap className="min-h-11" onClick={event => openLoginModal(() => router.refresh(), undefined, "report-content", event.currentTarget)}>Entrar ou criar conta</Button>
    </div>
  );
}
