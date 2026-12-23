"use server";

import { forbidden, unauthorized } from "next/navigation";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { listUsersUseCase, type UserRecord } from "../use-cases/listUsersUseCase";

export async function listUsers(): Promise<UserRecord[]> {
  const currentUser = await getCurrentUser();
  if (!currentUser) return unauthorized();
  if (!currentUser?.isAdmin) return forbidden();

  return await listUsersUseCase();
}
