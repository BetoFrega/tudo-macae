/**
 * The browser analytics client. The slim build carries no extension: `instrumentation-client.ts` lists
 * the ones the site uses. Importing "@/integrations/analytics/posthog" elsewhere ships a second client that is never initialized.
 */
export { default } from "posthog-js/dist/module.slim";
export type { BeforeSendFn, CaptureResult, Properties } from "posthog-js/dist/module.slim";
