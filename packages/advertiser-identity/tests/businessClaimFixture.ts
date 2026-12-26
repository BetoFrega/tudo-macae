import {
  createBusinessClaims,
  type BusinessClaimActor, type BusinessClaimAudit, type BusinessClaimLedger, type BusinessClaimPhotoStore, type ClaimedBusiness,
} from "../businessClaim";

export const validCnpj = "11.222.333/0001-81";
export const owner = { id: "owner", admin: false, email: "owner@example.test", emailVerified: true };
export const rival = { id: "rival", admin: false, email: "rival@example.test", emailVerified: true };
export const admin = { id: "admin", admin: true };

export const jpeg = (size = 16) => Uint8Array.from({ length: size }, (_, index) => [0xFF, 0xD8, 0xFF][index] ?? 0);
export const png = () => Uint8Array.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0]);

function photoBucket() {
  const objects = new Map<string, { bytes: Uint8Array; mimeType: string }>();
  const store: BusinessClaimPhotoStore = {
    put: async (key, bytes, mimeType) => {
      objects.set(key, { bytes, mimeType });
    },
    get: async key => objects.get(key) ?? null,
    delete: async (key) => {
      objects.delete(key);
    },
  };
  return { store, objects };
}

export function fixture(options: { photos?: BusinessClaimPhotoStore | null; contestsReleased?: boolean } = {}) {
  const bucket = photoBucket();
  let ledger: BusinessClaimLedger = { revision: 0, claims: [] };
  let business: ClaimedBusiness | null = { title: "Café com Arte", claimable: true, phones: ["22999990000"] };
  const audits: BusinessClaimAudit[] = [];
  const claimed: unknown[] = [];
  const notices: unknown[] = [];
  let sequence = 0;
  const claims = createBusinessClaims({
    store: {
      read: async () => ({ ledger, business }),
      transact: async (_id, change) => {
        const result = change(ledger, business);
        ledger = result.ledger;
        if (result.transfer) business = { ...business!, claimable: false, ownerId: result.transfer.ownerId };
        if (result.audit) audits.push(result.audit);
        return ledger;
      },
      listPending: async () => [{ businessId: "business", ledger, business }],
    },
    ...(options.photos === null ? {} : { photos: options.photos ?? bucket.store }),
    ...(options.contestsReleased === undefined ? {} : { contestsReleased: async () => options.contestsReleased! }),
    now: () => 1_000,
    newId: () => `claim-${++sequence}`,
    claimed: event => claimed.push(event),
    notify: async (sent) => {
      notices.push(...sent);
    },
  });
  const submit = (actor: BusinessClaimActor = owner, operationId = "submit") => claims.submit({ businessId: "business", operationId, actor, responsibleName: "Ana", cnpj: validCnpj });
  const submitPhotos = (photos: unknown, actor: BusinessClaimActor = owner, operationId = "submit") => claims.submit({ businessId: "business", operationId, actor, responsibleName: "Ana", photos });
  return { claims, audits, claimed, notices, submit, submitPhotos, objects: bucket.objects, ledger: () => ledger, business: () => business, setBusiness: (value: ClaimedBusiness | null) => {
    business = value;
  } };
}
