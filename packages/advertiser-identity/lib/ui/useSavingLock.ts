import { useEffect, useRef, useState } from "react";

/**
 * Locks the form while it saves and, once saved, until the next page replaces it. The router may keep this page in
 * memory and show it again, so leaving also unlocks it. A photo still pending locks only the fields. Disabling a field
 * drops its focus, so a save that leaves the form open gives it back.
 */
export function useSavingLock(photoPending: boolean) {
  const [submitting, setSubmitting] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const focused = useRef<Element | null>(null);
  const loading = submitting || leaving;
  useEffect(() => () => setLeaving(false), []);
  useEffect(() => {
    if (loading) return;
    if (document.activeElement === document.body && focused.current instanceof HTMLElement) focused.current.focus();
    focused.current = null;
  }, [loading]);
  const setLoading = (value: boolean) => {
    if (value) focused.current = document.activeElement;
    setSubmitting(value);
  };
  const startLeaving = () => {
    focused.current = null;
    setLeaving(true);
  };
  return { loading, fieldsLocked: photoPending || loading, setLoading, startLeaving };
}
