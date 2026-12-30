import { createAdvertiserProfileAdministration } from "@tudomacae/advertiser-identity/administration";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { createClassifiedsAdministrationStore } from "./db/classifiedsAdministration";

/** Every operation is for an administrator: `administrator` and `adminInput` refuse anyone else. */
export function createClassifiedsProfileAdministration(dependencies: {
  persistence: ClassifiedsPersistence; now(): number; newId(): string; digest(value: string): string; photoUrl?: (path: string) => string;
  administrator(): unknown; adminInput(input: unknown): Record<string, unknown>;
}) {
  const { now, digest, administrator, adminInput } = dependencies;
  const administration = createAdvertiserProfileAdministration({ store: createClassifiedsAdministrationStore(dependencies), now, digestConfirmationEvidence: digest });
  return {
    reads: {
      "profiles.admin.list": (input: unknown) => {
        administrator();
        return administration.list((input ?? {}) as Parameters<typeof administration.list>[0]);
      },
      "profiles.admin.get": (input: unknown) => {
        administrator();
        return administration.get(input as Parameters<typeof administration.get>[0]);
      },
      "profiles.admin.duplicates": (input: unknown) => {
        administrator();
        return administration.findDuplicates(input as Parameters<typeof administration.findDuplicates>[0]);
      },
    },
    writes: {
      "profiles.admin.create": (input: unknown) => administration.create(adminInput(input) as Parameters<typeof administration.create>[0]),
      "profiles.admin.update": (input: unknown) => administration.update(adminInput(input) as Parameters<typeof administration.update>[0]),
      "profiles.admin.delete": (input: unknown) => administration.delete(adminInput(input) as Parameters<typeof administration.delete>[0]),
    },
  };
}
