import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@tudomacae/react-primitives/button";
import { isClaimableAdvertiserProfile } from "@tudomacae/advertiser-identity/model";
import { ownerAccounts } from "@/components/admin-list/ownerAccount";
import { getAllAdvertiserProfiles } from "@/features/advertiser-profile/actions/getAllAdvertiserProfiles";
import { AdminAdvertiserProfileList, type AdminProfile } from "@/features/advertiser-profile/components/AdminAdvertiserProfileList";
import { listUsers } from "@/features/users/actions/listUsers";

export const metadata: Metadata = { title: "Perfis de Anunciantes | Tudo Macaé" };

export default async function AdminProfilesPage() {
  const [profiles, users] = await Promise.all([getAllAdvertiserProfiles(), listUsers()]);
  const ownerOf = ownerAccounts(users);
  const rows = profiles.map((profile): AdminProfile => {
    const owner = ownerOf(profile.userId);
    return {
      id: profile.id, title: profile.title, claimable: isClaimableAdvertiserProfile(profile), trashed: profile.trashedAt !== undefined, hidden: profile.moderation !== undefined,
      phones: (profile.contacts ?? []).map(contact => contact.number), createdAt: profile.createdAt, updatedAt: profile.updatedAt,
      ...(owner ? { owner } : {}),
    };
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="min-w-0 text-2xl font-bold wrap-break-word">Perfis de Anunciantes</h2>
        <Button
          asChild
          className="h-auto min-h-9 shrink py-1.5 text-center whitespace-normal"
        >
          <Link href="/admin/perfis/novo">Criar perfil reivindicável</Link>
        </Button>
      </div>

      <AdminAdvertiserProfileList profiles={rows} />
    </div>
  );
}
