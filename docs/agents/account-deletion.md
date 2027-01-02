---
trigger: when_deleting_a_persons_account_on_request
---

# Account deletion

The Privacy Policy (`src/content/privacy-policy.md`) promises that a person's account,
Perfis, Anúncios, favorites and offers choice end within 15 days of a deletion request.
No product operation deletes an account yet; an operator with Cloudflare access does it
by hand in production, in this order. The same removals for test accounts run in
`deleteAccountData` and `deleteSyntheticAccount` (`apps/api-worker/lib/syntheticJourney.ts`);
keep this list in step with them.

The account id and address are personal data: they never enter the repository, a
ticket or a log. Read the id once, from `tudo-macae-authentication-production`:

```sql
SELECT id FROM user WHERE email = ?1;
```

1. **Perfis and Negócios.** For each one the account owns, run the administrators'
   identity deletion ("Excluir perfil" in the administration form,
   `AdminDeleteAdvertiserIdentity`), which removes it with its Anúncios. A Business's
   own favorites go with it through the `classifieds_profile_favorites` trigger.
2. **Remaining Anúncios.** Delete as administrator (`ads.delete`) each Anúncio still
   listed for the account (`ads.forOwner`). Unpublished drafts are visible only to their owner
   (`publications.mine`): the synthetic journey deletes them acting as that account,
   and no administrator path exists, so ask the person to delete them first or record
   the gap with the request.
3. **Favorites and offers choice**, in `tudo-macae-classifieds-production`. Deleting the
   consent row also voids the unsubscribe token sent in notice e-mails:

   ```sql
   DELETE FROM classifieds_favorites WHERE user_id = ?1;
   DELETE FROM classifieds_offers_consents WHERE user_id = ?1;
   ```

4. **The account**, last, in `tudo-macae-authentication-production`. Sessions, sign-in
   methods, recovery and confirmation codes and OAuth grants cascade from `user`
   (`apps/api-worker/migrations/`):

   ```sql
   DELETE FROM user WHERE id = ?1;
   ```

Done when each statement below returns 0 for the id:

```sql
-- tudo-macae-classifieds-production
SELECT (SELECT count(*) FROM classifieds_favorites WHERE user_id = ?1)
  + (SELECT count(*) FROM classifieds_offers_consents WHERE user_id = ?1);
-- tudo-macae-authentication-production
SELECT count(*) FROM user WHERE id = ?1;
```
