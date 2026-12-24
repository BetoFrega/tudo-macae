import { forbidden, unauthorized } from "next/navigation";
import { getCurrentUser } from "./actions/getCurrentUser";

/** The signed-in administrator. Anyone else is stopped here: `unauthorized` and `forbidden` throw, so the caller never continues. */
export async function requireAdministrator() {
  const user = await getCurrentUser();
  if (!user) unauthorized();
  if (!user.isAdmin) forbidden();
  return user;
}
