import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export function Loading({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("m-10 flex items-center justify-center", className)}
      {...props}
    >
      <div>
        <Loader2 className="mr-2 inline animate-spin" />
        Carregando...
      </div>
    </div>
  );
}

/**
 * Stands in for a whole page. The height keeps the footer below the screen while the page loads; content shorter than
 * the screen still brings it up on arrival. The notice stays at the top: centered, it falls below the screen under a
 * header enlarged to 200% text. At the top it is visible while the header and the page-wide banners leave room for it.
 */
export function PageLoading() {
  return <Loading className="min-h-screen items-start" />;
}
