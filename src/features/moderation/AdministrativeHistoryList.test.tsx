// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { AdministrativeHistoryList } from "./AdministrativeHistoryList";

const decision = { at: 1, actorId: "admin", target: { kind: "business" as const, id: "oficina", title: "Oficina" }, reason: "Golpe" };

test("says when a decision reached nobody and why", () => {
  render(
    <AdministrativeHistoryList
      items={[
        { ...decision, id: "withheld", operation: "delete_profile", ownerNotified: false, noticeWithheld: true },
        { ...decision, id: "ownerless", operation: "delete_profile", ownerNotified: false },
        { ...decision, id: "failed", operation: "delete_profile", ownerNotified: true, noticeFailed: true },
        { ...decision, id: "review", operation: "request_review", ownerNotified: false, noticeFailed: true },
        { ...decision, id: "delivered", operation: "delete_profile", ownerNotified: true },
      ]}
    />,
  );
  const [withheld, ownerless, failed, review, delivered] = screen.getAllByRole("listitem");
  expect(withheld).toHaveTextContent("O dono não foi avisado, porque a lei proíbe o aviso.");
  expect(ownerless).toHaveTextContent("Ninguém foi avisado, porque não havia dono.");
  expect(failed).toHaveTextContent("O e-mail ao dono não foi entregue.");
  expect(review).toHaveTextContent("O e-mail não chegou a algum administrador.");
  expect(delivered).not.toHaveTextContent(/avisad|entregue/u);
});
