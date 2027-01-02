import Link from "next/link";
import type { OpenReportGroup } from "@tudomacae/advertiser-identity/contentReport";
import { reportCategories } from "@tudomacae/advertiser-identity/reportCategories";
import { formatElapsedTime, formatSaoPauloDateTime } from "@tudomacae/civil-time";
import { Badge } from "@tudomacae/react-primitives/badge";
import { Button } from "@tudomacae/react-primitives/button";
import { CloseReportsForm } from "./CloseReportsForm";

const states: Record<OpenReportGroup["state"], string> = { visible: "No site", hidden: "Oculto", trashed: "Na lixeira do dono", removed: "Excluído" };

function Report({ report, readAt }: { report: OpenReportGroup["reports"][number]; readAt: number }) {
  const late = report.decideBy !== undefined && report.decideBy < readAt;
  return (
    <li className="space-y-1 py-3 wrap-anywhere">
      <p className="font-medium">{reportCategories[report.category].label}</p>
      {report.decideBy !== undefined && (
        <p className={late ? "font-medium text-destructive" : "font-medium"}>
          {`${late ? "Prazo legal vencido em" : "Prazo legal para decidir:"} ${formatSaoPauloDateTime(report.decideBy)}`}
        </p>
      )}
      <p className="whitespace-pre-line">{report.text}</p>
      {report.marked.length > 0 && <p className="text-sm">{report.marked.length === 1 ? "1 foto marcada" : `${report.marked.length} fotos marcadas`}</p>}
      {report.removesAt !== undefined && <p className="font-medium">{`Sem decisão, saem do site sozinhas depois de ${formatSaoPauloDateTime(report.removesAt)}`}</p>}
      <p className="text-sm text-muted-foreground">
        {`${report.reporter ? [report.reporter.name, report.reporter.email].filter(Boolean).join(", ") : "Sem identificação"} · ${formatElapsedTime(report.createdAt, readAt)}`}
      </p>
    </li>
  );
}

function ChildSafetySteps() {
  return (
    <div className="space-y-2 rounded-md bg-muted px-3 py-2">
      <p className="font-medium">Se houver sinal de exploração ou abuso:</p>
      <ol className="list-decimal space-y-1 pl-5">
        <li>Oculte o conteúdo e marque “Não avisar o dono”.</li>
        <li>Não copie, baixe nem envie o material a ninguém.</li>
        <li>
          Comunique a Polícia Federal pelo serviço Comunica PF, em
          {" "}
          <a
            href="https://www.gov.br/pf"
            className="text-primary underline underline-offset-4"
          >
            gov.br/pf
          </a>
          , com o endereço da página.
        </li>
        <li>Não exclua o conteúdo antes de a Polícia Federal confirmar que recebeu.</li>
        <li>Se o dono apagar ou trocar algo, uma cópia restrita fica guardada para as autoridades. “Encerrar e manter no site” só apaga essa cópia se nada mudou desde a denúncia.</li>
      </ol>
    </div>
  );
}

export function OpenReportList({ groups, readAt }: { groups: OpenReportGroup[]; readAt: number }) {
  return (
    <ul className="space-y-6">
      {groups.map((group) => {
        const title = group.title.trim() || "Sem título";
        return (
          <li
            key={`${group.kind}:${group.id}`}
            className="space-y-4 rounded-lg border border-border p-4"
          >
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="text-lg font-semibold wrap-anywhere">{title}</h3>
              <Badge
                variant="outline"
                className="max-w-full shrink whitespace-normal"
              >
                {states[group.state]}
              </Badge>
            </div>
            <ul
              aria-label={`Denúncias sobre ${title}`}
              className="divide-y divide-border"
            >
              {group.reports.map(report => <Report key={report.id} report={report} readAt={readAt} />)}
            </ul>
            {group.reports.some(report => report.category === "child_safety") && <ChildSafetySteps />}
            {group.changed && <p className="font-medium">O conteúdo pode ter mudado depois da denúncia, ou parte dele está fora do site. O que você vê agora pode não ser o que foi denunciado. A cópia fica guardada.</p>}
            {group.state !== "removed" && (
              <Button asChild wrap variant="outline" className="min-h-11">
                <Link href={`/admin/${group.kind === "ad" ? "anuncios" : "perfis"}/${encodeURIComponent(group.id)}`}>{group.state === "hidden" ? "Abrir para rever ou restaurar" : "Abrir para analisar ou ocultar"}</Link>
              </Button>
            )}
            <CloseReportsForm
              // New reports, another state or a photo that left change what the decision covers.
              key={`${group.state}:${group.reports.length}:${group.withheld.length}`}
              group={group}
              title={title}
              marked={[...new Set(group.reports.flatMap(report => report.marked))]}
              answers={group.reports.some(report => report.reporter)}
            />
          </li>
        );
      })}
    </ul>
  );
}
