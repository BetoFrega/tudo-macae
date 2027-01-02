/** Shared by application and harness collections. */
export const standaloneHarnessTests = [
  "**/page-object-readiness.spec.ts",
  "**/fixture-readiness.spec.ts",
  "**/click-readiness.spec.ts",
  "**/diagnostics/http-failures.spec.ts",
];

export const applicationHarnessTests = ["**/fixture-cleanup.spec.ts", "**/session-fixture-readiness.spec.ts"];
export const harnessTests = [...standaloneHarnessTests, ...applicationHarnessTests];

/**
 * Journeys that skip themselves on the Next renderer. The full collection leaves them out there,
 * because Rulark does not count a Rule as Tested when one of its tests was skipped.
 */
export const vinextOnlyTests = ["**/admin/moderation.spec.ts", "**/business/claim.spec.ts", "**/business/home-mural.spec.ts", "**/business/page-preview.spec.ts", "**/business/referral.spec.ts"];
