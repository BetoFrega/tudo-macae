import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { businessClaims } from "@/packages/classifieds-api/businessClaims";

// Claim photos may show people and documents: no cache keeps them, and the browser never reinterprets their type.
const noStore = { "Cache-Control": "private, no-store" };

/** Only administrators open a claim's photos; the Worker rechecks the role and that the photo belongs to the claim. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ businessId: string; claimId: string; photoId: string }> },
) {
  const user = await getCurrentUser();
  if (!user?.isAdmin) return new Response(null, { status: user ? 403 : 401, headers: noStore });
  const photo = await businessClaims.readPhoto(await params);
  if (!photo) return new Response(null, { status: 404, headers: noStore });
  return new Response(Buffer.from(photo.base64, "base64"), {
    headers: { ...noStore, "Content-Type": photo.mimeType, "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" },
  });
}
