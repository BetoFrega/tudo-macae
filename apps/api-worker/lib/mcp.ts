import { z } from "zod";
import { oauthProviderResourceClient } from "@better-auth/oauth-provider/resource-client";
import { TRPCError } from "@trpc/server";
import {
  createAdvertiserProfileToolInputSchema,
  findAdvertiserProfileDuplicatesInputSchema,
  type AdvertiserProfileMutationResult,
} from "@tudomacae/advertiser-identity/administration";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import type { ClassifiedsReadOperation, ClassifiedsWriteOperation } from "@tudomacae/classifieds-client/protocol";
import { authentication, mcpResource } from "./authentication";
import { classifiedsActor, classifiedsContext, classifiedsError } from "./classifiedsHttp";
import type { WorkerDependencies } from "./workerDependencies";

/** Created Businesses' Activity Areas, so the web Worker can refresh the listings it caches. */
const mcpActivityAreasHeader = "x-classifieds-activity-areas";
export const mcpMetadataPath = "/.well-known/oauth-protected-resource/api/mcp";

const serverInfo = { name: "tudo-macae", title: "Tudo Macaé", version: "1.0.0" };
const protocolVersions = ["2025-11-25", "2025-06-18", "2025-03-26"];
const instructions = "Publica Negócios reivindicáveis no Tudo Macaé em nome do administrador que autorizou o conector. "
  + "Antes de criar, consulte list_activity_areas e find_business_duplicates. Uma criação com possível duplicado é recusada: "
  + "o administrador decide esses casos em /admin/perfis/novo. Repita uma criação com a mesma idempotencyKey para obter o mesmo recibo.";

type Classifieds = Awaited<ReturnType<typeof classifiedsContext>>;
type Tool = {
  description: string;
  input: z.ZodType;
  run(classifieds: Classifieds, input: never): Promise<{ result: unknown; activityAreas?: unknown }>;
};

const read = (classifieds: Classifieds, operation: ClassifiedsReadOperation, input: unknown) => classifieds.read(operation, input);
const write = (classifieds: Classifieds, operation: ClassifiedsWriteOperation, input: unknown) => classifieds.write(operation, input);

// A machine never sends the confirmation token: only a person confirms a possible duplicate.
const createInput = createAdvertiserProfileToolInputSchema.omit({ duplicateConfirmationToken: true, state: true });
const getInput = z.strictObject({ id: z.string().trim().min(1) });

const tools: Record<string, Tool> = {
  list_activity_areas: {
    description: "Lista as Categorias e subcategorias ativas, com os ids usados em activityAreas.",
    input: z.strictObject({}),
    async run(classifieds) {
      const catalog = await read(classifieds, "categories.catalog", undefined) as { id: string; name: string; isActive: boolean; subcategories: { id: string; name: string; isActive: boolean }[] }[];
      return { result: catalog.filter(category => category.isActive).map(category => ({
        categoryId: category.id, name: category.name,
        subcategories: category.subcategories.filter(subcategory => subcategory.isActive).map(subcategory => ({ subcategoryId: subcategory.id, name: subcategory.name })),
      })) };
    },
  },
  find_business_duplicates: {
    description: "Procura Negócios e Perfis já cadastrados com nome parecido ou contato igual.",
    input: findAdvertiserProfileDuplicatesInputSchema,
    async run(classifieds, input: z.infer<typeof findAdvertiserProfileDuplicatesInputSchema>) {
      return { result: await read(classifieds, "profiles.admin.duplicates", input) };
    },
  },
  create_claimable_business: {
    description: "Cria um Negócio reivindicável com fonte verificável e devolve o recibo. Recusa possíveis duplicados.",
    input: createInput,
    async run(classifieds, input: z.infer<typeof createInput>) {
      const created = await write(classifieds, "profiles.admin.create", input) as AdvertiserProfileMutationResult;
      return {
        result: { ...created, path: businessCanonicalPath({ id: created.profileId, title: input.title }) },
        activityAreas: created.effects.activityAreas,
      };
    },
  },
  get_claimable_business: {
    description: "Lê um Negócio reivindicável como gravado, para conferir título, contatos, Áreas de atuação e fonte.",
    input: getInput,
    async run(classifieds, input: z.infer<typeof getInput>) {
      return { result: await read(classifieds, "profiles.admin.get", input) };
    },
  },
};

const message = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string(),
  params: z.record(z.string(), z.unknown()).optional(),
});
type Message = z.infer<typeof message>;
type Answer = { result: unknown; activityAreas?: unknown } | { error: { code: number; message: string } };
const toolCall = z.object({ name: z.string(), arguments: z.record(z.string(), z.unknown()).optional() });

const noStore = { "cache-control": "private, no-store" };
const rpc = (id: Message["id"] | null, body: { result: unknown } | { error: { code: number; message: string } }, headers: Record<string, string> = {}) =>
  Response.json({ jsonrpc: "2.0", id, ...body }, { headers: { ...noStore, ...headers } });
/** MCP requires structuredContent to be a JSON object; arrays and scalars travel only in content. */
const toolResult = (value: unknown, isError = false) => ({
  content: [{ type: "text", text: JSON.stringify(value) }],
  ...(value !== null && typeof value === "object" && !Array.isArray(value) ? { structuredContent: value } : {}),
  isError,
});

/** The flag releases the whole surface; without it the endpoint and its metadata do not exist. */
export async function mcpReleased(env: Env) {
  if (!env.FLAGS) return false;
  const details = await env.FLAGS.getBooleanDetails("business-publication-mcp", false);
  return !details.errorCode && details.value === true;
}

