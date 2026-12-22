const editorialCaller = Symbol("editorialCaller");

export type EditorialCaller = { readonly [editorialCaller]: true };

/** A verified caller is a newsroom editor. */
export interface EditorialCallerDetails {
  editorId: string;
  channel: "newsroom";
  origin: "manual";
}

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

export function editorialCallerDetails(caller: EditorialCaller): EditorialCallerDetails {
  const details = editorialCallers.get(caller);
  if (!details) throw new TypeError("O chamador editorial deve ser verificado.");
  return details;
}
