import Link from "next/link";
import { forbidden, unauthorized } from "next/navigation";
import { Suspense } from "react";
import { AreaNavigation } from "@/components/ui/area-navigation";
import { PageLoading } from "@/components/ui/loading";
import { PendingClaimCount } from "@/features/business-claim/PendingClaimCount";
import { PendingTypeRequestCount } from "@/features/business-type-request/PendingTypeRequestCount";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { OpenReportCount } from "@/features/content-report/OpenReportCount";
import { countOpenReports } from "@/features/content-report/openReports";
import { contentReportsVisible } from "@/integrations/advertiser-identity/contentReportVisibility";
import { WaitingConversationCount } from "@/features/support-inbox/WaitingConversationCount";
import { supportInboxAvailable } from "@/features/support-inbox/supportInbox";
import { contentModerationVisible } from "@/integrations/advertiser-identity/contentModerationVisibility";

const adminNavigationItems = [
  {
    href: "/admin/reivindicacoes",
    label: "Pedidos de negócios",
    badge: <Suspense fallback={null}><PendingClaimCount /></Suspense>,
  },
  {
    href: "/admin/categorias",
    label: "Categorias",
    badge: <Suspense fallback={null}><PendingTypeRequestCount /></Suspense>,
  },
  { href: "/admin/usuarios", label: "Usuários" },
  { href: "/admin/anuncios", label: "Anúncios" },
  { href: "/admin/perfis", label: "Perfis de Anunciantes" },
  { href: "/admin/midias", label: "Acervo de Mídia" },
];
const reportsNavigationItem = {
  href: "/admin/denuncias",
  label: "Denúncias",
  badge: <Suspense fallback={null}><OpenReportCount /></Suspense>,
};
const historyNavigationItem = { href: "/admin/historico", label: "Histórico" };
const messagesNavigationItem = {
  href: "/admin/mensagens",
  label: "Mensagens",
  badge: <Suspense fallback={null}><WaitingConversationCount /></Suspense>,
};

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<PageLoading />}>
      <AdminLayoutContent>{children}</AdminLayoutContent>
    </Suspense>
  );
}

type NavigationItems = React.ComponentProps<typeof AreaNavigation>["items"];
const AdminNavigation = ({ items }: { items: NavigationItems }) => <AreaNavigation items={items} label="Navegação da Administração" />;

/** Reports already received still need a decision after the release closes. */
async function OpenReportsNavigation({ items }: { items: NavigationItems }) {
  const listed = await countOpenReports().then(count => count > 0, () => false);
  return <AdminNavigation items={listed ? [reportsNavigationItem, ...items] : items} />;
}

export async function AdminLayoutContent({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!user.isAdmin) return forbidden();
  const [history, messages, reports] = await Promise.all([contentModerationVisible(), supportInboxAvailable(), contentReportsVisible()]);
  const items = [...(messages ? [messagesNavigationItem] : []), ...adminNavigationItems, ...(history ? [historyNavigationItem] : [])];

  return (
    <div className="@container">
      <div className="container mx-auto px-4 py-8">
        <h1 className="mb-8 text-3xl font-bold wrap-break-word">
          <Link href="/admin">Painel Administrativo</Link>
        </h1>
        <div className={`
          flex flex-col gap-6
          @3xl:flex-row @3xl:gap-8
        `}
        >
          <aside className="
            w-full
            @3xl:w-64 @3xl:shrink-0
          "
          >
            {reports
              ? <AdminNavigation items={[reportsNavigationItem, ...items]} />
              : <Suspense fallback={<AdminNavigation items={items} />}><OpenReportsNavigation items={items} /></Suspense>}
          </aside>
          <main className="min-w-0 flex-1">{children}</main>
        </div>
      </div>
    </div>
  );
}
