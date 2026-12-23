import type { UserRecord } from "@/features/users/use-cases/listUsersUseCase";

/** Who owns a record: absent for a record without an owner, without an address when the account no longer exists. */
export interface OwnerAccount {
  email?: string;
  name?: string;
}

export function ownerAccounts(users: UserRecord[]) {
  const byId = new Map(users.map(user => [user.uid, user]));
  return (userId: string | undefined): OwnerAccount | undefined => {
    if (!userId) return undefined;
    const user = byId.get(userId);
    return { ...(user?.email ? { email: user.email } : {}), ...(user?.displayName ? { name: user.displayName } : {}) };
  };
}
