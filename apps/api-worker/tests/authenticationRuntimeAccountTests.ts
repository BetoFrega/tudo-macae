import { expect, test, vi } from "vitest";
import z from "zod";
import { createApiWorker } from "../index";
import { router } from "../lib/trpcRouter";
import { start, serviceToken, authenticationDatabase, emails } from "./authenticationRuntimeHarness";

test("creates an account with the existing six-character password and reads the same session", async () => {
  const worker = await start();
  const created = await worker.dispatchFetch(
    "http://authentication.test/api/auth/sign-up/email",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "origin": "http://authentication.test",
      },
      body: JSON.stringify({ email: "new@example.com", password: "abc123" }),
    },
  );
  expect(created.status).toBe(200);
  const value = z
    .object({ user: z.object({ id: z.string() }) })
    .parse(await created.json());
  const cookie = created.headers
    .getSetCookie()
    .find(value => value.startsWith("session="))
    ?.split(";")[0];
  expect(cookie).toBeDefined();
  const session = await worker.dispatchFetch(
    "http://authentication.test/api/trpc/session",
    { headers: { cookie: cookie! } },
  );
  expect(session.headers.get("cache-control")).toBe("private, no-store");
  expect(await session.json()).toMatchObject({
    result: {
      data: {
        status: "valid",
        user: {
          uid: value.user.id,
          emailVerified: false,
          isAdmin: false,
          isEditor: false,
        },
      },
    },
  });
});

test("the service token does not stand in for a user session", async () => {
  const worker = await start();
  const session = await worker.dispatchFetch(
    "http://authentication.test/api/trpc/session",
    { headers: { authorization: `Bearer ${await serviceToken()}` } },
  );
  expect(await session.json()).toMatchObject({
    result: { data: { status: "missing" } },
  });
});

test("disabled accounts cannot log in or retain an existing session", async () => {
  const worker = await start();
  const response = await worker.dispatchFetch(
    "http://authentication.test/api/auth/sign-up/email",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "origin": "http://authentication.test",
      },
      body: JSON.stringify({
        email: "disabled@example.com",
        password: "abc123",
      }),
    },
  );
  const user = z
    .object({ user: z.object({ id: z.string() }) })
    .parse(await response.json());
  const cookie = response.headers
    .getSetCookie()
    .find(value => value.startsWith("session="))
    ?.split(";")[0];
  await (
    await authenticationDatabase()
  )
    .prepare("UPDATE user SET disabled = 1 WHERE id = ?")
    .bind(user.user.id)
    .run();
  const login = await worker.dispatchFetch(
    "http://authentication.test/api/auth/sign-in/email",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "origin": "http://authentication.test",
      },
      body: JSON.stringify({
        email: "disabled@example.com",
        password: "abc123",
      }),
    },
  );
  expect(login.status).toBe(403);
  const session = await worker.dispatchFetch(
    "http://authentication.test/api/trpc/session",
    { headers: { cookie: cookie! } },
  );
  expect(await session.json()).toMatchObject({
    result: { data: { status: "invalid" } },
  });
});

async function signup(worker: Awaited<ReturnType<typeof start>>, email: string) {
  const response = await worker.dispatchFetch(
    "http://authentication.test/api/auth/sign-up/email",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "origin": "http://authentication.test",
      },
      body: JSON.stringify({ email, password: "abc123" }),
    },
  );
  return {
    uid: z
      .object({ user: z.object({ id: z.string() }) })
      .parse(await response.json()).user.id,
    cookie: response.headers
      .getSetCookie()
      .find(value => value.startsWith("session="))!
      .split(";")[0],
  };
}

test("a role change answers before its notice reaches the administrators", async () => {
  const worker = await start();
  const admin = await signup(worker, "admin@example.com");
  const target = await signup(worker, "target@example.com");
  const database = await authenticationDatabase();
  await database.prepare("UPDATE user SET claims=? WHERE id=?").bind(JSON.stringify({ admin: true }), admin.uid).run();
  const delivery = Promise.withResolvers<void>();
  const background: Promise<unknown>[] = [];
  const sendMail = vi.fn(() => delivery.promise);
  const context = { request: new Request("http://authentication.test"), authenticationDatabase: database, sendMail, waitUntil: (work: Promise<unknown>) => void background.push(work),
    auth: { api: { getSession: async () => ({ user: { id: admin.uid } }) } }, env: { EMAIL_FROM: "aviso@example.com", PUBLIC_APP_ORIGIN: "http://authentication.test", FLAGS: { getBooleanDetails: async () => ({ value: true }) } } };
  // The delivery is still held, so an answer that waited for it would never come.
  await expect(router.createCaller(context as unknown as Parameters<typeof router.createCaller>[0]).updateRoles({ uid: target.uid, patch: { admin: true } })).resolves.toEqual({ success: true });
  delivery.resolve();
  await Promise.all(background);
  expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: "admin@example.com" }), { afterResponse: true });
});

