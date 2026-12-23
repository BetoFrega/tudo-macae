import type { AdministratorDigest, FailedNotice } from "@tudomacae/advertiser-identity/administratorDigest";
import { escapeHtml, type BusinessClaimMail } from "./businessClaimMail";

/** A longer list sends the administrator to the full list in /admin. */
const maxItems = 20;

const recipients: Record<FailedNotice["recipient"], string> = {
  claimant: "quem pediu para assumir o negócio",
  owner: "quem administra o negócio",
  administrators: "a administração",
};

interface Section { heading: string; items: { label: string; url: string }[]; more: { path: string; label: string } }

const count = (total: number, one: string, many: string) => `${total} ${total === 1 ? one : many}`;

/** The administrators' daily digest. It names listings, never the accounts behind them, which stay in /admin. */
export function administratorDigestMail(to: string, digest: AdministratorDigest, publicOrigin: string): BusinessClaimMail {
  const url = (path: string) => new URL(path, publicOrigin).href;
  const sections: Section[] = [
    // Failed notices come first: they are the only news that asks for an action.
    { heading: count(digest.failedNotices.length, "aviso não foi enviado", "avisos não foram enviados"), more: { path: "/admin/perfis", label: "Ver todos os perfis" },
      items: digest.failedNotices.map(notice => ({ label: `${notice.businessTitle || "Negócio sem nome"}: avise ${recipients[notice.recipient]}`, url: url(`/admin/perfis/${encodeURIComponent(notice.businessId)}`) })) },
    { heading: count(digest.profiles.length, "página nova", "páginas novas"), more: { path: "/admin/perfis", label: "Ver todos os perfis" },
      items: digest.profiles.map(profile => ({ label: profile.title || "Página sem nome", url: url(`/admin/perfis/${encodeURIComponent(profile.id)}`) })) },
    { heading: count(digest.ads.length, "anúncio novo", "anúncios novos"), more: { path: "/admin/anuncios", label: "Ver todos os anúncios" },
      items: digest.ads.map(ad => ({ label: ad.title || "Anúncio sem título", url: url(`/anuncio/${encodeURIComponent(ad.id)}/${encodeURIComponent(ad.slug)}`) })) },
  ].filter(section => section.items.length > 0);
  const closing = "Este resumo sai às 8h, só nos dias em que há novidade.";
  const shown = sections.map(section => ({ ...section, items: section.items.slice(0, maxItems), more: section.items.length > maxItems ? { ...section.more, path: url(section.more.path) } : undefined }));
  return {
    to,
    subject: `Tudo Macaé hoje: ${sections.map(section => section.heading).join(", ")}`,
    text: [
      ...shown.map(({ heading, items, more }) => [heading, ...items.map(item => `${item.label}\n${item.url}`), ...(more ? [`${more.label}\n${more.path}`] : [])].join("\n\n")),
      closing,
    ].join("\n\n"),
    html: shown.map(({ heading, items, more }) => `<h2>${heading}</h2><ul>${items.map(item => `<li><a href="${escapeHtml(item.url)}">${escapeHtml(item.label)}</a></li>`).join("")}</ul>${more ? `<p><a href="${escapeHtml(more.path)}">${more.label}</a></p>` : ""}`).join("") + `<p>${closing}</p>`,
  };
}
