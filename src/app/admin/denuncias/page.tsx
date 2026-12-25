import type { Metadata } from "next";
import { QueueDecisions } from "@/components/admin-list/QueueDecisions";
import { OpenReportList } from "@/features/content-report/OpenReportList";
import { readOpenReports } from "@/features/content-report/openReports";

export const metadata: Metadata = { title: "Denúncias | Tudo Macaé" };

export default async function AdminReportsPage() {
  const { groups, readAt } = await readOpenReports();
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold wrap-anywhere">Denúncias</h2>
        <p className="mt-2 max-w-prose text-muted-foreground">
          Para tirar um conteúdo do site, abra e oculte. Depois volte aqui e registre a decisão. Quem se identificou recebe a decisão e o motivo por e-mail.
        </p>
      </div>
      <QueueDecisions>
        {groups.length === 0 ? <p>Nenhuma denúncia esperando decisão.</p> : <OpenReportList groups={groups} readAt={readAt} />}
      </QueueDecisions>
    </div>
  );
}
