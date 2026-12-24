const editorialCaller = Symbol("editorialCaller");

export type EditorialCaller = { readonly [editorialCaller]: true };

/** A verified caller is a newsroom editor. */
interface EditorialCallerDetails {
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

const mediaAdministrator = Symbol("mediaAdministrator");
export type MediaAdministratorCaller = { readonly [mediaAdministrator]: true };
export type EditorialMediaCaller = EditorialCaller | MediaAdministratorCaller;
interface MediaAdministratorDetails {
  editorId: string;
  administratorId: string;
  channel: "administration";
}
export type MediaMutationCallerDetails
  = EditorialCallerDetails | MediaAdministratorDetails;
const administrators = new WeakMap<MediaAdministratorCaller, MediaAdministratorDetails>();

/** Derived from the authenticated administration session; valid only for the media interface. */
export function administrativeMediaCaller(administratorId: string): MediaAdministratorCaller {
  const caller = Object.freeze({}) as MediaAdministratorCaller;
  administrators.set(caller, { editorId: administratorId, administratorId, channel: "administration" });
  return caller;
}

export function mediaMutationCallerDetails(caller: EditorialMediaCaller): MediaMutationCallerDetails {
  return administrators.get(caller as MediaAdministratorCaller)
    ?? editorialCallerDetails(caller as EditorialCaller);
}
