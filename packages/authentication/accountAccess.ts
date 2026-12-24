import z from "zod";
import { authenticationRetryMessage, humanChallengeMessage } from "./lib/attemptMessages";
import type { VerificationResult } from "./emailVerification";

const registration = z.object({
  email: z.email(),
  password: z.string().min(6, "A senha deve ter pelo menos 6 caracteres."),
  challengeToken: z.string().max(2048).optional(),
});
export type AccountCredentials = z.infer<typeof registration>;
export type AccountAccessResult = {
  success: boolean;
  error?: string;
  uid?: string;
  verificationError?: string;
};
export interface AccountAccessDependencies {
  /** `continueUrl` is where the sign-up verification link returns the person. */
  signUp(
    input: AccountCredentials,
    continueUrl?: string,
  ): Promise<
    | {
      status: "created";
      sessionCredential: string;
      verificationCredential: string;
      verification?: VerificationResult;
    }
    | { status: "refused"; reason?: string | undefined; retryAfter?: number }
  >;
  issueSession(
    sessionCredential: string,
    verificationCredential: string,
  ): Promise<AccountAccessResult>;
  sendVerification(
    uid: string,
    sessionCredential: string,
    continueUrl?: string,
  ): Promise<VerificationResult>;
  requestPasswordReset(email: string, challengeToken?: string): Promise<boolean | "challenged" | { retryAfter: number }>;
  resetPassword(
    code: string,
    password: string,
  ): Promise<{
    success: boolean;
    email?: string | undefined;
    error?: string | undefined;
    retryAfter?: number;
  }>;
}
type SignUpOutcome = Awaited<ReturnType<AccountAccessDependencies["signUp"]>>;

function refusalError(account: Extract<SignUpOutcome, { status: "refused" }>) {
  if (account.retryAfter !== undefined) return authenticationRetryMessage(account.retryAfter);
  if (account.reason === "HUMAN_CHALLENGE_FAILED") return humanChallengeMessage;
  if (account.reason === "EMAIL_EXISTS") return "Este e-mail já tem uma conta. Use “Já tem conta? Fazer login” para entrar.";
  if (account.reason?.includes("WEAK_PASSWORD")) return "A senha é muito fraca. Use pelo menos 6 caracteres.";
  return "Erro ao criar conta.";
}

export function createAccountAccess(dependencies: AccountAccessDependencies) {
  async function withVerification(
    account: Extract<SignUpOutcome, { status: "created" }>,
    uid: string,
    session: AccountAccessResult,
    continueUrl: string | undefined,
  ): Promise<AccountAccessResult> {
    try {
      const verification
        = account.verification
          ?? (await dependencies.sendVerification(
            uid,
            account.sessionCredential,
            continueUrl,
          ));
      if (verification.status === "error")
        return { ...session, verificationError: verification.error };
    }
    catch {
      return {
        ...session,
        verificationError:
          "Sua conta foi criada, mas não foi possível enviar a verificação. Abra Verificar e-mail para tentar novamente.",
      };
    }
    return session;
  }
  return {
    async register(input: unknown, continueUrl?: string): Promise<AccountAccessResult> {
      const validation = registration.safeParse(input);
      if (!validation.success)
        return {
          success: false,
          error: validation.error.issues.map(i => i.message).join(", "),
        };
      const account = await dependencies.signUp(validation.data, continueUrl);
      if (account.status === "refused") return { success: false, error: refusalError(account) };
      const session = await dependencies.issueSession(
        account.sessionCredential,
        account.verificationCredential,
      );
      if (!session.success || !session.uid) return session;
      return withVerification(account, session.uid, session, continueUrl);
    },
    async requestPasswordResetEmail(input: unknown) {
      const validation = z.object({ email: z.email(), challengeToken: z.string().max(2048).optional() }).safeParse(input);
      if (!validation.success)
        return {
          success: false,
          error: validation.error.issues.map(i => i.message).join(", "),
        };
      const result = await dependencies.requestPasswordReset(validation.data.email, validation.data.challengeToken);
      if (result === "challenged") return { success: false, error: humanChallengeMessage };
      if (typeof result === "object")
        return { success: false, error: authenticationRetryMessage(result.retryAfter) };
      return result
        ? { success: true }
        : {
            success: false,
            error: "Ocorreu um erro ao enviar o e-mail de redefinição de senha.",
          };
    },
    async resetPassword(code: string, password: string) {
      const validation = z
        .string()
        .min(6, "A senha deve ter pelo menos 6 caracteres.")
        .safeParse(password);
      if (!validation.success)
        return {
          success: false,
          error: validation.error.issues.map(i => i.message).join(", "),
        };
      return dependencies.resetPassword(code, validation.data);
    },
  };
}
