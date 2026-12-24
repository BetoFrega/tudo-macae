import { expect, test } from "vitest";
import { getMigrations } from "better-auth/db/migration";
import { authentication } from "../lib/authentication";
import type { HumanChallengeEnv } from "../lib/humanChallenge";
import { authenticationDatabase, start } from "./authenticationRuntimeHarness";

const origin = "http://authentication.test";
const credentials = { email: "viagens@example.com", password: "senha-segura" };
const env = {
  WORKERS_ENVIRONMENT: "production", PUBLIC_APP_ORIGIN: origin, EMAIL_FROM: "conta@tudomacae.com.br",
  BETTER_AUTH_SECRET: "disposable-test-secret-longer-than-thirty-two-characters", TURNSTILE_ENFORCEMENT: "off",
} as unknown as HumanChallengeEnv;

/** Lists the round trips made through the database; a batch is one. */
function recorded(database: D1Database) {
  const roundTrips: string[] = [];
  const originals = new WeakMap<object, D1PreparedStatement>();
  const statement = (original: D1PreparedStatement, sql: string): D1PreparedStatement => {
    const proxy = new Proxy(original, {
      get: (target, property) => (...values: unknown[]) => {
        if (property === "bind") return statement(target.bind(...values), sql);
        roundTrips.push(sql);
        return Reflect.apply(Reflect.get(target, property, target), target, values);
      },
    });
    originals.set(proxy, original);
    return proxy;
  };
  return {
    roundTrips,
    database: {
      prepare: sql => statement(database.prepare(sql), sql),
      batch: (statements) => {
        roundTrips.push("batch");
        return database.batch(statements.map(each => originals.get(each)!));
      },
      exec: () => { throw new Error("Unexpected D1 exec"); },
    } as Pick<D1Database, "prepare" | "batch" | "exec"> as D1Database,
  };
}

const post = (path: string) => new Request(`${origin}${path}`, {
  method: "POST", headers: { "content-type": "application/json", origin, "cf-connecting-ip": "203.0.113.7" }, body: JSON.stringify(credentials),
});

// Every authenticated request repeats these reads, each tens of milliseconds from the visitor's data center.
test("a new instance reads a session with its account in one D1 round trip and signs in with seven", async () => {
  await start();
  const accounts = await authenticationDatabase();
  const instance = () => {
    const { database, roundTrips } = recorded(accounts);
    return { auth: authentication(env, { authenticationDatabase: database }, credentials.email), roundTrips };
  };
  expect((await instance().auth.handler(post("/api/auth/sign-up/email"))).status).toBe(200);

  const signIn = instance();
  const response = await signIn.auth.handler(post("/api/auth/sign-in/email"));
  expect(response.status).toBe(200);
  expect(signIn.roundTrips).toHaveLength(7);

  const cookie = response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
  const read = instance();
  const session = await read.auth.api.getSession({ headers: new Headers({ cookie }) });
  expect(session?.user).toMatchObject({ email: credentials.email, emailVerified: false, disabled: false });
  expect(read.roundTrips).toHaveLength(1);
});

test("the migrations hold every table and column the authentication configuration needs", async () => {
  await start();
  const { options } = authentication(env, { authenticationDatabase: await authenticationDatabase() });

  const pending = await getMigrations(options);

  expect(pending.toBeCreated).toEqual([]);
  expect(pending.toBeAdded).toEqual([]);
  // A required column better-auth does not fill, which would fail every write to its table, appears only here.
  expect(pending.schemaProblems).toEqual([]);
});