test("a notice sent after the response does not lose the time that the request took", async () => {
  const worker = await start();
  const admin = await signup(worker, "admin@example.com");
  const target = await signup(worker, "target@example.com");
  const database = await authenticationDatabase();
  await database.prepare("UPDATE user SET claims=? WHERE id=?").bind(JSON.stringify({ admin: true }), admin.uid).run();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const background: Promise<unknown>[] = [];
  // Only the clock is simulated: after 4 seconds, mail that the response waits for would have 1 ms.
  const sendMail = vi.fn(() => new Promise<void>(resolve => setTimeout(resolve, 20)));
  const api = createApiWorker({ sendMail });
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const slowFlag = async () => {
      vi.setSystemTime(Date.now() + 4000);
      return { value: true };
    };
    const env = { AUTHENTICATION_DB: database, BETTER_AUTH_SECRET: "disposable-test-secret-longer-than-thirty-two-characters", EMAIL_FROM: "aviso@example.com",
      PUBLIC_APP_ORIGIN: "http://authentication.test", WORKERS_ENVIRONMENT: "production", FLAGS: { getBooleanDetails: slowFlag } } as unknown as Env;
    const request = new Request("http://authentication.test/api/trpc/updateRoles", { method: "POST", body: JSON.stringify({ uid: target.uid, patch: { admin: true } }),
      headers: { "content-type": "application/json", "origin": "http://authentication.test", "cookie": admin.cookie } });
    const response = await api.fetch(request, env, { waitUntil: (work: Promise<unknown>) => void background.push(work) } as unknown as ExecutionContext);
    expect(response.status, await response.clone().text()).toBe(200);
    await Promise.all(background);
    expect(sendMail).toHaveBeenCalled();
    expect(warn.mock.calls.filter(([line]) => String(line).includes("administrator_change_notice_failed"))).toEqual([]);
  }
  finally {
    vi.useRealTimers();
    warn.mockRestore();
  }
});

test("role administration keeps unrelated claims and revokes sessions on removal", async () => {
  const worker = await start();
  const admin = await signup(worker, "admin@example.com");
  const target = await signup(worker, "target@example.com");
  const database = await authenticationDatabase();
  await database
    .prepare("UPDATE user SET claims=? WHERE id=?")
    .bind(JSON.stringify({ admin: true }), admin.uid)
    .run();
  await database
    .prepare("UPDATE user SET claims=? WHERE id=?")
    .bind(JSON.stringify({ editor: true, retained: "yes" }), target.uid)
    .run();
  const mutate = (cookie: string, patch: unknown) =>
    worker.dispatchFetch("http://authentication.test/api/trpc/updateRoles", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "origin": "http://authentication.test",
        cookie,
      },
      body: JSON.stringify({ uid: target.uid, patch }),
    });
  expect((await mutate(target.cookie, { admin: true })).status).toBe(403);
  const granted = await Promise.all([
    mutate(admin.cookie, { admin: true }),
    mutate(admin.cookie, { editor: true }),
  ]);
  expect(granted.every(response => response.ok)).toBe(true);
  expect(
    JSON.parse(
      (await database
        .prepare("SELECT claims FROM user WHERE id=?")
        .bind(target.uid)
        .first<{ claims: string }>())!.claims,
    ),
  ).toEqual({ admin: true, editor: true, retained: "yes" });
  expect((await mutate(admin.cookie, { editor: false })).status).toBe(200);
  const session = await worker.dispatchFetch(
    "http://authentication.test/api/trpc/session",
    { headers: { cookie: target.cookie } },
  );
  expect(await session.json()).toMatchObject({
    result: { data: { status: "invalid" } },
  });
  // Every change is recorded with its author; administrators hear only about the administrator role.
  const changes = await database.prepare("SELECT actorId, targetId, admin, editor FROM role_change ORDER BY createdAt, rowid").all();
  expect(changes.results).toHaveLength(2);
  expect(changes.results).toEqual(expect.arrayContaining([
    { actorId: admin.uid, targetId: target.uid, admin: 1, editor: null },
    { actorId: admin.uid, targetId: target.uid, admin: null, editor: 0 },
  ]));
  await vi.waitFor(() => expect(emails.filter(mail => mail.text.includes("target@example.com") && mail.text.includes("administra")).map(mail => mail.to).sort()).toEqual(["admin@example.com", "target@example.com"]));
  expect(
    (
      await worker.dispatchFetch(
        "http://authentication.test/api/trpc/listUsers",
        { headers: { cookie: admin.cookie } },
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await worker.dispatchFetch(
        "http://authentication.test/api/trpc/listUsers",
        { headers: { authorization: `Bearer ${await serviceToken()}` } },
      )
    ).status,
  ).toBe(403);
});

test("a body without a declared length is refused once it passes the limit", async () => {
  const worker = await start();
  const signIn = (size: number) => worker.dispatchFetch("http://authentication.test/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json", "origin": "http://authentication.test" },
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("{}".padEnd(size - 1)));
        controller.enqueue(new TextEncoder().encode(" "));
        controller.close();
      },
    }),
    duplex: "half",
  });
  expect((await signIn(65_536)).status).toBe(400);
  expect((await signIn(65_537)).status).toBe(413);
});
