type PublicArticleIndexFailureCategory = "configuration" | "request";

export class PublicArticleIndexFailure extends Error {
  constructor(public readonly category: PublicArticleIndexFailureCategory) {
    super(category);
  }
}

/** Never logs the error's own text: a storage failure can quote private input. */
export function logPublicArticleIndexFailure(correlationId: string, error: unknown) {
  console.error(JSON.stringify({
    event: "public_article_index_failure", service: "nextjs", environment: process.env.NODE_ENV ?? "unknown",
    release: process.env.SOURCE_SHA ?? process.env.K_REVISION ?? "unknown",
    outcome: "failure", operation: "projection",
    failure: error instanceof PublicArticleIndexFailure ? error.category : "unknown",
    statusClass: "none", correlationId,
  }));
}
