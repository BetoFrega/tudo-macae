import { describe, expect, it } from "vitest";
import { parseServiceOrigin } from "../index";

describe("parseServiceOrigin", () => {
  it("accepts a bare HTTPS origin", () => {
    expect(parseServiceOrigin({ origin: "https://api.example.com" }, "invalid").href).toBe("https://api.example.com/");
  });

  it("accepts plain HTTP only to a local host when allowed", () => {
    expect(parseServiceOrigin({ origin: "http://localhost:8787", allowLocal: true }, "invalid").host).toBe("localhost:8787");
    expect(() => parseServiceOrigin({ origin: "http://localhost:8787" }, "invalid")).toThrow("invalid");
    expect(() => parseServiceOrigin({ origin: "http://api.example.com", allowLocal: true }, "invalid")).toThrow("invalid");
  });

  it.each(["https://user:pass@api.example.com", "https://api.example.com/path", "https://api.example.com/?q=1", "https://api.example.com/#x"])(
    "rejects %s, which is more than an origin",
    origin => expect(() => parseServiceOrigin({ origin }, "invalid")).toThrow(new TypeError("invalid")),
  );
});
