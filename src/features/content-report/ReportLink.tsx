import Link from "next/link";
import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import { contentReportsVisible } from "@/integrations/advertiser-identity/contentReportVisibility";
import { reportPath } from "./reportPath";

/** A quiet footer line on every public Negócio and Anúncio. */
export async function ReportLink({ kind, id }: { kind: ModerationTargetKind; id: string }) {
  if (!await contentReportsVisible()) return null;
  return (
    <p className="
      mt-10 border-t border-border pt-4 text-sm text-muted-foreground
    "
    >
      {kind === "ad" ? "Viu algo errado neste anúncio?" : "Viu algo errado nesta página?"}
      {" "}
      <Link
        href={reportPath(kind, id)}
        // A prefetch renders the whole form on the server for every page view.
        prefetch={false}
        rel="nofollow"
        className="
          ph-no-capture inline-flex min-h-11 items-center font-medium
          text-foreground underline underline-offset-4
        "
      >
        Denunciar
      </Link>
    </p>
  );
}
