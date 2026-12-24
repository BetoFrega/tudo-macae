import { useEffect, useState } from "react";

/**
 * Locks the form while it saves and, once saved, until the next page replaces it. The router may keep this page in
 * memory and show it again, so leaving also unlocks it. A photo still pending locks only the fields.
 */
export function useSavingLock(photoPending: boolean) {
  const [submitting, setLoading] = useState(false);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => () => setLeaving(false), []);
  return { loading: submitting || leaving, fieldsLocked: photoPending || leaving, setLoading, startLeaving: () => setLeaving(true) };
}
