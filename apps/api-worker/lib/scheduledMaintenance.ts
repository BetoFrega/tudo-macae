import { removeReportedPhotos, runClassifiedsMaintenance } from "./classifiedsMaintenance";
import { runMediaMaintenance } from "./mediaMaintenance";
import { runBlogIndexReconciliation } from "./editorialIndexReconciliation";
import { expireSyntheticJourney } from "./syntheticJourney";
import type { WorkerDependencies } from "./workerDependencies";

/** The trigger of `wrangler.jsonc` that only removes the reported photos that are due. */
export const removalCron = "*/5 * * * *";

const hourly = (dependencies: WorkerDependencies, env: Env, scheduledTime: number) => [Promise.resolve(dependencies.expireAuthentication?.(env, scheduledTime)), runClassifiedsMaintenance(dependencies, env, scheduledTime), runMediaMaintenance(dependencies, env, scheduledTime), runBlogIndexReconciliation(dependencies, env), expireSyntheticJourney(dependencies, env, scheduledTime)];

/** A failure in one task never skips the others, and the first one fails the run. */
export async function runScheduledMaintenance(dependencies: WorkerDependencies, env: Env, { cron, scheduledTime }: Pick<ScheduledController, "cron" | "scheduledTime">) {
  const tasks = cron === removalCron ? [removeReportedPhotos(dependencies, env, crypto.randomUUID())] : hourly(dependencies, env, scheduledTime);
  const failure = (await Promise.allSettled(tasks)).find(result => result.status === "rejected");
  if (failure) throw failure.reason;
}
