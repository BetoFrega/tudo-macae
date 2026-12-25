import { readWaitingCount } from "./supportInbox";

/** The menu keeps working without its count, so a failed read shows nothing; the list reports it. */
export async function WaitingConversationCount() {
  const count = await readWaitingCount().catch(() => 0);
  if (count === 0) return null;
  return (
    <span className="
      ml-2 inline-flex min-w-6 justify-center rounded-full bg-primary px-2
      text-sm font-medium text-primary-foreground
    "
    >
      {count}
      <span className="sr-only">{count === 1 ? " conversa esperando resposta" : " conversas esperando resposta"}</span>
    </span>
  );
}
