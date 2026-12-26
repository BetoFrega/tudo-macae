import { describe, expect, test, vi } from "vitest";
import { prerender } from "react-dom/static";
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
const released = vi.hoisted(() => ({ history: false, reports: false, open: 0, messages: false }));
vi.mock("@/features/support-inbox/supportInbox", () => ({ supportInboxAvailable: async () => released.messages }));
vi.mock("@/integrations/advertiser-identity/contentModerationVisibility", () => ({ contentModerationVisible: async () => released.history }));
vi.mock("@/integrations/advertiser-identity/contentReportVisibility", () => ({ contentReportsVisible: async () => released.reports }));
vi.mock("@/features/content-report/openReports", () => ({ countOpenReports: async () => released.open }));
vi.mock("@/features/content-report/OpenReportCount", () => ({ OpenReportCount: () => null }));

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

  test.each([
    { history: false, reports: false, open: 0, links: [false, false] },
    { history: true, reports: false, open: 0, links: [true, false] },
    { history: false, reports: true, open: 0, links: [false, true] },
    { history: false, reports: false, open: 1, links: [false, true] },
  ])("each release shows its own link, and open reports keep theirs: %o", async ({ links, ...state }) => {
    currentUser.value = { isAdmin: true, isEditor: false };
    Object.assign(released, state);

    const { prelude } = await prerender(await renderContent());
    const markup = await new Response(prelude).text();
    expect([markup.includes("/admin/historico"), markup.includes("/admin/denuncias")]).toEqual(links);
  });

  test.each([[false, false], [true, true]])("with the messages release %s the messages link shows: %s", async (value, listed) => {
    currentUser.value = { isAdmin: true, isEditor: false };
    released.messages = value;

    const { prelude } = await prerender(await renderContent());
    expect((await new Response(prelude).text()).includes("/admin/mensagens")).toBe(listed);
  });

  test("wraps the guarded content so a slow session shows the loader", () => {
    expect(AdminLayout({ children: <p>painel</p> })).toBeTruthy();
  });
});
