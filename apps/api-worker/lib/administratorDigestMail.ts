import type { AdministratorDigest, ClaimNoticeFailure, ModerationNoticeFailure, NoticeFailure, ReportNoticeFailure } from "@tudomacae/advertiser-identity/administratorDigest";
import { reportDecisionAnchor } from "@tudomacae/advertiser-identity/reportDecisionAnchor";
import { reportCategories } from "@tudomacae/advertiser-identity/reportCategories";
import { escapeHtml, type BusinessClaimMail } from "./businessClaimMail";

/** Items listed per section; the administrative list holds the rest. */
const itemsPerSection = 10;

type Line = { text: string; path: string };
type Section = { heading: string; lines: Line[]; list: Line };

const counted = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const oneLine = (title: string, fallback: string) => title.replace(/\s+/gu, " ").trim() || fallback;

const undelivered: Record<ClaimNoticeFailure["audience"], (title: string) => string> = {
  administrators: title => `O aviso de um pedido para assumir ${title} não chegou a algum administrador.`,
  claimant: title => `O aviso da decisão sobre ${title} não chegou a quem fez o pedido.`,
  owner: title => `O aviso sobre a contestação de ${title} não chegou ao dono atual.`,
};

const undeliveredModeration: Record<ModerationNoticeFailure["audience"], (title: string) => string> = {
  administrators: title => `O aviso de um pedido de revisão sobre ${title} não chegou a algum administrador.`,
  owner: title => `O aviso da decisão sobre ${title} não chegou ao dono.`,
};
const undeliveredReport: Record<ReportNoticeFailure["audience"], (title: string) => string> = {
  administrators: title => `O aviso de uma denúncia urgente sobre ${title} não chegou a algum administrador.`,
  reporter: title => `Um aviso sobre a denúncia de ${title} não chegou a quem denunciou.`,
};
/** A receipt points to the queue; a decision, to its record in the history. */
function reporterFailureLine({ reported, moment }: ReportNoticeFailure, title: string): Line {
  if (moment === "received") return { text: `O aviso de recebimento da denúncia de ${title} não chegou a quem denunciou.`, path: reports.path };
  if (moment === "decided" && reported.id) return { text: `O aviso da decisão sobre a denúncia de ${title} não chegou a quem denunciou.`, path: `${history.path}#${reportDecisionAnchor(reported.kind, reported.id)}` };
  return { text: undeliveredReport.reporter(title), path: history.path };
}
const claims = { text: "Ver os pedidos", path: "/admin/reivindicacoes" };
const reports = { text: "Ver as denúncias", path: "/admin/denuncias" };
const history = { text: "Ver o histórico", path: "/admin/historico" };

function failureLine(failure: NoticeFailure): Line {
  const named = ({ kind, title }: { kind: "business" | "ad"; title: string }) => oneLine(title, kind === "ad" ? "um anúncio" : "um negócio");
  if ("moderated" in failure) return { text: undeliveredModeration[failure.audience](named(failure.moderated)), path: history.path };
  if ("reported" in failure) {
    const title = named(failure.reported);
    return failure.audience === "administrators" ? { text: undeliveredReport.administrators(title), path: reports.path } : reporterFailureLine(failure, title);
  }
  return { text: undelivered[failure.audience](oneLine(failure.businessTitle, "um negócio")), path: `/admin/perfis/${encodeURIComponent(failure.businessId)}` };
}

function sectionsOf({ businesses, ads, noticeFailures, openReports }: AdministratorDigest): Section[] {
  return [
    { heading: counted(openReports.length, "denúncia esperando decisão", "denúncias esperando decisão"), list: reports,
      lines: openReports.map(({ title, category }) => ({ text: `${oneLine(title, "Sem título")}: ${reportCategories[category].label}`, path: reports.path })) },
    { heading: counted(businesses.length, "Negócio novo", "Negócios novos"), list: { text: "Ver todos os perfis", path: "/admin/perfis" },
      lines: businesses.map(({ id, title, claimable }) => ({ text: `${oneLine(title, "Negócio sem nome")}${claimable ? " (reivindicável)" : ""}`, path: `/admin/perfis/${encodeURIComponent(id)}` })) },
    { heading: counted(ads.length, "Anúncio novo", "Anúncios novos"), list: { text: "Ver todos os anúncios", path: "/admin/anuncios" },
      lines: ads.map(({ id, title, slug }) => ({ text: oneLine(title, "Anúncio sem título"), path: `/anuncio/${encodeURIComponent(id)}/${encodeURIComponent(slug || "-")}` })) },
    { heading: counted(noticeFailures.length, "aviso não enviado", "avisos não enviados"), list: noticeFailures.some(failure => "businessId" in failure) ? claims : history,
      lines: noticeFailures.map(failureLine) },
  ].filter(section => section.lines.length > 0);
}

/** The daily digest for one administrator; the subject carries counts only, never a title someone else wrote. */
export function administratorDigestMail(to: string, digest: AdministratorDigest, publicOrigin: string): BusinessClaimMail {
  const url = (path: string) => new URL(path, publicOrigin).href;
  const sections = sectionsOf(digest).map(section => ({
    ...section, shown: section.lines.slice(0, itemsPerSection), hidden: Math.max(0, section.lines.length - itemsPerSection),
  }));
  const introduction = "O que apareceu no Tudo Macaé desde o último resumo:";
  const more = (hidden: number) => `E mais ${hidden}.`;
  const link = ({ text, path }: Line) => `<a href="${escapeHtml(url(path))}">${escapeHtml(text)}</a>`;
  return {
    to,
    subject: `Resumo do Tudo Macaé: ${sections.map(section => section.heading).join(", ")}`,
    text: [introduction, ...sections.map(({ heading, shown, hidden, list }) => [
      heading, ...shown.map(line => `- ${line.text}\n  ${url(line.path)}`), ...(hidden ? [more(hidden)] : []), `${list.text}: ${url(list.path)}`,
    ].join("\n"))].join("\n\n"),
    html: [`<p>${escapeHtml(introduction)}</p>`, ...sections.map(({ heading, shown, hidden, list }) =>
      `<h2>${escapeHtml(heading)}</h2><ul>${shown.map(line => `<li>${link(line)}</li>`).join("")}</ul>${hidden ? `<p>${more(hidden)}</p>` : ""}<p>${link(list)}</p>`)].join(""),
  };
}
