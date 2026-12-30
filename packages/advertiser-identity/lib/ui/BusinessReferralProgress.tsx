"use client";
import { Check, Circle } from "lucide-react";
import { Button } from "@tudomacae/react-primitives/button";
import { WhatsAppIcon } from "@tudomacae/react-primitives/whatsapp-icon";
import { businessReferralInviteSharedEvent } from "../../businessAnalytics";
import { referralParameter, type BusinessReferralProgress as Progress } from "../../businessReferral";
import { useIdentityIntegrations } from "./context";

function inviteHref(origin: string, business: { id: string; title: string }) {
  const link = new URL("/negocios", origin);
  link.searchParams.set(referralParameter, business.id);
  link.searchParams.set("utm_source", "whatsapp");
  link.searchParams.set("utm_medium", "indicacao");
  link.searchParams.set("utm_campaign", "convite-negocio");
  const whatsapp = new URL("/", "https://wa.me");
  whatsapp.searchParams.set("text", `Oi! Cadastrei ${business.title} no Tudo Macaé, o catálogo de negócios de Macaé. É grátis: cadastre o seu também.\n${link.href}`);
  return whatsapp.href;
}

export function BusinessReferralProgress({ business, progress, source, catalog }: {
  business: { id: string; title: string };
  progress: Progress;
  source: "completion" | "account";
  /** Present when the owner has the offering catalog; a product listed there counts as published. */
  catalog?: { href: string; items?: number | undefined; published?: number | undefined } | undefined;
}) {
  const { capture, Link, origin } = useIdentityIntegrations();
  const hasProduct = progress.hasPublishedAd || Boolean(catalog?.published);
  // A referral counts only with a published Ad, so that prompt stays after the catalog has items.
  const firstProduct = catalog && !hasProduct ? { href: catalog.href, action: catalog.items ? "Ver catálogo" : "Montar catálogo" } : { href: "/publicar", action: "Publicar anúncio" };
  const steps = [
    { label: "Criou a página", done: true },
    { label: "Pôs o WhatsApp", done: progress.hasWhatsapp },
    { label: "Publicou o primeiro produto", done: hasProduct, ...(progress.hasPublishedAd ? {} : firstProduct) },
    { label: "1ª indicação", done: progress.validReferrals >= 1 },
    { label: "2ª indicação", done: progress.validReferrals >= 2 },
  ];
  const completed = steps.filter(step => step.done).length;
  const share = () => {
    const event = businessReferralInviteSharedEvent({ businessId: business.id, source });
    capture(event.name, event.properties);
  };
  return (
    <section
      aria-label={`Próximos passos de ${business.title}`}
      className="space-y-3 rounded-md border p-[min(1rem,5vw)]"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <p className="font-semibold">Próximos passos</p>
        <p className="text-sm text-muted-foreground">{`${completed} de ${steps.length}`}</p>
      </div>
      <div
        role="progressbar"
        aria-label="Passos concluídos"
        aria-valuemin={0}
        aria-valuemax={steps.length}
        aria-valuenow={completed}
        aria-valuetext={`${completed} de ${steps.length}`}
        className="h-2 overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full rounded-full bg-primary" style={{ width: `${(completed / steps.length) * 100}%` }} />
      </div>
      <ol className="space-y-2 text-sm">
        {steps.map(step => (
          <li key={step.label} className="flex flex-wrap items-center gap-2">
            {step.done
              ? (
                  <Check
                    aria-hidden="true"
                    className="size-4 shrink-0 text-primary"
                  />
                )
              : (
                  <Circle
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                )}
            <span className="min-w-0 flex-[1_1_4rem] wrap-anywhere">
              {step.label}
              <span className="sr-only">{step.done ? " (concluído)" : " (pendente)"}</span>
            </span>
            {step.href && (
              <Link
                href={step.href}
                className="
                  ml-auto font-medium text-primary underline underline-offset-4
                "
              >
                {step.action}
              </Link>
            )}
          </li>
        ))}
      </ol>
      <p className="text-sm/relaxed">
        <strong>{`${progress.points} pontos`}</strong>
        . Cada negócio que você trouxer vale 10 pontos, e os pontos vão liberar novos recursos. A indicação conta quando o negócio convidado tiver WhatsApp e um anúncio publicado.
      </p>
      <Button asChild wrap className="min-h-11 w-full px-2">
        <a href={inviteHref(origin, business)} target="_blank" rel="noopener noreferrer" onClick={share}>
          <WhatsAppIcon aria-hidden="true" className="size-5" />
          <span className="min-w-0">Convidar pelo WhatsApp</span>
        </a>
      </Button>
    </section>
  );
}
