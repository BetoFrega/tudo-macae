import type { AdministratorDigest, NoticeFailure } from "@tudomacae/advertiser-identity/administratorDigest";
import { reportCategories } from "@tudomacae/advertiser-identity/contentReport";
import { escapeHtml, type BusinessClaimMail } from "./businessClaimMail";

/** Items listed per section; the administrative list holds the rest. */
const itemsPerSection = 10;

type Line = { text: string; path: string };
type Section = { heading: string; lines: Line[]; list: Line };

const counted = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const oneLine = (title: string, fallback: string) => title.replace(/\s+/gu, " ").trim() || fallback;

const undelivered: Record<NoticeFailure["audience"], (title: string) => string> = {
  administrators: title => `O aviso de um pedido para assumir ${title} não chegou a algum administrador.`,
  claimant: title => `O aviso da decisão sobre ${title} não chegou a quem fez o pedido.`,
  owner: title => `O aviso sobre a contestação de ${title} não chegou ao dono atual.`,
};

function sectionsOf({ businesses, ads, noticeFailures, openReports }: AdministratorDigest): Section[] {
  return [
    { heading: counted(openReports.length, "denúncia esperando decisão", "denúncias esperando decisão"), list: { text: "Ver as denúncias", path: "/admin/denuncias" },
      lines: openReports.map(({ title, category }) => ({ text: `${oneLine(title, "Sem título")}: ${reportCategories[category].label}`, path: "/admin/denuncias" })) },
    { heading: counted(businesses.length, "Negócio novo", "Negócios novos"), list: { text: "Ver todos os perfis", path: "/admin/perfis" },
      lines: businesses.map(({ id, title, claimable }) => ({ text: `${oneLine(title, "Negócio sem nome")}${claimable ? " (reivindicável)" : ""}`, path: `/admin/perfis/${encodeURIComponent(id)}` })) },
    { heading: counted(ads.length, "Anúncio novo", "Anúncios novos"), list: { text: "Ver todos os anúncios", path: "/admin/anuncios" },
      lines: ads.map(({ id, title, slug }) => ({ text: oneLine(title, "Anúncio sem título"), path: `/anuncio/${encodeURIComponent(id)}/${encodeURIComponent(slug || "-")}` })) },
    { heading: counted(noticeFailures.length, "aviso não enviado", "avisos não enviados"), list: { text: "Ver os pedidos", path: "/admin/reivindicacoes" },
      lines: noticeFailures.map(({ businessId, businessTitle, audience }) => ({ text: undelivered[audience](oneLine(businessTitle, "um negócio")), path: `/admin/perfis/${encodeURIComponent(businessId)}` })) },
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
