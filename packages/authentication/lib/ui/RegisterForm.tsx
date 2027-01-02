"use client";

import { useEffect, useState } from "react";
import { Button } from "@tudomacae/react-primitives/button";
import { Checkbox } from "@tudomacae/react-primitives/checkbox";
import { Input } from "@tudomacae/react-primitives/input";
import { Label } from "@tudomacae/react-primitives/label";
import { PasswordInput } from "./PasswordInput";
import { useAuth } from "./authState";
import { useHumanChallenge } from "./humanChallenge";
import { useOffersConsentIntegration } from "./integration";

/** Longest the sign-up form waits for the release before it is drawn without the opt-in. */
const releaseWaitMs = 1_000;

/**
 * Whether sign-up offers the opt-in, asked as the modal opens; undefined while unknown. The first answer
 * stands, so the box never arrives in a form already drawn.
 */
export function useOffersRelease(isOpen: boolean) {
  const integration = useOffersConsentIntegration();
  const [offered, setOffered] = useState<boolean>();
  useEffect(() => {
    if (!isOpen || !integration) return;
    let settled = false;
    const settle = (value: boolean) => {
      if (settled) return;
      settled = true;
      setOffered(value);
    };
    const timer = setTimeout(settle, releaseWaitMs, false);
    integration.offered().then(settle, () => settle(false));
    return () => {
      settled = true;
      clearTimeout(timer);
    };
  }, [isOpen, integration]);
  return integration ? offered : false;
}

/** The unchecked opt-in; the answer is recorded after the account exists. */
function useOffersOptIn(offered: boolean) {
  const integration = useOffersConsentIntegration();
  const [wanted, setWanted] = useState(false);
  return { offered, wanted, setWanted, grant: () => (offered && wanted ? integration!.grant().catch(() => false) : Promise.resolve(true)) };
}

interface RegisterFormProps {
  email: string;
  offersOffered: boolean;
  onEmailChange: (email: string) => void;
  onSuccess: () => void;
  onSwitchToLogin: () => void;
}

export function RegisterForm({
  email,
  offersOffered,
  onEmailChange,
  onSuccess,
  onSwitchToLogin,
}: RegisterFormProps) {
  const [password, setPassword] = useState("");
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const { challenge, ready, challengeToken, renew } = useHumanChallenge("signup");
  const offers = useOffersOptIn(offersOffered);
  const [offersNotRecorded, setOffersNotRecorded] = useState(false);
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!agreedToTerms) {
      setError(
        "Você precisa concordar com os Termos de Uso e Política de Privacidade.",
      );
      return;
    }

    setLoading(true);

    try {
      const result = await login({ action: "register", email, password, challengeToken });
      if (!result.success) {
        renew();
        setError(result.error || "Erro desconhecido ao criar a conta.");
        return;
      }
      setPassword("");
      // A failed grant leaves the account without consent, the safe side; the person is told and pointed to Preferências.
      if (!await offers.grant()) {
        setOffersNotRecorded(true);
        return;
      }
      onSuccess();
    }
    catch {
      renew();
      setError("Erro desconhecido ao criar a conta.");
    }
    finally {
      setLoading(false);
    }
  };

  if (offersNotRecorded) {
    return (
      <div className="space-y-4 py-4">
        <p role="alert" className="text-sm/6">
          Sua conta foi criada, mas não conseguimos registrar que você quer receber ofertas. Você pode ligar isso em Preferências.
        </p>
        <div className="flex flex-col gap-2">
          {/* The form that held the focus is gone; the next step takes it. */}
          <Button type="button" onClick={onSuccess} autoFocus>Continuar</Button>
          <Button asChild variant="link" className="text-sm">
            <a href="/minha-conta/preferencias">Abrir Preferências</a>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      aria-busy={loading}
      className="space-y-4 py-4"
    >
      <div className="space-y-2">
        <Label htmlFor="register-email">E-mail</Label>
        <Input
          id="register-email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="seu@email.com"
          value={email}
          onChange={e => onEmailChange(e.target.value)}
          autoFocus
          required
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="register-password">Senha</Label>
        <PasswordInput id="register-password" name="new-password" autoComplete="new-password" value={password} onChange={setPassword} describedBy="register-password-hint" />
        <p id="register-password-hint" className="text-sm text-muted-foreground">Use pelo menos 6 caracteres.</p>
      </div>

      <div className="flex items-start gap-3 py-1">
        <Checkbox
          id="terms"
          className="mt-1 size-5 cursor-pointer border-muted-foreground"
          checked={agreedToTerms}
          onCheckedChange={checked => setAgreedToTerms(!!checked)}
        />
        <Label
          htmlFor="terms"
          className="
            block min-w-0 cursor-pointer text-sm/6 font-normal wrap-break-word
            hyphens-auto text-muted-foreground
          "
        >
          <span>
            Concordo com os
            {" "}
            <a
              href="/termos-e-condicoes"
              target="_blank"
              rel="noopener noreferrer"
              className={`
                inline font-medium text-primary underline-offset-4
                hover:underline
              `}
            >
              Termos de Uso
            </a>
            {" "}
            e com a
            {" "}
            <a
              href="/politica-de-privacidade"
              target="_blank"
              rel="noopener noreferrer"
              className={`
                font-medium text-primary underline-offset-4
                hover:underline
              `}
            >
              Política de Privacidade
            </a>
            .
          </span>
        </Label>
      </div>

      {offers.offered && (
        <div className="flex items-start gap-3 py-1">
          <Checkbox
            id="offers-consent"
            className="mt-1 size-5 cursor-pointer border-muted-foreground"
            checked={offers.wanted}
            // The answer is read when the account is created, so it cannot change while that is in progress.
            disabled={loading}
            onCheckedChange={checked => offers.setWanted(checked === true)}
          />
          <Label
            htmlFor="offers-consent"
            className="
              block min-w-0 cursor-pointer text-sm/6 font-normal wrap-break-word
              hyphens-auto text-muted-foreground
            "
          >
            Desejo receber comunicações de ofertas e promoções
          </Label>
        </div>
      )}

      {challenge}

      {error && (
        <div
          role="alert"
          className="text-sm text-destructive"
        >
          {error}
        </div>
      )}

      <div className="flex flex-col gap-2 pt-2">
        <Button wrap type="submit" disabled={loading || !ready}>
          {loading ? "Criando conta..." : "Criar conta"}
        </Button>

        <Button
          wrap
          type="button"
          variant="link"
          onClick={onSwitchToLogin}
          className="text-sm"
        >
          Já tem conta? Fazer login
        </Button>
      </div>
    </form>
  );
}
