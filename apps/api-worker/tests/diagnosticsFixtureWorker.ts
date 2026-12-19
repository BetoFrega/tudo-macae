import { createApiWorker } from "../index";
import { createClassifiedsPersistence } from "../classifieds";
import type { AuthenticationDiagnosticEvent } from "@tudomacae/authentication/diagnostics";
import { createD1RequestUsage } from "../lib/d1RequestUsage";

const d1UsageEvents: unknown[] = [];
const info = console.info.bind(console);
console.info = (...values: unknown[]) => {
  const record = typeof values[0] === "string" && values[0].startsWith("{") ? JSON.parse(values[0]) as { event?: string } : undefined;
  if (record?.event === "api.request.d1_usage") d1UsageEvents.push(record);
  info(...values);
};

const events: AuthenticationDiagnosticEvent[] = [];
const fixture = {
  async fetch(request: Request, env: Env, execution: ExecutionContext) {
    if (new URL(request.url).pathname === "/__diagnostics") return Response.json(events.splice(0));
    if (new URL(request.url).pathname === "/__d1-usage") return Response.json(d1UsageEvents.splice(0));
    const fault = request.headers.get("x-fixture-fault");
    const diagnosticsEnabled = request.headers.get("x-fixture-diagnostics") !== "off";
    let keepAliveJobs = 0;
    const context = new Proxy(execution, {
      get(target, property) {
        if (property === "waitUntil") return (promise: Promise<unknown>) => {
          keepAliveJobs++;
          target.waitUntil(promise);
        };
        const value = Reflect.get(target, property);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const faulty = (statement: D1PreparedStatement): D1PreparedStatement => new Proxy(statement, {
      get(target, operation) {
        const value = Reflect.get(target, operation);
        if (typeof value !== "function") return value;
        if (operation === "bind") return (...values: unknown[]) => faulty(target.bind(...values));
        if (fault === "database") return async () => {
          throw new Error("private-database-sentinel");
        };
        return async (...args: unknown[]) => {
          await new Promise(resolve => setTimeout(resolve, 5500));
          return await value.apply(target, args);
        };
      },
    });
    const database = new Proxy(env.AUTHENTICATION_DB, {
      get(target, key) {
        if (key === "prepare" && (fault === "database" || fault === "database_timeout"))
          return (sql: string) => faulty(target.prepare(sql));
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const d1Usage = createD1RequestUsage();
    const response = await createApiWorker({
      d1Usage,
      reportOperation: d1Usage.nameOperation,
      classifiedsQualification: async () => true,
      classifiedsPersistence: () => createClassifiedsPersistence({ database: env.CLASSIFIEDS_DB, observe: d1Usage.observe }),
      // Stands in for a call through the `WebRenderer` service binding.
      ...(request.headers.get("x-fixture-bound-renderer") === "1" ? { boundRenderer: true } : {}),
      ...(diagnosticsEnabled ? { writeDiagnostic: (event: AuthenticationDiagnosticEvent) => events.push(event) } : {}),
      sampleDiagnosticSuccess: () => true,
    }).fetch(request, { ...env, AUTHENTICATION_DB: database, AUTHENTICATION_DIAGNOSTICS_ENABLED: diagnosticsEnabled ? "true" : "false" }, context);
    response.headers.set("x-fixture-keep-alive-jobs", String(keepAliveJobs));
    return response;
  },
};

export default fixture;
