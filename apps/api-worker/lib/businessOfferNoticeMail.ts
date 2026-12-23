import type { OfferNoticeMessage } from "@tudomacae/advertiser-identity/businessOfferNotice";
import { escapeHtml, type BusinessClaimMail } from "./businessClaimMail";

/** Site path of the confirmation page the "parar de receber" link opens; only its button revokes consent, because scanners follow links. */
export function offersUnsubscribePath(token: string) {
  return `/ofertas/parar/${encodeURIComponent(token)}`;
}

/**
 * The fixed new-ad notice: the owner chooses only the Ad, never the text, so a Business cannot use it
 * to write anything else to the people who favorited it. The product owner approves changes to this text.
 */
export function offerNoticeMail(message: OfferNoticeMessage, publicOrigin: string): BusinessClaimMail {
  const adUrl = new URL(`/anuncio/${encodeURIComponent(message.ad.id)}/${encodeURIComponent(message.ad.slug)}`, publicOrigin);
  adUrl.searchParams.set("utm_source", "aviso-favoritos");
  adUrl.searchParams.set("utm_medium", "email");
  const photoUrl = message.ad.photoPath && new URL(`/api/classifieds/photos/public/${encodeURIComponent(message.ad.photoPath)}?w=640`, publicOrigin).href;
  const unsubscribeUrl = new URL(offersUnsubscribePath(message.unsubscribeToken), publicOrigin).href;
  const business = message.businessTitle;
  const opening = `${business} publicou um anúncio novo no Tudo Macaé:`;
  const reason = `Você recebe este aviso porque favoritou ${business} e aceitou receber ofertas e promoções do Tudo Macaé.`;
  return {
    to: message.to,
    subject: `Novidade de ${business}: ${message.ad.title}`,
    text: [opening, message.ad.title, `Ver o anúncio: ${adUrl.href}`, `${reason} Para parar de receber: ${unsubscribeUrl}`].join("\n\n"),
    html: [
      `<p>${escapeHtml(opening)}</p>`,
      `<h1 style="font-size:20px;margin:16px 0">${escapeHtml(message.ad.title)}</h1>`,
      photoUrl ? `<p><a href="${escapeHtml(adUrl.href)}"><img src="${escapeHtml(photoUrl)}" alt="${escapeHtml(message.ad.title)}" width="320" style="max-width:100%;height:auto;border-radius:8px"></a></p>` : "",
      `<p><a href="${escapeHtml(adUrl.href)}" style="display:inline-block;padding:12px 20px;background:#1d1ad6;color:#ffffff;border-radius:6px;text-decoration:none;font-weight:600">Ver o anúncio</a></p>`,
      `<p style="color:#555;font-size:13px">${escapeHtml(reason)} <a href="${escapeHtml(unsubscribeUrl)}">Parar de receber</a>.</p>`,
    ].join(""),
  };
}
