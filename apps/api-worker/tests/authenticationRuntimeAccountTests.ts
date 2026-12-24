import { expect, test, vi } from "vitest";
import z from "zod";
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

test("a role change answers before a slow notice to the administrators", async () => {
  const worker = await start();
  const admin = await signup(worker, "admin@example.com");
  const target = await signup(worker, "delivery-slow@example.com");
  const database = await authenticationDatabase();
  await database.prepare("UPDATE user SET claims=? WHERE id=?").bind(JSON.stringify({ admin: true }), admin.uid).run();
  const began = performance.now();
  const response = await worker.dispatchFetch("http://authentication.test/api/trpc/updateRoles", {
    method: "POST",
    headers: { "content-type": "application/json", "origin": "http://authentication.test", "cookie": admin.cookie },
    body: JSON.stringify({ uid: target.uid, patch: { admin: true } }),
  });
  // `sendMail` gives up on a delivery after 2 seconds, so waiting for this one takes at least that long.
  expect([response.status, performance.now() - began < 2000]).toEqual([200, true]);
  await vi.waitFor(() => expect(emails.some(mail => mail.to === "admin@example.com" && mail.text.includes("delivery-slow@example.com"))).toBe(true));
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
