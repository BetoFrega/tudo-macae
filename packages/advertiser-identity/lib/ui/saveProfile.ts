import type { useProfileCommands } from "./context";
import type { ProfileOperationError } from "./AdvertiserProfileFormAlerts";

interface Save {
  formData: FormData;
  profileId: string | undefined;
  commands: ReturnType<typeof useProfileCommands>;
  onConflict(currentRevision: number): void;
  onError(error: ProfileOperationError): void;
  onPersonalTaken(): void;
  onAlreadyCreated(profileId: string): void;
}

/** Creates or edits the page, and tells the form why it refused. `null` means nothing was saved. */
export async function saveProfile({ formData, profileId, commands, ...on }: Save) {
  if (profileId) {
    const result = await commands.updateAdvertiserProfile(profileId, formData);
    if (result.success) return { profileId, revision: result.revision };
    if (result.outcome === "conflict") on.onConflict(result.currentRevision);
    on.onError(result.outcome);
    return null;
  }
  const created = await commands.createAdvertiserProfile(formData);
  if (!created.success) {
    if (created.outcome === "personal_exists") on.onPersonalTaken();
    if (created.outcome === "already_created") on.onAlreadyCreated(created.profileId);
    on.onError(created.outcome);
    return null;
  }
  return { profileId: created.profileId, revision: created.revision };
}
