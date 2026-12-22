import type * as entry from "../reader";

export async function run(module: typeof entry) {
  const reader = module.createMediaReader({ store: { read: async () => null, revisions: async () => [] } });
  await reader.get("media");
  await reader.byIds(["media"]);
  await reader.listRevisions("media");
}
