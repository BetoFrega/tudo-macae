import { expect, test } from "vitest";
import { read, receive, type TestMailboxEnv } from "./mailbox";

function memoryBucket() {
  const objects = new Map<string, { body: string; customMetadata: Record<string, string> }>();
  return {
    put: async (key: string, body: string, options: { customMetadata: Record<string, string> }) => {
      objects.set(key, { body, customMetadata: options.customMetadata });
    },
    get: async (key: string) => {
      const found = objects.get(key);
      return found && { text: async () => found.body };
    },
    list: async ({ prefix }: { prefix: string }) => ({
      objects: [...objects].filter(([key]) => key.startsWith(prefix)).map(([key, value]) => ({ key, customMetadata: value.customMetadata })),
      truncated: false,
    }),
  } as unknown as R2Bucket;
}

function message(to: string, raw: string, from = "conta@tudomacae.com.br", headerFrom = "Tudo Macaé <conta@tudomacae.com.br>") {
  const rejected: string[] = [];
  return {
    rejected,
    message: {
      from, to, rawSize: raw.length,
      raw: new Response(raw).body!,
      headers: new Headers({ subject: "Confirme seu e-mail", from: headerFrom }),
      setReject: (reason: string) => { rejected.push(reason); },
    },
  };
}

const token = "journey-token";
const reader = (path: string, authorization = `Bearer ${token}`) => new Request(`https://mailbox.test${path}`, { headers: { authorization } });

test("keeps test-domain mail and answers it newest first to the journey token", async () => {
  const env: TestMailboxEnv = { TEST_MAIL: memoryBucket(), SYNTHETIC_JOURNEY_TOKEN: token };
  await receive(message("Jornada+1@Tests.TudoMacae.com.br", "first link").message, env, 1_000);
  await receive(message("jornada+1@tests.tudomacae.com.br", "second link").message, env, 2_000);
  await receive(message("jornada+2@tests.tudomacae.com.br", "other run").message, env, 3_000);

  const response = await read(reader("/mensagens?para=jornada%2B1@tests.tudomacae.com.br"), env);

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ messages: [
    { receivedAt: 2_000, from: "conta@tudomacae.com.br", subject: "Confirme seu e-mail", raw: "second link" },
    { receivedAt: 1_000, from: "conta@tudomacae.com.br", subject: "Confirme seu e-mail", raw: "first link" },
  ] });
});

test("rejects mail for other domains, from other senders and oversized mail without storing it", async () => {
  const env: TestMailboxEnv = { TEST_MAIL: memoryBucket(), SYNTHETIC_JOURNEY_TOKEN: token };
  const foreign = message("someone@tudomacae.com.br", "x");
  const planted = message("jornada@tests.tudomacae.com.br", "x", "conta@tudomacae.com.br.evil.test");
  // Envelope on our domain, but DKIM and DMARC pass only for the attacker's header From.
  const misaligned = message("jornada@tests.tudomacae.com.br", "x", "conta@tudomacae.com.br", "Tudo Macaé <conta@evil.test>");
  const large = message("jornada@tests.tudomacae.com.br", "x".repeat(512 * 1024 + 1));
  for (const { message: incoming } of [foreign, planted, misaligned, large]) await receive(incoming, env);
  expect([...foreign.rejected, ...planted.rejected, ...misaligned.rejected, ...large.rejected])
    .toEqual(["Unknown recipient", "Unknown sender", "Unknown sender", "Message too large"]);
  expect(await (await read(reader("/mensagens?para=jornada@tests.tudomacae.com.br"), env)).json()).toEqual({ messages: [] });
});

test("refuses readers without the token, with another token, or when no token is configured", async () => {
  const path = "/mensagens?para=jornada@tests.tudomacae.com.br";
  const env: TestMailboxEnv = { TEST_MAIL: memoryBucket(), SYNTHETIC_JOURNEY_TOKEN: token };
  expect((await read(reader(path, ""), env)).status).toBe(401);
  expect((await read(reader(path, "Bearer other"), env)).status).toBe(401);
  expect((await read(reader(path), { TEST_MAIL: memoryBucket() })).status).toBe(401);
  expect((await read(reader("/mensagens?para=beto@gmail.com"), env)).status).toBe(404);
});
