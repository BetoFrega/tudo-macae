/**
 * Loopback stand-in for the site search Worker and the PostHog endpoints the app
 * reaches. The e2e stack serves it so Playwright controls the provider without
 * depending on an external ranking.
 *
 * - PostHog: `/flags` returns no flags; event capture is accepted and discarded.
 * - Search: tests script one reply per query, or per need of the business-type choice,
 *   through `PUT /__replies`; any other query returns no chunks and any other need no type.
 */
import { writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { LOOPBACK } from "../../../bin/appPorts.ts";
import { E2E_SITE_SEARCH_FAKE_PATH } from "../../../bin/e2eStack.ts";

export const SITE_SEARCH_FAKE_TOKEN = "phc_e2e_site_search";

export interface SiteSearchFakeReply {
  status: number;
  body: unknown;
}

async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  let body = "";
  for await (const chunk of request) body += chunk;
  try {
    const value: unknown = JSON.parse(body);
    return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
  }
  catch {
    return {};
  }
}

interface FakeState {
  replies: Map<string, SiteSearchFakeReply>;
}

interface FakeRequest {
  body: Record<string, unknown>;
  send(status: number, body: unknown): void;
}

type FakeRoute = (state: FakeState, request: FakeRequest) => void;

function evaluateFlags(_state: FakeState, { body, send }: FakeRequest) {
  if (body.api_key !== SITE_SEARCH_FAKE_TOKEN) return send(401, {});
  send(200, { flags: {} });
}

function search(state: FakeState, { body, send }: FakeRequest) {
  const reply = state.replies.get(String(body.query));
  if (reply) send(reply.status, reply.body);
  else send(200, { chunks: [], durationMs: 1 });
}

function chooseBusinessType(state: FakeState, { body, send }: FakeRequest) {
  const reply = state.replies.get(String(body.need));
  if (reply) send(reply.status, reply.body);
  else send(200, { type: null, durationMs: 1 });
}

function scriptReply(state: FakeState, { body, send }: FakeRequest) {
  if (typeof body.query !== "string") return send(404, {});
  state.replies.set(body.query, body.reply as SiteSearchFakeReply);
  send(204, {});
}

const routes: Record<string, FakeRoute> = {
  "POST /flags": evaluateFlags,
  "POST /i/v0/e": (_state, { send }) => send(200, {}),
  "POST /search": search,
  "POST /business-type": chooseBusinessType,
  "PUT /__replies": scriptReply,
};

export async function startSiteSearchFake() {
  const state: FakeState = { replies: new Map() };
  const server = createServer(async (request, response) => {
    const send = (status: number, body: unknown) => {
      response.writeHead(status, {
        "content-type": "application/json",
        "access-control-allow-origin": request.headers.origin ?? "*",
        "access-control-allow-headers": "content-type",
        "access-control-allow-methods": "POST, OPTIONS",
      });
      response.end(JSON.stringify(body));
    };
    if (request.method === "OPTIONS") return send(204, {});
    const url = new URL(request.url ?? "/", "http://fake");
    const path = url.pathname.replace(/\/$/u, "");
    const body = request.method === "POST" || request.method === "PUT" ? await readJson(request) : {};
    const route = routes[`${request.method} ${path}`];
    if (route) return route(state, { body, send });
    send(404, {});
  });
  await new Promise<void>(resolve => server.listen(0, LOOPBACK, resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("Site search fake has no TCP address");
  const url = `http://${LOOPBACK}:${address.port}`;
  writeFileSync(E2E_SITE_SEARCH_FAKE_PATH, JSON.stringify({ url }));
  // Never keeps the stack alive on its own; the supervised children do.
  server.unref();
  return {
    url,
    env: {
      SITE_SEARCH_URL: url,
      NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN: SITE_SEARCH_FAKE_TOKEN,
      NEXT_PUBLIC_POSTHOG_HOST: url,
    },
  };
}
