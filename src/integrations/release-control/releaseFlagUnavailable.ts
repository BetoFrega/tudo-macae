export class ReleaseFlagUnavailable extends Error {
  constructor(
    readonly category: "configuration" | "network" | "evaluation",
    options?: ErrorOptions,
  ) {
    super("Release flag could not be evaluated", options);
  }
}
