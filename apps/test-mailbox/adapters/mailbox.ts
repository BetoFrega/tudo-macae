/**
 * Test mailbox for production journeys: Email Routing delivers mail sent to
 * `@tests.tudomacae.com.br` here, each message is kept in R2 (the bucket's lifecycle
 * rule deletes it after three days), and a journey holding SYNTHETIC_JOURNEY_TOKEN
 * reads the newest messages for its address.
 */
export type TestMailboxEnv = { TEST_MAIL: R2Bucket; SYNTHETIC_JOURNEY_TOKEN?: string };

const testDomain = "@tests.tudomacae.com.br";
// The domain is public, so anyone can mail it. Email Routing accepts a message only when
// DMARC passes for its header From domain, so requiring our domain there (and on the
// envelope, which may be a bounce subdomain) keeps planted links away from a journey.
const trustedEnvelope = /[@.]tudomacae\.com\.br$/u;
const trustedHeaderFrom = /@tudomacae\.com\.br>?$/u;
// Confirmation and invitation mail is a few kilobytes; anything far larger is not ours.
const maximumMessageBytes = 512 * 1024;
const listedMessages = 10;

type IncomingMessage = Pick<ForwardableEmailMessage, "from" | "to" | "raw" | "rawSize" | "headers" | "setReject">;

export async function receive(message: IncomingMessage, env: TestMailboxEnv, now = Date.now()) {
  const to = message.to.toLowerCase();
  if (!to.endsWith(testDomain)) return message.setReject("Unknown recipient");
  const headerFrom = message.headers.get("from")?.trim().toLowerCase() ?? "";
  if (!trustedEnvelope.test(message.from.toLowerCase()) || !trustedHeaderFrom.test(headerFrom))
    return message.setReject("Unknown sender");
  if (message.rawSize > maximumMessageBytes) return message.setReject("Message too large");
  const raw = await new Response(message.raw).text();
  // Zero-padded time keeps R2's lexicographic listing chronological.
  await env.TEST_MAIL.put(`${to}/${String(now).padStart(15, "0")}-${crypto.randomUUID()}.eml`, raw, {
    customMetadata: { from: message.from, subject: message.headers.get("subject") ?? "" },
  });
}

async function sameSecret(presented: string, expected: string) {
  // Comparing digests keeps the comparison constant-time and independent of length.
  const digest = (value: string) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)).then(bytes => new Uint8Array(bytes));
  const [left, right] = await Promise.all([digest(presented), digest(expected)]);
  return left.reduce((difference, byte, index) => difference | (byte ^ right[index]!), 0) === 0;
}

async function authorized(request: Request, env: TestMailboxEnv) {
  const presented = request.headers.get("authorization")?.replace(/^Bearer /u, "");
  return Boolean(env.SYNTHETIC_JOURNEY_TOKEN && presented && await sameSecret(presented, env.SYNTHETIC_JOURNEY_TOKEN));
}

async function newestKeys(bucket: R2Bucket, to: string) {
  const listed: R2Object[] = [];
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix: `${to}/`, include: ["customMetadata"], ...(cursor ? { cursor } : {}) });
    listed.push(...page.objects);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return listed.sort((a, b) => b.key.localeCompare(a.key)).slice(0, listedMessages);
}

/** `GET /mensagens?para=<address>` answers the newest messages, raw, newest first. */
export async function read(request: Request, env: TestMailboxEnv) {
  if (!(await authorized(request, env))) return new Response(null, { status: 401 });
  const url = new URL(request.url);
  const to = url.searchParams.get("para")?.toLowerCase();
  if (request.method !== "GET" || url.pathname !== "/mensagens" || !to?.endsWith(testDomain))
    return new Response(null, { status: 404 });
  const messages = await Promise.all((await newestKeys(env.TEST_MAIL, to)).map(async object => ({
    receivedAt: Number(object.key.slice(to.length + 1, to.length + 16)),
    from: object.customMetadata?.from ?? "",
    subject: object.customMetadata?.subject ?? "",
    raw: await (await env.TEST_MAIL.get(object.key))?.text() ?? "",
  })));
  return Response.json({ messages }, { headers: { "cache-control": "no-store" } });
}
