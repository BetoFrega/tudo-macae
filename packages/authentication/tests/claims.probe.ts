import type * as entry from "../claims";
export async function run(module: typeof entry) {
  let claims: Record<string, unknown> = { editor: true };
  const roles = module.createRoleAdministration({
    updateClaims: async (_uid, apply) => {
      claims = apply(claims);
    },
  });
  await roles.update("user", { admin: true });
  await roles.update("user", { admin: false });
  await roles.updateFor({ uid: "admin", isAdmin: true }, "user", {
    editor: true,
  });
}
