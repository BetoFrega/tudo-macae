import type { UserRecord } from "../use-cases/listUsersUseCase";
import { listUsers } from "./listUsers";

/** Every account, for lists that search accounts or name the owner of a page; `listUsers` authorizes each page. */
export async function listAllUsers(): Promise<UserRecord[]> {
  const users: UserRecord[] = [];
  let pageToken: string | undefined;
  do {
    const page = await listUsers(pageToken);
    users.push(...page.users);
    pageToken = page.nextPageToken;
  } while (pageToken);
  return users;
}

/** The e-mail of each account by its `uid`; an account without e-mail reads as its name. */
export async function readOwnerEmails(): Promise<Map<string, string>> {
  return new Map((await listAllUsers()).map(user => [user.uid, user.email ?? user.displayName ?? "Conta sem e-mail"]));
}