export function serveMcpMetadata(env: Env) {
  return Response.json({
    resource: mcpResource(env),
    authorization_servers: [new URL("/api/auth", env.PUBLIC_APP_ORIGIN).href],
    bearer_methods_supported: ["header"],
    scopes_supported: ["offline_access"],
    resource_name: "Tudo Macaé",
  }, { headers: noStore });
}

function initialize(params: Message["params"]) {
  const requested = typeof params?.protocolVersion === "string" ? params.protocolVersion : undefined;
  return {
    protocolVersion: requested && protocolVersions.includes(requested) ? requested : protocolVersions[0],
    capabilities: { tools: { listChanged: false } },
    serverInfo,
    instructions,
  };
}

function listTools() {
  return {
    tools: Object.entries(tools).map(([name, tool]) => ({
      name,
      description: tool.description,
      inputSchema: z.toJSONSchema(tool.input, { io: "input" }),
    })),
  };
}

/** Domain refusals return to the model as tool errors; anything unclassified fails the request. */
async function callTool(params: Message["params"], classifieds: () => Promise<Classifieds>, report: (outcome: string, tool: string) => void): Promise<Answer> {
  const call = toolCall.safeParse(params);
  const tool = call.success && Object.hasOwn(tools, call.data.name) ? tools[call.data.name] : undefined;
  if (!call.success || !tool) return { error: { code: -32602, message: "Ferramenta desconhecida." } };
  const input = tool.input.safeParse(call.data.arguments ?? {});
  if (!input.success) {
    report("invalid", call.data.name);
    return { result: toolResult({ error: "ValidationError", issues: input.error.issues }, true) };
  }
  try {
    const { result, activityAreas } = await tool.run(await classifieds(), input.data as never);
    report("success", call.data.name);
    return { result: toolResult(result), activityAreas };
  }
  catch (cause) {
    const known = classifiedsError(cause);
    if (!known) throw cause;
    report("refused", call.data.name);
    return { result: toolResult({ ...known, message: cause instanceof Error ? cause.message : undefined }, true) };
  }
}

async function dispatch(request: Message, classifieds: () => Promise<Classifieds>, report: (outcome: string, tool: string) => void): Promise<Answer> {
  if (request.method === "initialize") return { result: initialize(request.params) };
  if (request.method === "ping") return { result: {} };
  if (request.method === "tools/list") return { result: listTools() };
  if (request.method === "tools/call") return callTool(request.params, classifieds, report);
  return { error: { code: -32601, message: "Método não suportado." } };
}

type McpDependencies = WorkerDependencies & { authenticationDatabase: D1Database };

async function verifiedSubject(request: Request, env: Env, auth: ReturnType<typeof authentication>) {
  try {
    const payload = await oauthProviderResourceClient(auth).getActions().verifyAccessTokenRequest(request, {
      verifyOptions: { audience: mcpResource(env) },
    });
    return { subject: z.string().min(1).parse(payload.sub) };
  }
  catch (cause) {
    const challenge = z.object({ statusCode: z.literal(401), headers: z.record(z.string(), z.string()) }).safeParse(cause);
    if (!challenge.success) throw cause;
    return { challenge: Response.json({ error: "invalid_token" }, { status: 401, headers: { ...noStore, ...challenge.data.headers } }) };
  }
}

/**
 * Stateless Streamable HTTP: one JSON-RPC message per POST, answered with JSON.
 * The access token names the administrator; the session cookie is never read here.
 */
export async function serveMcp(request: Request, env: Env, dependencies: McpDependencies, auth: ReturnType<typeof authentication>) {
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { ...noStore, allow: "POST" } });
  const verified = await verifiedSubject(request, env, auth);
  if (verified.challenge) return verified.challenge;
  const session = async () => ({ user: { id: verified.subject } });
  const actor = await classifiedsActor({ accounts: dependencies.authenticationDatabase, session, channel: "mcp" })
    .catch((cause: unknown) => {
      if (cause instanceof TRPCError && cause.code === "FORBIDDEN") return undefined;
      throw cause;
    });
  if (!actor?.admin)
    return Response.json({ error: "forbidden" }, { status: 403, headers: noStore });
  const parsed = message.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) return rpc(null, { error: { code: -32600, message: "Mensagem JSON-RPC inválida." } });
  if (parsed.data.id === undefined) return new Response(null, { status: 202, headers: noStore });
  const correlationId = request.headers.get("x-request-id") ?? crypto.randomUUID();
  const report = (outcome: string, tool: string) => console.info(JSON.stringify({
    event: "business_publication_mcp_call", service: "api-worker", environment: env.WORKERS_ENVIRONMENT ?? "unknown",
    release: env.CF_VERSION_METADATA?.id ?? "unknown", correlationId, tool, outcome,
  }));
  const classifieds = () => classifiedsContext({
    request, env, accounts: dependencies.authenticationDatabase, session, channel: "mcp",
    persistence: dependencies.classifiedsPersistence?.(env), qualification: dependencies.classifiedsQualification,
    photoUrl: dependencies.classifiedsPhotoUrl, searchChanges: dependencies.siteSearchChanges?.(env),
  });
  const answer = await dispatch(parsed.data, classifieds, report);
  if ("error" in answer) return rpc(parsed.data.id, answer);
  const headers: Record<string, string> = answer.activityAreas ? { [mcpActivityAreasHeader]: JSON.stringify(answer.activityAreas) } : {};
  return rpc(parsed.data.id, { result: answer.result }, headers);
}
