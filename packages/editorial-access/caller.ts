const editorialCaller = Symbol("editorialCaller");

export type EditorialCaller = { readonly [editorialCaller]: true };

export interface FirstPartyEditorialCallerDetails {
  editorId: string;
  channel: "newsroom";
  origin: "manual";
}

export interface McpEditorialCallerDetails {
  editorId: string;
  editorialClientId: string;
  channel: "mcp";
}

/** A verified caller is a newsroom editor or an authenticated MCP client, with no Delegation. */
export type EditorialCallerDetails
  = FirstPartyEditorialCallerDetails | McpEditorialCallerDetails;

const editorialCallers = new WeakMap<
  EditorialCaller,
  EditorialCallerDetails
>();

/** A first-party caller is derived from verified authentication, never request data. */
export function firstPartyEditorialCaller(editorId: string): EditorialCaller {
  const caller = Object.freeze({}) as EditorialCaller;
  editorialCallers.set(caller, {
    editorId,
    channel: "newsroom",
    origin: "manual",
  });
  return caller;
}

/** An MCP caller is derived from an authenticated PAT, never request data. */
export function mcpEditorialCaller(input: {
  editorId: string;
  editorialClientId: string;
}): EditorialCaller {
  const caller = Object.freeze({}) as EditorialCaller;
  editorialCallers.set(caller, {
    editorId: input.editorId,
    editorialClientId: input.editorialClientId,
    channel: "mcp",
  });
  return caller;
}

export function editorialCallerDetails(caller: EditorialCaller): EditorialCallerDetails {
  const details = editorialCallers.get(caller);
  if (!details) throw new TypeError("O chamador editorial deve ser verificado.");
  return details;
}
