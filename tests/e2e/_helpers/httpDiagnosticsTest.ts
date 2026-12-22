import { test as base, type Browser, type TestInfo } from "@playwright/test";
import { httpFailureAttachment, observeHttpFailures, type HttpFailure } from "./httpDiagnostics";

export type HttpDiagnosticsTestInfo = {
  project: { use: { baseURL?: string | undefined } };
  attach: TestInfo["attach"];
};

/**
 * Every context created through `browser` while `use` runs is observed. The 5xx
 * attachment is written and any 5xx is thrown after `use` returns.
 * Exposed separately from the fixture so response classification can be verified
 * without a nested Playwright run.
 */
export async function withHttpDiagnostics(
  { browser }: { browser: Browser },
  testInfo: HttpDiagnosticsTestInfo,
  use: () => Promise<void>,
) {
  const createContext = browser.newContext.bind(browser);
  const failures: HttpFailure[] = [];
  const pending: Promise<void>[] = [];
  browser.newContext = async (...args) => {
    const context = await createContext(...args);
    const baseURL = testInfo.project.use.baseURL;
    if (!baseURL) throw new Error("HTTP diagnostics require the application's baseURL");
    observeHttpFailures(context, failures, pending, new URL(baseURL).origin);
    return context;
  };
  try {
    await use();
  }
  finally {
    browser.newContext = createContext;
    await Promise.all(pending);
    if (failures.length) await testInfo.attach(httpFailureAttachment, {
      body: Buffer.from(JSON.stringify(failures.slice(0, 50))), contentType: "application/json",
    });
  }
  if (failures.length) throw new Error("HTTP 5xx observed; see sanitized http-failures.json");
}

export const httpDiagnosticsTest = base.extend<{ httpDiagnostics: void }>({
  httpDiagnostics: [async ({ browser }, use, testInfo) => {
    await withHttpDiagnostics({ browser }, testInfo, () => use());
  }, { auto: true }],
});
