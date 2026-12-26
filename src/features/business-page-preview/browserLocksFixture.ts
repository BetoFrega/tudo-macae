/** The exclusive locks of the browser, which jsdom lacks. */
export function browserLocks() {
  const last = new Map<string, Promise<unknown>>();
  return {
    async request(name: string, ...rest: unknown[]) {
      const callback = rest.pop() as (lock: object | null) => unknown;
      const options = rest[0] as { ifAvailable?: boolean } | undefined;
      const before = last.get(name);
      if (before && options?.ifAvailable) return callback(null);
      const turn = (async () => {
        await before;
        return callback({});
      })();
      last.set(name, turn);
      await turn;
      if (last.get(name) === turn) last.delete(name);
      return turn;
    },
  };
}
