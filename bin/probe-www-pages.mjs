import { probeWebPages } from "./web-worker-page-gate.mjs";

// Exit 1 means www did not render a complete page from the web Worker for about a minute of retries.
try {
  await probeWebPages(undefined);
  console.log("www rendered /, /termos-e-condicoes and /noticias.");
}
catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
