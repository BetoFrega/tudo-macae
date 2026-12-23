// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { workerProcedure } from "@/integrations/authentication/authority";
import { getAllAdvertiserProfiles } from "@/features/advertiser-profile/actions/getAllAdvertiserProfiles";
import AdminUsersPage from "./page";

vi.mock("@/features/authentication/actions/getCurrentUser", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/integrations/authentication/authority", () => ({ workerProcedure: vi.fn() }));
vi.mock("@/features/advertiser-profile/actions/getAllAdvertiserProfiles", () => ({ getAllAdvertiserProfiles: vi.fn() }));
vi.mock("@/features/users/actions/setRoleClaim", () => ({ setRoleClaim: vi.fn() }));

function admin(uid: string) {
  return { uid, email: `${uid}@example.com`, displayName: undefined, createdAt: undefined, lastSignIn: undefined, isAdmin: true, isEditor: false };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCurrentUser).mockResolvedValue({ uid: "me", isAdmin: true } as Awaited<ReturnType<typeof getCurrentUser>>);
  vi.mocked(getAllAdvertiserProfiles).mockResolvedValue([]);
  vi.mocked(workerProcedure).mockResolvedValue({ users: [admin("me"), admin("other")] });
});

function renderPage(query: Record<string, string> = {}) {
  return AdminUsersPage({ searchParams: Promise.resolve(query) } as PageProps<"/admin/usuarios">);
}

async function openRevocation(email: string) {
  render(await renderPage());
  await userEvent.click(screen.getByRole("button", { name: `Remover admin de ${email}` }));
  return within(screen.getByRole("dialog"));
}

test("the signed-in admin cannot revoke their own admin role from the users page", async () => {
  const dialog = await openRevocation("me@example.com");

  expect(dialog.getByText("Você não pode remover seu próprio status de admin.")).toBeVisible();
  expect(dialog.queryByRole("button", { name: "Confirmar" })).not.toBeInTheDocument();
});

test("the signed-in admin may revoke another admin from the users page", async () => {
  const dialog = await openRevocation("other@example.com");

  expect(dialog.getByRole("button", { name: "Confirmar" })).toBeVisible();
  expect(dialog.queryByText("Você não pode remover seu próprio status de admin.")).not.toBeInTheDocument();
});

function person(uid: string, fields: { displayName: string | undefined; lastSignIn: string | undefined; isEditor?: boolean }) {
  return { ...admin(uid), isAdmin: false, isEditor: false, ...fields };
}

const listedEmails = () =>
  screen.getAllByRole("row").slice(1).map(row => within(row).getAllByRole("cell")[0]!.textContent);

describe("sorting by column", () => {
  beforeEach(() => {
    vi.mocked(workerProcedure).mockResolvedValue({
      users: [
        person("bruno", { displayName: "Bruno", lastSignIn: "2026-11-01T12:00:00.000Z" }),
        person("ana", { displayName: "ana", lastSignIn: undefined, isEditor: true }),
        person("carla", { displayName: undefined, lastSignIn: "2026-12-01T12:00:00.000Z" }),
      ],
    });
  });

  test("keeps the stored order while the URL names no column", async () => {
    render(await renderPage());

    expect(listedEmails()).toEqual(["bruno@example.com", "ana@example.com", "carla@example.com"]);
    expect(screen.getByRole("columnheader", { name: "Email" })).not.toHaveAttribute("aria-sort");
  });

  test("orders names alphabetically regardless of case, leaving people without a name last in both directions", async () => {
    render(await renderPage({ ordem: "nome", direcao: "asc" }));
    expect(listedEmails()).toEqual(["ana@example.com", "bruno@example.com", "carla@example.com"]);
    expect(screen.getByRole("columnheader", { name: "Nome" })).toHaveAttribute("aria-sort", "ascending");

    cleanup();
    render(await renderPage({ ordem: "nome", direcao: "desc" }));
    expect(listedEmails()).toEqual(["bruno@example.com", "ana@example.com", "carla@example.com"]);
  });

  test("puts the most recent access first when the direction is omitted, and never-signed-in people last", async () => {
    render(await renderPage({ ordem: "acesso" }));

    expect(listedEmails()).toEqual(["carla@example.com", "bruno@example.com", "ana@example.com"]);
    expect(screen.getByRole("columnheader", { name: "Último Acesso" })).toHaveAttribute("aria-sort", "descending");
  });

  test("lists granted roles first when sorting a role column", async () => {
    render(await renderPage({ ordem: "editor" }));

    expect(listedEmails()[0]).toBe("ana@example.com");
  });

  test("ignores a column the page does not know", async () => {
    render(await renderPage({ ordem: "senha", direcao: "asc" }));

    expect(listedEmails()).toEqual(["bruno@example.com", "ana@example.com", "carla@example.com"]);
  });

  test("the sorted header flips the direction, and other headers start their own", async () => {
    render(await renderPage({ ordem: "email", direcao: "asc" }));

    expect(screen.getByRole("link", { name: "Email" })).toHaveAttribute("href", "?ordem=email&direcao=desc");
    expect(screen.getByRole("link", { name: "Data de Criação" })).toHaveAttribute("href", "?ordem=criacao&direcao=desc");
    expect(screen.getByRole("link", { name: "Nome" })).toHaveAttribute("href", "?ordem=nome&direcao=asc");
  });
});

describe("search and filters", () => {
  test("finds a person by part of the name without accents, on any page of accounts, and links the profiles they own", async () => {
    vi.mocked(workerProcedure)
      .mockResolvedValueOnce({ users: [person("ana", { displayName: "Ana", lastSignIn: undefined })], nextPageToken: "ana" })
      .mockResolvedValueOnce({ users: [person("jose", { displayName: "José da Silva", lastSignIn: undefined })] });
    vi.mocked(getAllAdvertiserProfiles).mockResolvedValue([{ id: "p", userId: "jose" }] as Awaited<ReturnType<typeof getAllAdvertiserProfiles>>);

    render(await renderPage({ busca: "jose silva", ordem: "nome", direcao: "asc" }));

    expect(listedEmails()).toEqual(["jose@example.com"]);
    expect(screen.getByRole("status")).toHaveTextContent("1 usuário");
    expect(screen.getByRole("link", { name: "1 perfil" })).toHaveAttribute("href", "/admin/perfis?busca=jose%40example.com");
    expect(screen.getByRole("link", { name: "Email" })).toHaveAttribute("href", "?busca=jose+silva&ordem=email&direcao=asc");
    expect(screen.getByRole("link", { name: "Limpar busca" })).toHaveAttribute("href", "?ordem=nome&direcao=asc");
  });

  test("lists only the accounts that hold the chosen role", async () => {
    vi.mocked(workerProcedure).mockResolvedValue({ users: [admin("me"), person("ana", { displayName: "Ana", lastSignIn: undefined, isEditor: true })] });

    render(await renderPage({ filtro: "editores" }));

    expect(listedEmails()).toEqual(["ana@example.com"]);
    expect(screen.getByRole("link", { name: "Editores" })).toHaveAttribute("aria-current", "true");
  });
});
