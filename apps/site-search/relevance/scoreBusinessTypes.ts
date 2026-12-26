/**
 * Asks the decision model for the type of every need in `businessTypes.json`, with the
 * Worker's own question and cut, and compares each choice with the types a person accepts.
 * `accepted: []` means that no type solves the need. Choosing an unaccepted type fails the run;
 * choosing none when a type was accepted is reported, because the mural then shows its popular types.
 *
 * Usage: CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=… \
 *   node --experimental-strip-types apps/site-search/relevance/scoreBusinessTypes.ts
 * The token needs Workers AI read. Update `types` with the types present in the mural first.
 */
import { readFileSync } from "node:fs";
import { chooseBusinessType } from "../businessTypes.ts";

interface Reference {
  types: string[];
  needs: Array<{ need: string; accepted: string[] }>;
}

const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
if (!account || !token) throw new Error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN");

const run = async (model: string, input: unknown) => {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`, {
    method: "POST",
    headers: { "authorization": `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error(`Workers AI answered ${response.status}`);
  return (await response.json() as { result: unknown }).result;
};

const { types, needs } = JSON.parse(readFileSync(new URL("./businessTypes.json", import.meta.url), "utf8")) as Reference;
const options = types.map(name => ({ id: name, name }));
const report = { "solved": [] as string[], "rightly none": [] as string[], "missed": [] as string[], "unrelated": [] as string[] };
const latencies: number[] = [];
for (const { need, accepted } of needs) {
  const startedAt = performance.now();
  const type = await chooseBusinessType({ run } as unknown as Parameters<typeof chooseBusinessType>[0], need, options);
  latencies.push(performance.now() - startedAt);
  if (type === undefined) report[accepted.length > 0 ? "missed" : "rightly none"].push(need);
  else report[accepted.includes(type) ? "solved" : "unrelated"].push(`${need} → ${type}`);
}
latencies.sort((left, right) => left - right);
for (const [outcome, list] of Object.entries(report)) console.log(`${outcome} (${list.length}): ${list.join("; ")}`);
console.log(`p50 ${Math.round(latencies[Math.floor(latencies.length / 2)] ?? 0)} ms, max ${Math.round(latencies.at(-1) ?? 0)} ms`);
if (report.unrelated.length > 0) process.exitCode = 1;
