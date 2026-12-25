import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import AdminLayout, { AdminLayoutContent } from "./layout";

/**
 * One gate guards every `/admin/*` route, so its variants live here and the
 * browser keeps a single refusal (`tests/e2e/admin/access-control.spec.ts`).
 * `unauthorized()` and `forbidden()` stop rendering by throwing, so the test
 * asserts on the interrupt rather than on the call.
 */
const { currentUser } = vi.hoisted(() => ({
  currentUser: { value: null as { isAdmin: boolean; isEditor: boolean } | null },
}));

vi.mock("@/features/authentication/actions/getCurrentUser", () => ({
  getCurrentUser: async () => currentUser.value,
}));

vi.mock("@/components/ui/area-navigation", () => ({ AreaNavigation: ({ items }: { items: { href: string }[] }) => items.map(({ href }) => href).join(" ") }));
const released = vi.hoisted(() => ({ value: false, messages: false }));
vi.mock("@/integrations/support-inbox/visibility", () => ({ supportInboxVisible: async () => released.messages }));
vi.mock("@/integrations/advertiser-identity/contentModerationVisibility", () => ({ contentModerationVisible: async () => released.value }));

vi.mock("next/navigation", () => ({
  unauthorized: () => {
    throw new Error("NEXT_UNAUTHORIZED");
  },
  forbidden: () => {
    throw new Error("NEXT_FORBIDDEN");
  },
}));

const renderContent = () =>
  AdminLayoutContent({ children: <p>painel</p> });

describe("the admin gate", () => {
  test("sends a visitor with no session to the sign-in page", async () => {
    currentUser.value = null;

    await expect(renderContent()).rejects.toThrow("NEXT_UNAUTHORIZED");
  });

  test("refuses a signed-in user without the administrator role", async () => {
    currentUser.value = { isAdmin: false, isEditor: false };

    await expect(renderContent()).rejects.toThrow("NEXT_FORBIDDEN");
  });

  test("refuses an editor who is not an administrator", async () => {
    currentUser.value = { isAdmin: false, isEditor: true };

    await expect(renderContent()).rejects.toThrow("NEXT_FORBIDDEN");
  });

  test("lets an administrator through", async () => {
    currentUser.value = { isAdmin: true, isEditor: false };

    await expect(renderContent()).resolves.toBeTruthy();
  });

  test.each([[false, false], [true, true]])("with the moderation release %s the history link shows: %s", async (value, listed) => {
    currentUser.value = { isAdmin: true, isEditor: false };
    released.value = value;

    expect(renderToStaticMarkup(await renderContent()).includes("/admin/historico")).toBe(listed);
  });

  test.each([[false, false], [true, true]])("with the messages release %s the messages link shows: %s", async (value, listed) => {
    currentUser.value = { isAdmin: true, isEditor: false };
    released.messages = value;

    expect(renderToStaticMarkup(await renderContent()).includes("/admin/mensagens")).toBe(listed);
  });

  test("wraps the guarded content so a slow session shows the loader", () => {
    expect(AdminLayout({ children: <p>painel</p> })).toBeTruthy();
  });
});
