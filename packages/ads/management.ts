import { slugify } from "@tudomacae/text-normalization/slugify";
import { listAdsByUserSchema, listAdsByProfileSchema, type ListAdsByUserInput, type ListAdsByProfileInput, createAdInput, getAdSchema, deleteAdSchema, type DeleteAdInput, type CreateAdInput, type GetAdInput } from "./validation";
import type { AdData, AdRecord } from "./types";
import { AdOperationError } from "./operationError";

export interface AdManagementStore {
  create(record: AdRecord): Promise<string>;
  getById(id: string, includePendingImages?: boolean): Promise<AdData | null>;
  getAll(): Promise<AdData[]>;
  getByUserId(userId: string): Promise<AdData[]>;
  getActiveByProfileId(profileId: string): Promise<AdData[]>;
  /** Resolves with what the owner must be told when someone else deleted the ad. */
  delete(id: string, reason?: string): Promise<AdRemoval | null>;
}
export interface AdRemoval { title: string; reason: string; ownerId?: string; /** The history entry of the deletion. */ auditId: string }
export interface CreateAdParams extends CreateAdInput { userId: string; id?: string }
export interface CreateAdResult { id: string; slug: string }
export type OwnedAdInput = GetAdInput & { userId: string; isAdmin?: boolean | undefined; includePendingImages?: boolean | undefined };

export function createAdManagement(dependencies: {
  store: AdManagementStore;
  canReadOwned?(input: { ad: AdData; userId: string; isAdmin: boolean }): boolean;
}) {
  const { store } = dependencies;
  return {
    async listAll() { return store.getAll(); },
    async listForUser(params: ListAdsByUserInput) { return store.getByUserId(listAdsByUserSchema.parse(params).userId); },
    async listForProfile(params: ListAdsByProfileInput) { return store.getActiveByProfileId(listAdsByProfileSchema.parse(params).profileId); },
    async create(params: CreateAdParams): Promise<CreateAdResult> {
      const fields = createAdInput.parse(params);
      const slug = slugify(fields.title);
      const id = await store.create({ ...fields, userId: params.userId, slug, status: "active", images: [] });
      return { id, slug };
    },
    async delete(params: DeleteAdInput): Promise<AdRemoval | null> {
      const { id, reason } = deleteAdSchema.parse(params);
      if (!await store.getById(id, true)) return null;
      return store.delete(id, reason);
    },
    async read(params: GetAdInput) {
      return store.getById(getAdSchema.parse(params).id);
    },
    async readOwned(params: OwnedAdInput) {
      const ad = await store.getById(getAdSchema.parse(params).id, params.includePendingImages);
      if (!ad) throw new AdOperationError("not-found", "Ad not found");
      if (dependencies.canReadOwned
        ? !dependencies.canReadOwned({ ad, userId: params.userId, isAdmin: params.isAdmin === true })
        : ad.userId !== params.userId && !params.isAdmin) {
        throw new Error("Unauthorized: You can only access your own ads");
      }
      return ad;
    },
  };
}
