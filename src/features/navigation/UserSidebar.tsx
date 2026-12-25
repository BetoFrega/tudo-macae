"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Briefcase, List, LogOut, Newspaper, Plus, Settings, Shield, User } from "lucide-react";
import Link from "next/link";
import posthog from "@/integrations/analytics/posthog";
import { Button } from "@tudomacae/react-primitives/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@tudomacae/react-primitives/sheet";
import { useAuth } from "@/features/authentication/AuthContext";
import { useLoginModal } from "../authentication/LoginModalContext";
import { AccountEntry } from "@tudomacae/site-layout/account-entry";
import { businessCreationDestination } from "@tudomacae/advertiser-identity/discovery";

/** `preferences` is a slot the server fills once the points store's release is known, so the menu never waits for it. */
export default function UserSidebar({ preferences }: { preferences?: ReactNode }) {
  const { user, isAdmin, isEditor, logout, logoutError, afterSessionRead } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);
  const firstNavigationLinkRef = useRef<HTMLAnchorElement>(null);
  const registrationViewedRef = useRef(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const { openLoginModal } = useLoginModal();

  useEffect(() => {
    if (sheetOpen && !registrationViewedRef.current) {
      registrationViewedRef.current = true;
      posthog.capture("business_creation_cta_viewed", {
        source_surface: "account", cta_variant: "create_business",
      });
    }
  }, [sheetOpen]);

  if (!user) {
    return <AccountEntry onLogin={() => afterSessionRead(signedIn => signedIn || openLoginModal())} />;
  }

  return (
    <Sheet onOpenChange={setSheetOpen}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          className="
            flex min-h-11 min-w-11 items-center gap-2 px-2
            md:px-4
          "
        >
          <User className="size-4" />
          <span className="
            sr-only
            md:not-sr-only
          "
          >
            Minha conta
          </span>
        </Button>
      </SheetTrigger>
      <SheetContent
        closeLabel="Fechar Minha conta"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          firstNavigationLinkRef.current?.focus();
        }}
      >
        <SheetHeader>
          <SheetTitle>Minha Conta</SheetTitle>
          <SheetDescription>{user.email}</SheetDescription>
        </SheetHeader>
        <AccountNavigation
          showNewsroom={isEditor || isAdmin}
          showAdmin={isAdmin}
          preferences={preferences}
          firstNavigationLinkRef={firstNavigationLinkRef}
        />
        <SheetFooter>
          {logoutError && <p role="alert">{logoutError}</p>}
          <Button
            variant="destructive"
            disabled={loggingOut}
            aria-busy={loggingOut}
            onClick={async () => {
              setLoggingOut(true);
              try {
                await logout();
              }
              finally {
                setLoggingOut(false);
              }
            }}
            className="w-full justify-center gap-4"
          >
            <LogOut />
            Sair
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

interface AccountNavigationProps {
  showNewsroom: boolean;
  showAdmin: boolean;
  preferences: ReactNode;
  firstNavigationLinkRef: RefObject<HTMLAnchorElement | null>;
}

function AccountNavigation({
  showNewsroom,
  showAdmin,
  preferences,
  firstNavigationLinkRef,
}: AccountNavigationProps) {
  return (
    <div className="grid auto-rows-min gap-2 px-4">
      <SheetClose asChild>
        <Button
          variant="highlight"
          asChild
          className="h-auto min-h-11 w-full justify-start text-wrap"
        >
          <Link
            href={businessCreationDestination("account")}
            ref={firstNavigationLinkRef}
            onClick={() => posthog.capture("business_creation_cta_clicked", {
              source_surface: "account", cta_variant: "create_business",
              authentication_state: "authenticated",
            })}
          >
            Cadastre seu negócio ou serviço
          </Link>
        </Button>
      </SheetClose>
      <SheetClose asChild>
        <Button
          variant="ghost"
          asChild
          className="w-full justify-start gap-2"
        >
          <Link href="/publicar">
            <Plus />
            Criar anúncio
          </Link>
        </Button>
      </SheetClose>
      <SheetClose asChild>
        <Button
          variant="ghost"
          asChild
          className="w-full justify-start gap-2"
        >
          <Link href="/minha-conta/anuncios">
            <List />
            Meus anúncios
          </Link>
        </Button>
      </SheetClose>
      <SheetClose asChild>
        <Button
          variant="ghost"
          asChild
          className="w-full justify-start gap-2"
        >
          <Link href="/minha-conta/perfis">
            <Briefcase />
            Meus negócios
          </Link>
        </Button>
      </SheetClose>
      {preferences}
      {showNewsroom && (
        <SheetClose asChild>
          <Button
            variant="ghost"
            asChild
            className="w-full justify-start gap-2"
          >
            <Link href="/redacao">
              <Newspaper />
              Blog
            </Link>
          </Button>
        </SheetClose>
      )}
      {showAdmin && (
        <SheetClose asChild>
          <Button
            variant="ghost"
            asChild
            className="w-full justify-start gap-2"
          >
            <Link href="/admin">
              <Shield />
              Painel Admin
            </Link>
          </Button>
        </SheetClose>
      )}
    </div>
  );
}

export function PreferencesLink() {
  return (
    <SheetClose asChild>
      <Button
        variant="ghost"
        asChild
        className="w-full justify-start gap-2"
      >
        <Link href="/minha-conta/preferencias">
          <Settings />
          Preferências
        </Link>
      </Button>
    </SheetClose>
  );
}

/**
 * With the points store closed, Preferências stays in the menu for an account that consented, so it can still revoke.
 * It renders only inside the signed-in menu, so visitors never make this read; a failed read leaves the link out.
 */
export function ConsentedPreferencesLink() {
  const [granted, setGranted] = useState(false);
  useEffect(() => {
    let current = true;
    fetch("/api/autenticacao/ofertas/consentimento", { cache: "no-store" })
      .then(response => (response.ok ? response.json() as Promise<{ granted: boolean }> : { granted: false }))
      .then(({ granted }) => {
        if (current) setGranted(granted);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, []);
  return granted ? <PreferencesLink /> : null;
}
