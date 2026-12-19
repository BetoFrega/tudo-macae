import { createArticleIndexTestRuntime, TEST_ARTICLE_INDEX_ORIGIN } from "../../../bin/articleIndexTestRuntime.ts";

if (process.env.NEXT_PUBLIC_APP_ENV !== "test"
  || !/^http:\/\/127\.0\.0\.1:\d+\/?$/.test(process.env.AUTHENTICATION_API_URL ?? "")
  || process.env.PUBLIC_ARTICLE_INDEX_URL !== TEST_ARTICLE_INDEX_ORIGIN) {
  throw new Error("Article index test transport requires the disposable E2E environment");
}

const originalFetch = globalThis.fetch;
let runtime;
function index() {
  return runtime ??= createArticleIndexTestRuntime();
}

globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin === TEST_ARTICLE_INDEX_ORIGIN) {
    const request = new Request(input, init);
    // Newsroom journeys retain their warning/retry contract under an external write outage.
    if (request.method !== "GET") return Response.json({ error: "index_unavailable" }, { status: 503 });
    return (await index()).request(request);
  }
  return originalFetch(input, init);
};

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    void runtime?.then(value => value.dispose());
  });
}
