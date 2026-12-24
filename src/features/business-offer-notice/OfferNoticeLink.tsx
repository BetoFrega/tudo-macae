import Link from "next/link";
import { Mail } from "lucide-react";
import { Button } from "@tudomacae/react-primitives/button";

/** Opens the new-ad notice of one published, active Ad; the page shows the price and who will receive it before anything is spent. */
export function OfferNoticeLink({ adId }: { adId: string }) {
  return (
    <Button asChild wrap variant="outline" className="mt-4 min-h-11 w-full">
      <Link href={`/minha-conta/anuncios/${adId}/avisar`}>
        <Mail aria-hidden="true" className="size-4" />
        Avisar quem favoritou
      </Link>
    </Button>
  );
}
