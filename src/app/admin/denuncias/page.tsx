import type { Metadata } from "next";
import { OpenReportList } from "@/features/content-report/OpenReportList";
import { readOpenReports } from "@/features/content-report/openReports";

export const metadata: Metadata = { title: "Denúncias | Tudo Macaé" };

/** The admin layout already refuses non-administrators; the Worker rechecks the role on every call. */
export default async function AdminReportsPage() {
  const { groups, readAt } = await readOpenReports();
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold">Denúncias</h2>
        <p className="mt-2 max-w-prose text-muted-foreground">
          Para tirar um conteúdo do site, abra e oculte. Depois volte aqui e registre a decisão. Quem se identificou recebe a decisão e o motivo por e-mail.
        </p>
      </div>
      {groups.length === 0 ? <p role="status">Nenhuma denúncia esperando decisão.</p> : <OpenReportList groups={groups} readAt={readAt} />}
    </div>
  );
}
