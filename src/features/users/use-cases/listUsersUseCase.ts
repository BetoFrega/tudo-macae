import { workerProcedure } from "@/integrations/authentication/authority";

export interface UserRecord {
  uid: string;
  email: string | undefined;
  displayName: string | undefined;
  createdAt: string | undefined;
  lastSignIn: string | undefined;
  isAdmin: boolean;
  isEditor: boolean;
}

/** Every account: a search over a partial list would report existing people as missing. */
export async function listUsersUseCase(): Promise<UserRecord[]> {
  const users: UserRecord[] = [];
  let pageToken: string | undefined;
  do {
    const page: { users: UserRecord[]; nextPageToken?: string } = await workerProcedure("listUsers", { pageToken });
    users.push(...page.users);
    pageToken = page.nextPageToken;
  } while (pageToken);
  return users;
}
