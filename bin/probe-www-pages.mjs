import { probeWebPages } from "./web-worker-page-gate.mjs";

// Exit 1: www did not render a complete page from the web Worker through about a minute of retries.
// Exit 2: Cloudflare challenged the probe, so it could not measure what visitors get.
try {
  await probeWebPages(undefined);
  console.log("www rendered /, /termos-e-condicoes and /noticias.");
}
catch (error) {
  console.error(error.message);
  process.exitCode = error.challenged ? 2 : 1;
}
