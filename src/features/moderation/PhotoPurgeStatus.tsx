"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { ModerationHide } from "@tudomacae/ads/types";
import { Button } from "@tudomacae/react-primitives/button";

/** The Worker may run at most 30 seconds past its response, so a purge without a result by then was interrupted. Counted from when the panel first shows the purge, because the administrator's clock may differ from the server's. */
const purgeDeadlineMs = 45_000;
const refreshMs = 5_000;
const reach = "Quem tem o endereço direto de uma foto talvez ainda consiga abri-la.";

/** Follows a purge until it ends, fails or passes its deadline. */
function usePhotoPurge(purge: ModerationHide["photoPurge"]) {
  const router = useRouter();
  const [overdue, setOverdue] = useState<number>();
  const startedAt = purge?.startedAt;
  const unfinished = purge !== undefined && (purge.failed === true || overdue === startedAt);
  const clearing = purge !== undefined && !unfinished;
  useEffect(() => {
    if (!clearing || startedAt === undefined) return;
    const deadline = setTimeout(() => setOverdue(startedAt), purgeDeadlineMs);
    const refresh = setInterval(() => router.refresh(), refreshMs);
    return () => {
      clearTimeout(deadline);
      clearInterval(refresh);
    };
  }, [clearing, startedAt, router]);
  return { clearing, unfinished };
}

function purgeMessage(clearing: boolean, unfinished: boolean, settled: boolean) {
  if (clearing) return `Limpeza das cópias das fotos em andamento. ${reach}`;
  if (unfinished) return `A limpeza das cópias das fotos não terminou. ${reach}`;
  return settled ? "Nenhuma cópia das fotos continua no ar." : "";
}

/** An empty region stays in the accessibility tree; `display: none` would keep its first message from being announced. */
function containerClass(message: string, unfinished: boolean) {
  if (!message) return "sr-only";
  return unfinished ? "space-y-3 rounded-lg border border-destructive p-4" : undefined;
}

/** Stays mounted before any hide, so that screen readers announce each change of the purge. */
export function PhotoPurgeStatus({ moderation, pending, onRetry }: { moderation: ModerationHide | undefined; pending: string | undefined; onRetry: () => void }) {
  const { clearing, unfinished } = usePhotoPurge(moderation?.photoPurge);
  const [followed, setFollowed] = useState(false);
  if (clearing && !followed) setFollowed(true);
  const message = purgeMessage(clearing, unfinished, followed && moderation !== undefined);
  return (
    <div className={containerClass(message, unfinished)}>
      <p role="status" className="max-w-prose">{message}</p>
      {unfinished && (
        <Button type="button" variant="outline" className="min-h-11" disabled={pending !== undefined} onClick={onRetry}>
          {pending === "photos" ? "Iniciando…" : "Limpar as fotos de novo"}
        </Button>
      )}
    </div>
  );
}
