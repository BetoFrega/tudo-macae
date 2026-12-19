import { formatPhoneNumber } from "../phonePresentation";

/** What promotion materials print about a Business: its first WhatsApp number, formatted. */
export function promotedBusiness(profile: { id: string; title: string; description?: string; contacts?: { number: string; isWhatsapp: boolean }[] }) {
  const whatsapp = profile.contacts?.find(contact => contact.isWhatsapp)?.number;
  return {
    id: profile.id,
    title: profile.title,
    description: profile.description ?? "",
    ...(whatsapp ? { whatsapp: formatPhoneNumber(whatsapp) } : {}),
  };
}
