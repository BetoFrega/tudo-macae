/** Where an account last said yes or no to offers by e-mail. */
export type OffersConsentSource = "signup" | "preferences" | "email-link";

export interface OffersConsent {
  userId: string;
  granted: boolean;
  source: OffersConsentSource;
  changedAt: number;
  /** The credential of the "parar de receber" link; it stays the same across changes. */
  unsubscribeToken: string;
}

export interface OffersConsentStore {
  read(userId: string): Promise<OffersConsent | null>;
  save(consent: OffersConsent): Promise<void>;
  /** Revokes the consent the token belongs to and answers its account, or `null` for an unknown token. */
  revokeByToken(input: { token: string; changedAt: number }): Promise<string | null>;
}

/** Without a stored answer an account has not agreed: no notice reaches it until it says yes. */
export function createOffersConsent(dependencies: { store: OffersConsentStore; now(): number; newToken(): string }) {
  const { store } = dependencies;
  return {
    async read(input: { userId: string }) {
      return { granted: (await store.read(input.userId))?.granted === true };
    },
    async change(input: { userId: string; granted: boolean; source: Exclude<OffersConsentSource, "email-link"> }) {
      const current = await store.read(input.userId);
      await store.save({ ...input, changedAt: dependencies.now(), unsubscribeToken: current?.unsubscribeToken ?? dependencies.newToken() });
      return { granted: input.granted };
    },
    async revoke(input: { token: string }) {
      const userId = await store.revokeByToken({ token: input.token, changedAt: dependencies.now() });
      return userId ? { revoked: true as const, userId } : { revoked: false as const };
    },
  };
}
