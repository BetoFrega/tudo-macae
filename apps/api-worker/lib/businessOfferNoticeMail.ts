import type { OfferNoticeMessage } from "@tudomacae/advertiser-identity/businessOfferNotice";
import { escapeHtml, type BusinessClaimMail } from "./businessClaimMail";

/**
 * The fixed new-ad notice: the owner chooses only the Ad, never the text, so a Business cannot use it
 * to write anything else to the people who favorited it. The product owner approves changes to this text.
 */
export function offerNoticeMail(message: OfferNoticeMessage, publicOrigin: string): BusinessClaimMail {
  const adUrl = new URL(`/anuncio/${encodeURIComponent(message.ad.id)}/${encodeURIComponent(message.ad.slug)}`, publicOrigin);
  adUrl.searchParams.set("utm_source", "aviso-favoritos");
  adUrl.searchParams.set("utm_medium", "email");
  const photoUrl = message.ad.photoPath && new URL(`/api/classifieds/photos/public/${encodeURIComponent(message.ad.photoPath)}?w=640`, publicOrigin).href;
  // The link opens a confirmation page; only its button revokes consent, because scanners follow links.
  const unsubscribeUrl = message.unsubscribeToken && new URL(`/ofertas/parar/${encodeURIComponent(message.unsubscribeToken)}`, publicOrigin).href;
  const business = message.businessTitle;
  const opening = `${business} publicou um anúncio novo no Tudo Macaé:`;
  // Titles may be one long word: each text that carries one breaks anywhere, or it widens a phone screen.
  const wrap = "overflow-wrap:anywhere;word-break:break-word";
  const reason = unsubscribeUrl
    ? `Você recebe este aviso porque favoritou ${business} e aceitou receber ofertas e promoções do Tudo Macaé.`
    : `Esta é a sua cópia do aviso enviado a quem favoritou ${business}.`;
  return {
    to: message.to,
    subject: `${unsubscribeUrl ? "" : "Cópia: "}Novidade de ${business}: ${message.ad.title}`,
    text: [opening, message.ad.title, `Ver o anúncio: ${adUrl.href}`, unsubscribeUrl ? `${reason} Para parar de receber: ${unsubscribeUrl}` : reason].join("\n\n"),
    html: [
      `<p style="${wrap}">${escapeHtml(opening)}</p>`,
      `<h1 style="font-size:20px;margin:16px 0;${wrap}">${escapeHtml(message.ad.title)}</h1>`,
      photoUrl ? `<p><a href="${escapeHtml(adUrl.href)}"><img src="${escapeHtml(photoUrl)}" alt="${escapeHtml(message.ad.title)}" width="320" style="max-width:100%;height:auto;border-radius:8px"></a></p>` : "",
      `<p><a href="${escapeHtml(adUrl.href)}" style="display:inline-block;padding:12px 20px;background:#1d1ad6;color:#ffffff;border-radius:6px;text-decoration:none;font-weight:600">Ver o anúncio</a></p>`,
      `<p style="color:#555;font-size:13px;${wrap}">${escapeHtml(reason)}${unsubscribeUrl ? ` <a href="${escapeHtml(unsubscribeUrl)}">Parar de receber</a>.` : ""}</p>`,
    ].join(""),
  };
}
