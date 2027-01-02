import Link from "next/link";
import type { AdministrativeHistoryEntry, AdministrativeOperation, HistoryAccount } from "@tudomacae/advertiser-identity/administrativeHistory";
import { whatsappConfirmationActorId } from "@tudomacae/advertiser-identity/businessClaimWhatsapp";
import { moderationRules } from "@tudomacae/advertiser-identity/moderation";
import { formatSaoPauloDateTime } from "@tudomacae/civil-time";

const operations: Record<Exclude<AdministrativeOperation, "roles_changed">, string> = {
  hide: "Ocultou",
  restore: "Restaurou",
  keep: "Manteve oculto",
  request_review: "Pediu revisão de",
  delete_ad: "Excluiu o anúncio",
  delete_profile: "Excluiu o perfil",
  close_reports: "Decidiu denúncias sobre",
  hide_photos: "Retirou fotos de",
  restore_photos: "Devolveu fotos de",
  claim_approved: "Aprovou o pedido para assumir",
  claim_rejected: "Recusou o pedido para assumir",
};
const systemActors: Partial<Record<string, string>> = {
  "identity-trash-purge": "Sistema, ao fim do prazo da lixeira",
  [whatsappConfirmationActorId]: "Sistema, por uma mensagem do WhatsApp publicado na página",
  "content-report": "Sistema, após denúncia identificada de imagem íntima",
};
/** A review request goes to the administrators, and closing reports concerns the owner only when it confirms a hide, which names its rule. */
const concernsOwner = ({ operation, rule }: AdministrativeHistoryEntry) => operation !== "request_review" && (operation !== "close_reports" || rule !== undefined);
const deleted: readonly AdministrativeOperation[] = ["delete_ad", "delete_profile"];

function accountName(account: HistoryAccount | undefined, id: string) {
  if (account) return account.name ? `${account.name} (${account.email})` : account.email;
  return systemActors[id] ?? "Conta removida";
}

function roleChange({ roles }: AdministrativeHistoryEntry) {
  const changes = [[roles?.admin, "administrador"], [roles?.editor, "editor"]] as const;
  return changes.flatMap(([granted, name]) => (granted === undefined ? [] : [granted ? `Deu o papel de ${name} a` : `Retirou o papel de ${name} de`])).join(" e ");
}

function Target({ entry }: { entry: AdministrativeHistoryEntry }) {
  const { target } = entry;
  if (target.kind === "account") return accountName(entry.account, target.id);
  const title = target.title?.trim() || target.id;
  if (deleted.includes(entry.operation)) return `“${title}”`;
  return (
    <Link
      href={`/admin/${target.kind === "ad" ? "anuncios" : "perfis"}/${encodeURIComponent(target.id)}`}
      className="text-primary underline underline-offset-4"
    >
      {title}
    </Link>
  );
}

export function AdministrativeHistoryList({ items }: { items: AdministrativeHistoryEntry[] }) {
  return (
    <ol className="divide-y divide-border rounded-lg border border-border">
      {items.map(entry => (
        <li key={entry.id} className="space-y-1 p-4 wrap-anywhere">
          <p className="font-medium">
            {entry.operation === "roles_changed" ? roleChange(entry) : operations[entry.operation]}
            {" "}
            <Target entry={entry} />
          </p>
          {entry.rule && <p>{`Regra: ${moderationRules[entry.rule]}`}</p>}
          {entry.reason && <p className="whitespace-pre-line">{`${entry.operation === "request_review" ? "Mensagem" : "Motivo"}: ${entry.reason}`}</p>}
          {entry.ownerNotified === false && concernsOwner(entry) && (
            <p className="text-sm">
              {entry.noticeWithheld ? "O dono não foi avisado, porque a lei proíbe o aviso." : "Ninguém foi avisado, porque não havia dono."}
            </p>
          )}
          {entry.noticeFailed && (
            <p className="text-sm">{entry.operation === "request_review" ? "O e-mail não chegou a algum administrador." : "O e-mail ao dono não foi entregue."}</p>
          )}
          <p className="text-sm text-muted-foreground">
            <time dateTime={new Date(entry.at).toISOString()}>{formatSaoPauloDateTime(entry.at)}</time>
            {` · ${accountName(entry.actor, entry.actorId)}`}
          </p>
        </li>
      ))}
    </ol>
  );
}
