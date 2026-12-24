import type { OffersConsentSource, OffersConsentStore } from "@tudomacae/advertiser-identity/offersConsent";

type ConsentRow = { user_id: string; granted: number; source: OffersConsentSource; changed_at: number; unsubscribe_token: string };

export function createClassifiedsOffersConsentStore(database: D1Database): OffersConsentStore {
  return {
    async read(userId) {
      const row = await database.prepare("SELECT user_id, granted, source, changed_at, unsubscribe_token FROM classifieds_offers_consents WHERE user_id = ?").bind(userId).first<ConsentRow>();
      return row && { userId: row.user_id, granted: row.granted === 1, source: row.source, changedAt: row.changed_at, unsubscribeToken: row.unsubscribe_token };
    },
    async save(consent) {
      // The first token stays: an e-mail already sent keeps a working "parar de receber" link.
      await database.prepare(`INSERT INTO classifieds_offers_consents (user_id, granted, source, changed_at, unsubscribe_token) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (user_id) DO UPDATE SET granted = excluded.granted, source = excluded.source, changed_at = excluded.changed_at`)
        .bind(consent.userId, consent.granted ? 1 : 0, consent.source, consent.changedAt, consent.unsubscribeToken).run();
    },
    async revokeByToken({ token, changedAt }) {
      const row = await database.prepare("UPDATE classifieds_offers_consents SET granted = 0, source = 'email-link', changed_at = ? WHERE unsubscribe_token = ? RETURNING user_id")
        .bind(changedAt, token).first<{ user_id: string }>();
      return row?.user_id ?? null;
    },
  };
}

/** Removes the account's offers choice; the manual account deletion in `docs/agents/account-deletion.md` runs the same statement. */
export async function deleteAccountOffersConsent(database: D1Database, userId: string) {
  await database.prepare("DELETE FROM classifieds_offers_consents WHERE user_id = ?").bind(userId).run();
}
