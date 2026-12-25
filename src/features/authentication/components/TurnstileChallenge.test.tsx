// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { TurnstileChallenge } from "./TurnstileChallenge";

const capture = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/analytics/posthog", () => ({ default: { capture } }));

afterEach(() => {
  delete window.turnstile;
  document.head.querySelectorAll("script").forEach(script => script.remove());
});

test("a widget that fails tells the person and records it once however often Turnstile retries", async () => {
  window.turnstile = {
    render: (_container, options) => {
      (options["error-callback"] as () => void)();
      (options["error-callback"] as () => void)();
      return "widget";
    },
    remove: vi.fn(),
  };
  const onUnavailable = vi.fn();
  render(<TurnstileChallenge siteKey="key" action="login" onToken={vi.fn()} onUnavailable={onUnavailable} />);
  document.head.querySelector("script")?.dispatchEvent(new Event("load"));

  expect(await screen.findByRole("status")).toHaveTextContent("Não foi possível carregar a verificação de segurança.");
  expect(onUnavailable).toHaveBeenCalled();
  expect(capture).toHaveBeenCalledOnce();
  expect(capture).toHaveBeenCalledWith("authentication_challenge_unavailable", { action: "login", cause: "widget" });
});
