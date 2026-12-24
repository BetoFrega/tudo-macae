"use server";

import { requireAdministrator } from "@/features/authentication/requireAdministrator";
import { listUsersUseCase, type UserRecord } from "../use-cases/listUsersUseCase";

export async function listUsers(): Promise<UserRecord[]> {
  await requireAdministrator();

  return await listUsersUseCase();
}
