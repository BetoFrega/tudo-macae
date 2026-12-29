"use client";
import { useIdentityIntegrations, useCreationCta } from "./context";

import { ArrowUpRight } from "lucide-react";
import { useEffect, useId, useRef, type ComponentProps } from "react";

import { businessCreationDestination, type BusinessCreationSurface } from "../../businessCreation";

export type BusinessCreationButtonProps = ComponentProps<"button"> & {
  sourceSurface?: BusinessCreationSurface;
};

/** Opens the registration form, asking for an account first when the person has no session. */
export function useBusinessCreation(sourceSurface: BusinessCreationSurface, ctaVariant: string) {
  const { capture } = useIdentityIntegrations();
  const { afterSessionRead, navigate, requestSignIn } = useCreationCta();
  return (name?: string) => afterSessionRead((signedIn) => {
    capture("business_creation_cta_clicked", {
      source_surface: sourceSurface, cta_variant: ctaVariant,
      authentication_state: signedIn ? "authenticated" : "visitor",
    });
    const open = () => navigate(businessCreationDestination(sourceSurface, name));
    if (signedIn) open();
    else requestSignIn(open, name);
  });
}

export function BusinessCreationButton({ sourceSurface = "catalog", children = "Cadastre seu negócio ou serviço", onClick, className, ...props }: BusinessCreationButtonProps) {
  const { capture } = useIdentityIntegrations();
  const startCreation = useBusinessCreation(sourceSurface, "create_business");
  const containerRef = useRef<HTMLButtonElement>(null);
  const viewedRef = useRef(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const captureView = () => {
      if (viewedRef.current) return;
      viewedRef.current = true;
      capture("business_creation_cta_viewed", { source_surface: sourceSurface, cta_variant: "create_business" });
    };

    if (typeof IntersectionObserver === "undefined") {
      captureView();
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      if (entries.some(entry => entry.isIntersecting)) {
        captureView();
        observer.disconnect();
      }
    }, { threshold: 0.5 });
    observer.observe(container);
    return () => observer.disconnect();
  }, [capture, sourceSurface]);

  return (
    <button
      {...props}
      ref={containerRef}
      type="button"
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) startCreation();
      }}
      className={className
        ? `
          inline-flex items-center justify-between gap-3
          ${className}
        `
        : `
          inline-flex min-h-11 max-w-full items-center justify-between gap-3
          rounded-md bg-highlight px-4 py-3 text-left font-semibold
          text-highlight-foreground
          hover:bg-highlight-hover
          focus-visible:outline-2 focus-visible:outline-offset-4
          focus-visible:outline-highlight-ink
          disabled:cursor-wait disabled:opacity-60
        `}
    >
      <span className="min-w-0">{children}</span>
      <ArrowUpRight aria-hidden="true" className="size-5 shrink-0" />
    </button>
  );
}

export function BusinessCreationCta() {
  const titleId = useId();
  return (
    <aside
      aria-labelledby={titleId}
      className="
        rounded-xl bg-muted/60 p-[min(1.25rem,20px)] wrap-anywhere
        text-foreground
        sm:p-6
      "
    >
      <h2
        id={titleId}
        className="text-xl font-semibold tracking-tight"
      >
        Cadastre seu negócio ou serviço
      </h2>
      <p className="mt-2 text-sm/6">
        Adicione uma área de atuação e um contato para aparecer no catálogo de Macaé.
      </p>
      <BusinessCreationButton
        className="
          mt-5 inline-flex min-h-11 items-center justify-between
          gap-[min(1.25rem,20px)] rounded-md bg-primary px-[min(1rem,16px)] py-2
          font-semibold text-primary-foreground transition-colors
          hover:bg-primary/90
          focus-visible:outline-2 focus-visible:outline-offset-4
          focus-visible:outline-primary
          disabled:cursor-wait disabled:opacity-60
        "
      >
        Cadastre seu negócio ou serviço
      </BusinessCreationButton>
    </aside>
  );
}
