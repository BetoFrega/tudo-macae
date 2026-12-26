/** A wa.me conversation with a Brazilian number, with the message already written. */
export function whatsappHref(number: string, text: string) {
  const url = new URL(`/55${number}`, "https://wa.me");
  url.searchParams.set("text", text);
  return url.href;
}
