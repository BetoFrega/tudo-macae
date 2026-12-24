import { UserRound } from "lucide-react";
import Link from "next/link";
import { Button } from "@tudomacae/react-primitives/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@tudomacae/react-primitives/card";

export function AdFormMissingProfileCard({ profileManagementHref }: { profileManagementHref?: string | undefined }) {
  const canManageProfiles = !!profileManagementHref;
  return (
    <Card className="mx-auto max-w-lg bg-background shadow-md">
      <CardHeader className="items-center text-center">
        <div className="
          flex size-12 items-center justify-center rounded-xl bg-primary/10
          text-primary
        "
        >
          <UserRound className="size-6" aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-bold tracking-tight">
          {canManageProfiles ? "Diga quem está anunciando" : "Anunciante sem perfil disponível"}
        </h1>
        <CardDescription className="max-w-sm text-base">
          {canManageProfiles
            ? "Cadastre seu negócio ou seu perfil pessoal, com o contato que vai aparecer no anúncio."
            : "Não é possível salvar este anúncio até que o proprietário tenha um negócio ou perfil pessoal."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {canManageProfiles && (
          <Button asChild size="lg" className="w-full">
            <Link href={`${profileManagementHref}/novo`}>Fazer o cadastro</Link>
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
