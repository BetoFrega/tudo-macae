"use server";

import { refresh } from "next/cache";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import {
  roleChangeError,
  type ProductRoleClaimName,
} from "@tudomacae/authentication/claims";
import { updateCustomClaims } from "@/integrations/authentication/claims";
import { operationalContext } from "@/lib/operationalContext";

export async function setRoleClaim(
  targetUid: string,
  role: ProductRoleClaimName,
  granted: boolean,
): Promise<{ success: boolean; error?: string }> {
  const currentUser = await getCurrentUser();

  const error = roleChangeError(currentUser, targetUid, { [role]: granted });
  if (error) return { success: false, error };

  try {
    await updateCustomClaims(targetUid, { [role]: granted });
    refresh();
    return { success: true };
  }
  catch {
    console.error(
      JSON.stringify({
        event: "authentication.roles.failed",
        ...operationalContext(),
        outcome: "failed",
      }),
    );
    return { success: false, error: "Erro ao atualizar o papel do usuário" };
  }
}
