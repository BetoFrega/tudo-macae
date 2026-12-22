// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Suspense, use, useEffect } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { AuthProvider, useAfterSessionRead, useAuth } from "../ui";
import type { SessionUser } from "../session";
import { UI, integrationFixture } from "./uiFixture";

const ana: SessionUser = { uid: "ana", email: "ana@example.com", emailVerified: true, isAdmin: false, isEditor: false };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

let root: Root | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.replaceChildren();
});

/** Hydrates a server-rendered page whose content waits for its own chunk, as in a first visit. */
async function hydratePage(readSession: () => Promise<SessionUser | null>) {
  const chunk = deferred<void>();
  const action = vi.fn();
  let onServer = true;
  function Content() {
    if (!onServer) use(chunk.promise);
    const { user } = useAuth();
    return <main data-user={user ? "known" : "unknown"}>Conteúdo</main>;
  }
  function Entry() {
    const { user } = useAuth();
    const afterSessionRead = useAfterSessionRead();
    return (
      <>
        <button type="button" onClick={() => afterSessionRead(action)}>Entrar</button>
        <p>{user?.uid ?? "anonymous"}</p>
      </>
    );
  }
  const page = (
    <UI integration={integrationFixture({ readSession })}>
      <AuthProvider>
        <Entry />
        <Suspense fallback={<p>Carregando</p>}><Content /></Suspense>
      </AuthProvider>
    </UI>
  );
  const container = document.createElement("div");
  container.innerHTML = renderToString(page);
  document.body.append(container);
  onServer = false;
  const serverMain = screen.getByRole("main");
  await act(async () => {
    root = hydrateRoot(container, page);
  });
  return { serverMain, action, finishChunk: () => act(async () => chunk.resolve()) };
}

test.each([
  { visitor: "anonymous", session: null },
  { visitor: "signed-in", session: ana },
])("the first session read of a $visitor person keeps server HTML that has not hydrated yet", async ({ session }) => {
  const read = deferred<SessionUser | null>();
  const { serverMain, finishChunk } = await hydratePage(() => read.promise);
  expect(screen.getByRole("main")).toBe(serverMain);
  await act(async () => read.resolve(session));
  expect(screen.getByRole("main")).toBe(serverMain);
  expect(screen.queryByText("Carregando")).toBeNull();
  await finishChunk();
  expect(screen.getByRole("main")).toBe(serverMain);
  await screen.findByText(session?.uid ?? "anonymous");
});

test.each([
  { outcome: "signed in", settle: (read: ReturnType<typeof deferred<SessionUser | null>>) => read.resolve(ana), signedIn: true },
  { outcome: "anonymous", settle: (read: ReturnType<typeof deferred<SessionUser | null>>) => read.resolve(null), signedIn: false },
  { outcome: "unreadable", settle: (read: ReturnType<typeof deferred<SessionUser | null>>) => read.reject(new Error("unavailable")), signedIn: false },
])("clicks before the first session read act once when it settles as $outcome", async ({ settle, signedIn }) => {
  const read = deferred<SessionUser | null>();
  const { action } = await hydratePage(() => read.promise);
  const button = screen.getByRole("button", { name: "Entrar" });
  expect(button).toBeEnabled();
  await userEvent.dblClick(button);
  expect(action).not.toHaveBeenCalled();
  await act(async () => settle(read));
  expect(action).toHaveBeenCalledExactlyOnceWith(signedIn);
  await userEvent.click(button);
  expect(action).toHaveBeenCalledTimes(2);
});

test("an action requested before the provider starts the first session read waits for it", async () => {
  const read = deferred<SessionUser | null>();
  const readSession = vi.fn(() => read.promise);
  const action = vi.fn();
  // A child's mount effect runs before the provider's, like a click right after hydration.
  function EarlyClick() {
    const afterSessionRead = useAfterSessionRead();
    useEffect(() => afterSessionRead(action), [afterSessionRead]);
    return null;
  }
  render(<UI integration={integrationFixture({ readSession })}><AuthProvider><EarlyClick /></AuthProvider></UI>);
  await act(async () => {});
  expect(action).not.toHaveBeenCalled();
  await act(async () => read.resolve(ana));
  expect(action).toHaveBeenCalledExactlyOnceWith(true);
  expect(readSession).toHaveBeenCalledOnce();
});
