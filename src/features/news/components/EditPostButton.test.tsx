// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { AuthContext, type AuthContextType } from "@/features/authentication/AuthContext";
import { authContextFixture } from "@/features/authentication/authContextFixture";
import { EditPostButton } from "./EditPostButton";

vi.mock("next/navigation", () => ({ useParams: () => ({ id: "post-1", slug: "obra" }), useRouter: () => ({}) }));

afterEach(cleanup);

const user = { uid: "person", email: "person@example.com" };
const renderFor = (viewer: Partial<AuthContextType>) => render(
  <AuthContext.Provider value={authContextFixture(viewer)}>
    <EditPostButton />
  </AuthContext.Provider>,
);

test.each([
  ["an editor", { user, isEditor: true }],
  ["an administrator", { user, isAdmin: true }],
])("%s opens the post in the newsroom", (_, viewer) => {
  renderFor(viewer);
  expect(screen.getByRole("link", { name: "Editar post" })).toHaveAttribute("href", "/redacao/materias/post-1");
});

test.each([
  ["a visitor", {}],
  ["a signed-in reader", { user }],
])("%s gets no edit markup", (_, viewer) => {
  expect(renderFor(viewer).container).toBeEmptyDOMElement();
});
