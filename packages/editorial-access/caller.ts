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

/** Inventory mutations authorize the authenticated MCP client directly. */
export type EditorialInventoryMutationCallerDetails
  = FirstPartyEditorialCallerDetails | McpEditorialCallerDetails;

const editorialCallers = new WeakMap<
  EditorialCaller,
  EditorialInventoryMutationCallerDetails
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

export function editorialInventoryMutationCallerDetails(
  caller: EditorialCaller,
): EditorialInventoryMutationCallerDetails {
  const details = editorialCallers.get(caller);
  if (!details) throw new TypeError("O chamador editorial deve ser verificado.");
  return details;
}

export function editorialCallerDetails(caller: EditorialCaller) {
  const details = editorialCallers.get(caller);
  if (!details) throw new TypeError("O chamador editorial deve ser verificado.");
  return details;
}
