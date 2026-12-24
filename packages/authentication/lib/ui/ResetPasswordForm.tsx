"use client";
import { authenticationRetryMessage } from "../../passwordLogin";
import { useState } from "react";
import { Button } from "@tudomacae/react-primitives/button";
import { Label } from "@tudomacae/react-primitives/label";
import { PasswordInput } from "./PasswordInput";
import { useAuth } from "./authState";
import { useAuthenticationIntegration } from "./integration";
import { useLoginModal } from "./LoginModalContext";

interface NewPasswordFormProps {
  oobCode: string;
}

export function ResetPasswordForm({ oobCode }: NewPasswordFormProps) {
  const { Link, resetPassword, navigation: { redirect, authenticatedDestination } } = useAuthenticationIntegration();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [successEmail, setSuccessEmail] = useState<string | null>(null);
  const loginModal = useLoginModal();
  const { user } = useAuth();
  if (user) {
    redirect(authenticatedDestination);
  }
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const result = await resetPassword(oobCode, password);
      if (!result.success) {
        setError(
          result.retryAfter !== undefined
            ? authenticationRetryMessage(result.retryAfter)
            : result.error === "INVALID_OOB_CODE"
              ? "Este link já foi usado ou venceu."
              : "Não foi possível redefinir a senha. Tente novamente.",
        );
        return;
      }
      setPassword("");
      setSuccessEmail(result.email || null);
    }
    catch {
      setError("Não foi possível redefinir a senha. Tente novamente.");
    }
    finally {
      setLoading(false);
    }
  };

  if (successEmail)
    return (
      <div
        role="status"
        className="w-full max-w-md space-y-3"
      >
        <h1 className="text-2xl font-bold">Senha redefinida</h1>
        <p>
          Senha redefinida com sucesso para
          {" "}
          {successEmail}
          .
        </p>
        <p>Você já pode entrar com sua nova senha.</p>
        <Button onClick={() => loginModal.openLoginModal()}>Entrar</Button>
      </div>
    );

  return (
    <form
      method="post"
      onSubmit={handleSubmit}
      aria-busy={loading}
      className="w-full max-w-md space-y-4 py-4"
    >
      <h1 className="text-2xl font-bold">Crie uma nova senha</h1>
      <div className="space-y-2">
        <Label htmlFor="new-password">Nova senha</Label>
        <PasswordInput id="new-password" name="new-password" autoComplete="new-password" value={password} onChange={setPassword} describedBy="new-password-hint" />
        <p id="new-password-hint" className="text-sm text-muted-foreground">Use pelo menos 6 caracteres.</p>
      </div>

      {error && (
        <div
          role="alert"
          className="text-sm text-destructive"
        >
          {error}
          {error === "Este link já foi usado ou venceu." && (
            <Link
              href="/minha-conta/recuperar-senha"
              className="block underline"
            >
              Solicitar um novo link de recuperação
            </Link>
          )}
        </div>
      )}

      <div className="pt-2">
        <Button type="submit" disabled={loading}>
          {loading ? "Redefinindo senha..." : "Redefinir senha"}
        </Button>
      </div>
    </form>
  );
}
