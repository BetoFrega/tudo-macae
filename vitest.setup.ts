import { afterEach } from "vitest";

if (typeof document !== "undefined") {
  await import("@testing-library/jest-dom/vitest");
  // Files in the shared unit project load Testing Library once, so its own
  // cleanup would only unmount the first file's renders.
  const { cleanup } = await import("@testing-library/react");
  afterEach(() => cleanup());

  // jsdom has no layout, so it lacks these, and Radix's checkbox, menu and select call them.
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
}
