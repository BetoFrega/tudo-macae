import Link from "next/link";
import { Badge } from "@tudomacae/react-primitives/badge";
import { Button } from "@tudomacae/react-primitives/button";
import { ModerationBadge } from "@/features/moderation/ModerationBadge";
import type { AdStatus } from "@tudomacae/ads/types";

export function UserAdStatusBadge({ status, hidden }: { status: AdStatus; hidden: boolean }) {
  const active = status === "active";
  return (
    <>
      {hidden && <ModerationBadge />}
      <Badge
        variant={active ? "default" : "outline"}
        className={
          active
            ? `
              bg-primary
              hover:bg-primary/90
            `
            : "text-muted-foreground"
        }
      >
        {active ? "Ativo" : "Pausado"}
      </Badge>
    </>
  );
}

export function UserAdStatusConfirmation({ message, href, hidden }: { message: string; href: string; hidden: boolean }) {
  return (
    <div
      role="status"
      className="
        mt-4 space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-4
        text-sm
      "
    >
      <p className="font-medium text-primary">{message}</p>
      {message === "Anúncio ativo." && !hidden && (
        <Button asChild size="sm" variant="outline" wrap>
          <Link href={href}>Ver anúncio</Link>
        </Button>
      )}
    </div>
  );
}
