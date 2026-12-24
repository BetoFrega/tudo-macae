import { useState } from "react";
import type { AdminProfileInitialData } from "./adminAdvertiserProfileSubmission";

const contentOf = ({ revision: _revision, ...content }: AdminProfileInitialData) => JSON.stringify(content);

/**
 * The revision that the form's fields came from. The page refreshes while the form keeps its fields, so a refresh that
 * brings other content must leave the older revision, for the save to be refused. Two refreshes must not block it:
 * hiding the profile moves the revision without touching this content, and the form's own save comes back as other
 * content under the revision given to `adoptSaved`.
 */
export function useOpenedRevision(latest: AdminProfileInitialData) {
  const [opened, setOpened] = useState(latest);
  const [saved, adoptSaved] = useState<number>();
  if (saved !== undefined && latest.revision === saved && opened !== latest) {
    setOpened(latest);
    adoptSaved(undefined);
  }
  const contentChanged = contentOf(latest) !== contentOf(opened);
  // Until the refresh arrives, only `saved` knows of the form's own save.
  const current = Math.max(latest.revision ?? 0, saved ?? 0) || undefined;
  return { revision: contentChanged ? opened.revision : current, contentChanged, adoptSaved };
}
