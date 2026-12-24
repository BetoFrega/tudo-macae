import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Button } from "@tudomacae/react-primitives/button";
import AdminAdvertiserProfileForm from "@/features/advertiser-profile/components/AdminAdvertiserProfileForm";
import { getCategoriesLive } from "@/features/categories/actions/getCategories";

export const metadata: Metadata = { title: "Novo perfil reivindicável | Tudo Macaé" };

export default async function AdminCreateClaimableProfilePage() {
  await connection();
  const categories = await getCategoriesLive();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="
          min-w-0 flex-1 basis-44 text-2xl font-bold wrap-break-word
        "
        >
          Novo perfil reivindicável
        </h2>
        <Button variant="outline" asChild>
          <Link href="/admin/perfis">Voltar</Link>
        </Button>
      </div>
      <p className="max-w-2xl text-muted-foreground">
        Cadastre informações públicas de um negócio sem atribuir o perfil à sua conta administrativa. A foto pode ser adicionada depois, pela edição do perfil.
      </p>
      <AdminAdvertiserProfileForm
        mode="create-claimable"
        initialData={{ title: "", contacts: [], activityAreas: [] }}
        categories={categories}
      />
    </div>
  );
}
