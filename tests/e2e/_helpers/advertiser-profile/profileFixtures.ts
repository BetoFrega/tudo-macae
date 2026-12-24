import type { ActivityArea, AdvertiserProfileData, AdvertiserProfileRecord } from "@tudomacae/advertiser-identity/model";
import { AdvertiserProfileAdministrationError } from "@tudomacae/advertiser-identity/administration";
import type { UserCredentials } from "../auth/auth-test-utils";
import { classifiedsFixtureClient, withClassifiedsAdministrator } from "../ads/classifiedsFixtureClient";

type ProfileInput = Pick<AdvertiserProfileRecord, "title" | "description" | "activityAreas" | "referredBy"> & Required<Pick<AdvertiserProfileRecord, "contacts">>;
type ClaimableInput = ProfileInput & { activityAreas: ActivityArea[]; sourceUrl: string };
type AdministrationResult = { profileId: string };

/** Creates a profile owned by `owner` through the API Worker. */
export async function createProfileFixture(owner: UserCredentials, input: ProfileInput) {
  const client = await classifiedsFixtureClient(owner);
  return client.write<string>("profiles.create", { ...input, operationId: crypto.randomUUID() });
}

export async function readProfileFixture(owner: UserCredentials, id: string) {
  const client = await classifiedsFixtureClient(owner);
  return client.read<AdvertiserProfileData | null>("profiles.private", { id });
}

export async function listProfileFixtures(owner: UserCredentials) {
  const client = await classifiedsFixtureClient(owner);
  return client.read<AdvertiserProfileData[]>("profiles.forOwner", { userId: owner.uid });
}

export type ClaimableProfileFixture = { id: string };

/**
 * Creates a claimable Business as an administrator, confirming the expected shared-contact duplicates. A parallel spec
 * can change the duplicates between the refusal and the confirmation, so each refusal is answered with its own token.
 */
export async function createClaimableProfileFixture(input: ClaimableInput): Promise<ClaimableProfileFixture> {
  return withClassifiedsAdministrator(async (client) => {
    const create = async (attemptsLeft: number, duplicateConfirmationToken?: string): Promise<AdministrationResult> => {
      try {
        return await client.write<AdministrationResult>("profiles.admin.create", { ...input, idempotencyKey: crypto.randomUUID(), duplicateConfirmationToken });
      }
      catch (error) {
        if (!(error instanceof AdvertiserProfileAdministrationError)
          || (error.code !== "possibleDuplicate" && error.code !== "duplicateConfirmationChanged")
          || attemptsLeft === 1) throw error;
        return create(attemptsLeft - 1, String(error.details.confirmationToken));
      }
    };
    const result = await create(10);
    return { id: result.profileId };
  });
}
