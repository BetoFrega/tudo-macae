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
        { ...decision, id: "confirmed", operation: "close_reports", rule: "adult", ownerNotified: false, noticeWithheld: true },
        { ...decision, id: "closed", operation: "close_reports", ownerNotified: false },
        { ...decision, id: "delivered", operation: "delete_profile", ownerNotified: true },
      ]}
    />,
  );
  const [withheld, ownerless, failed, review, confirmed, closed, delivered] = screen.getAllByRole("listitem");
  expect(withheld).toHaveTextContent("O dono não foi avisado, porque a lei proíbe o aviso.");
  expect(ownerless).toHaveTextContent("Ninguém foi avisado, porque não havia dono.");
  expect(failed).toHaveTextContent("O e-mail ao dono não foi entregue.");
  expect(review).toHaveTextContent("O e-mail não chegou a algum administrador.");
  expect(confirmed).toHaveTextContent("O dono não foi avisado, porque a lei proíbe o aviso.");
  expect(closed).not.toHaveTextContent(/avisad|entregue/u);
  expect(delivered).not.toHaveTextContent(/avisad|entregue/u);
});

test("the newest report decision of each content carries the anchor that the daily digest links to", () => {
  render(
    <AdministrativeHistoryList
      items={[
        { ...decision, id: "later", operation: "hide" },
        { ...decision, id: "newest", operation: "close_reports" },
        { ...decision, id: "older", operation: "close_reports" },
        { ...decision, id: "other", operation: "close_reports", target: { kind: "ad", id: "bike" } },
      ]}
    />,
  );
  expect(screen.getAllByRole("listitem").map(item => item.id)).toEqual(["", "denuncia-business-oficina", "", "denuncia-ad-bike"]);
});
