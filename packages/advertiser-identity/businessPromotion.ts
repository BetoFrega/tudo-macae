import { encode } from "uqr";
import { businessCanonicalPath } from "./businessPresentation";

/** The points store's only item: one e-mail to the accounts that favorited the Business, about one of its Ads. */
export const offerNoticePrice = 10;

/**
 * Promotion materials a Business unlocks with earned referral points. Each
 * referral is credited once and kept, so a material never closes again, and
 * spending points in the points store lowers the balance, never the earned
 * points compared here. A visitor who signs up through an invite starts with 10
 * welcome points, so the story art is their gift on arrival.
 */
export const promotionMaterials = [
  { key: "story", label: "Arte para story", points: 10 },
  { key: "print", label: "Etiquetas e cardápio com QR", points: 20 },
] as const;

export type PromotionMaterial = (typeof promotionMaterials)[number]["key"];
export type PromotionMedium = "story" | "etiqueta" | "cardapio";

export function promotionMaterialUnlocked(material: PromotionMaterial, points: number) {
  return points >= promotionMaterials.find(item => item.key === material)!.points;
}

/** Public page address a material points to, tagged so visits are counted per material: a story link or a printed QR. */
export function businessPromotionUrl(origin: string, business: { id: string; title: string }, medium: PromotionMedium) {
  const url = new URL(businessCanonicalPath(business), origin);
  url.searchParams.set("utm_source", medium);
  url.searchParams.set("utm_medium", medium === "story" ? "link" : "qr");
  return url.href;
}

/**
 * Square module grid of a QR code; `true` is a dark module. Low error correction
 * keeps a page address under 100 characters at 37 modules, which a phone still
 * reads at 3 cm on a label; raising it makes the code denser.
 */
export function qrModules(text: string): boolean[][] {
  return encode(text, { ecc: "L", border: 2 }).data;
}
export { promotedBusiness } from "./lib/promotedBusiness";
