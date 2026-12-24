import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { repositoryRoot } from "../../../../bin/appPorts";

/** Stands in for Meta: delivers a text message to the API Worker's webhook, signed with the fixture's disposable secret. */
export async function deliverWhatsappMessage({ from, text }: { from: string; text: string }) {
  const configuration = JSON.parse(await readFile(process.env.AUTHENTICATION_FIXTURE_CONFIGURATION ?? `${repositoryRoot}/tests/e2e/test-results/authentication-runtime.json`, "utf8")) as { AUTHENTICATION_API_URL: string };
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "e2e", changes: [{ field: "messages", value: {
    messaging_product: "whatsapp", metadata: { display_phone_number: "552231880088", phone_number_id: "100000000000001" },
    messages: [{ from, id: "wamid.e2e", timestamp: "1", type: "text", text: { body: text } }],
  } }] }] });
  const response = await fetch(new URL("/api/whatsapp/webhook", configuration.AUTHENTICATION_API_URL), {
    method: "POST", body,
    headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${createHmac("sha256", "disposable-whatsapp-app-secret").update(body).digest("hex")}` },
  });
  if (!response.ok) throw new Error(`WhatsApp delivery answered ${response.status}`);
}
