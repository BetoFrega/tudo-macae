import type { ActivityArea, AdvertiserIdentityType, AdvertiserProfileData, AdvertiserProfileRecord } from "../model";
import type { ProfileCreationReplay, ProfileWriteContext, ValidateProfileWrite } from "./advertiserProfileRules";

export interface ProfileStore {
  create(
    record: AdvertiserProfileRecord & { createdAt: number; updatedAt: number },
    validate: ValidateProfileWrite,
    replay?: ProfileCreationReplay,
  ): Promise<string>;
  update(
    id: string,
    fields: Partial<Omit<AdvertiserProfileRecord, "userId">> & {
      updatedAt: number;
    },
    validate?: ValidateProfileWrite,
    expectedRevision?: number,
  ): Promise<void>;
  /** Applies a non-null decision to the profile read in the same transaction. */
  classify(
    id: string,
    decide: (
      current: AdvertiserProfileData | null,
      context: ProfileWriteContext,
    ) => Promise<{ identityType: AdvertiserIdentityType; updatedAt: number } | null>,
  ): Promise<void>;
  getById(id: string): Promise<AdvertiserProfileData | null>;
  getByUserId(userId: string): Promise<AdvertiserProfileData[]>;
  getAll(): Promise<AdvertiserProfileData[]>;
  getByActivityArea(area: ActivityArea): Promise<AdvertiserProfileData[]>;
  updateActivityAreas(
    id: string,
    update: (current: ActivityArea[]) => ActivityArea[],
  ): Promise<void>;
}
