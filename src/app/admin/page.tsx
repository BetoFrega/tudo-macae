import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Loading } from "@/components/ui/loading";
import { PendingClaimsPanel } from "@/features/business-claim/PendingClaimsPanel";
import { Button } from "@tudomacae/react-primitives/button";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@tudomacae/react-primitives/card";

export const metadata: Metadata = { title: "Painel administrativo | Tudo Macaé" };

const adminSections = [
  {
    title: "Categorias",
    description: "Gerencie as categorias e subcategorias do sistema.",
    href: "/admin/categorias",
    linkText: "Gerenciar Categorias",
  },
  {
    title: "Usuários",
    description: "Visualize todos os usuários cadastrados no sistema.",
    href: "/admin/usuarios",
    linkText: "Ver Usuários",
  },
  {
    title: "Anúncios",
    description: "Visualize todos os anúncios da plataforma, incluindo pausados.",
    href: "/admin/anuncios",
    linkText: "Ver Anúncios",
  },
  {
    title: "Perfis de Anunciantes",
    description: "Visualize e edite todos os perfis de anunciantes do sistema.",
    href: "/admin/perfis",
    linkText: "Ver Perfis",
  },
  {
    title: "Acervo de Mídia",
    description: "Cadastre mídias e edite as que já estão no acervo.",
    href: "/admin/midias",
    linkText: "Ver Acervo",
  },
];

export default function AdminPage() {
  return (
    <div className="space-y-6">
      <Suspense fallback={<Loading />}>
        <PendingClaimsPanel />
      </Suspense>
      <div className={`
        grid grid-cols-1 gap-6
        md:grid-cols-2
        lg:grid-cols-3
      `}
      >
        {adminSections.map(section => (
          <Card key={section.href}>
            <CardHeader>
              <CardTitle>{section.title}</CardTitle>
              <CardDescription>{section.description}</CardDescription>
            </CardHeader>
            <CardFooter>
              <Button asChild wrap>
                <Link href={section.href}>{section.linkText}</Link>
              </Button>
            </CardFooter>
          </Card>
        ))}
      </div>
    </div>
  );
}
