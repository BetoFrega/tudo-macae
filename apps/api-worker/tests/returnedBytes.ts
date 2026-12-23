import { byteLength } from "@tudomacae/classifieds-persistence/records";

/** Runs `database` unchanged and appends the JSON bytes of every batch it answers to `sizes`. */
export function measureReturnedBytes(database: D1Database, sizes: number[]): D1Database {
  return new Proxy(database, { get(target, property) {
    if (property === "batch") return async (statements: D1PreparedStatement[]) => {
      const results = await target.batch(statements);
      sizes.push(results.reduce((total, result) => total + byteLength(JSON.stringify(result.results)), 0));
      return results;
    };
    const value: unknown = Reflect.get(target, property, target);
    return typeof value === "function" ? value.bind(target) : value;
  } });
}
