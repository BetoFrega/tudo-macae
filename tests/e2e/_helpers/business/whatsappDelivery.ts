import { createHmac, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { E2E_AUTHENTICATION_FIXTURE_PATH } from "../../../../bin/e2eStack";

/** Stands in for Meta: delivers one `messages` change to the API Worker's webhook, signed with the fixture's disposable secret. */
async function deliver(value: object) {
  const configuration = JSON.parse(await readFile(process.env.AUTHENTICATION_FIXTURE_CONFIGURATION ?? E2E_AUTHENTICATION_FIXTURE_PATH, "utf8")) as { AUTHENTICATION_API_URL: string };
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "e2e", changes: [{ field: "messages", value: {
    messaging_product: "whatsapp", metadata: { display_phone_number: "552231880088", phone_number_id: "100000000000001" }, ...value,
  } }] }] });
  const response = await fetch(new URL("/api/whatsapp/webhook", configuration.AUTHENTICATION_API_URL), {
    method: "POST", body,
    headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${createHmac("sha256", "disposable-whatsapp-app-secret").update(body).digest("hex")}` },
  });
  if (!response.ok) throw new Error(`WhatsApp delivery answered ${response.status}`);
}

export function deliverWhatsappMessage({ from, text, name }: { from: string; text: string; name?: string }) {
  return deliver({
    ...(name ? { contacts: [{ wa_id: from, profile: { name } }] } : {}),
    messages: [{ from, id: `wamid.${randomUUID()}`, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: text } }],
  });
}
