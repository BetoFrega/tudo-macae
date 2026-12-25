"use client";

import { useEffect, useRef, useState } from "react";

/** The browser frees the lock when the tab closes or reloads, so an interrupted delivery never blocks the next one. */
const lockOf = (draftId: string) => `tudo-macae:page-photo:${draftId}`;
/** Without locks, a tab cannot tell what the others are doing, and each one acts on its own. */
const supportsLocks = () => "locks" in navigator;

/** Runs `deliver` once no other tab is delivering this draft's photo, and tells the tabs that show it as left to send. */
export function whenPhotoDeliveryIsFree(draftId: string, deliver: () => Promise<void>): Promise<void> {
  if (!supportsLocks()) return deliver();
  return navigator.locks.request(lockOf(draftId), async () => {
    const started = new BroadcastChannel(lockOf(draftId));
    started.postMessage(null);
    started.close();
    await deliver();
  });
}

/** Runs `action` only if no tab is delivering this draft's photo now; tells whether it ran. */
async function ifPhotoDeliveryIsFree(draftId: string, action: () => Promise<void> | void): Promise<boolean> {
  if (supportsLocks()) return navigator.locks.request(lockOf(draftId), { ifAvailable: true }, async (lock) => {
    if (lock) await action();
    return lock !== null;
  });
  await action();
  return true;
}

/** Follows the delivery of this draft's photo in the other tabs. While one runs, `act` does nothing: its result decides what is left to do. */
export function usePhotoDelivery(draftId: string) {
  const [state, setState] = useState<"checking" | "elsewhere" | "idle">(() => supportsLocks() ? "checking" : "idle");
  const [changes, setChanges] = useState(0);
  // A channel does not hear itself, so the tab that acts keeps its own buttons while the others look at the lock again.
  const started = useRef<BroadcastChannel>(undefined);
  useEffect(() => {
    if (!supportsLocks()) return;
    const stop = new AbortController();
    const show = (next: "elsewhere" | "idle") => stop.signal.aborted || setState(next);
    async function follow() {
      if (!await ifPhotoDeliveryIsFree(draftId, () => undefined)) {
        show("elsewhere");
        await navigator.locks.request(lockOf(draftId), { signal: stop.signal }, () => undefined);
      }
      show("idle");
    }
    // Leaving the page aborts the wait.
    follow().catch(() => show("idle"));
    return () => stop.abort();
  }, [draftId, changes]);
  useEffect(() => {
    if (!supportsLocks()) return;
    const channel = new BroadcastChannel(lockOf(draftId));
    channel.onmessage = () => setChanges(count => count + 1);
    started.current = channel;
    return () => channel.close();
  }, [draftId]);
  async function act(action: () => Promise<void> | void) {
    const ran = await ifPhotoDeliveryIsFree(draftId, () => {
      started.current?.postMessage(null);
      return action();
    });
    if (!ran) setChanges(count => count + 1);
  }
  return { state, act };
}

export const photoSentElsewhere = "A sua foto está sendo enviada em outra aba.";
