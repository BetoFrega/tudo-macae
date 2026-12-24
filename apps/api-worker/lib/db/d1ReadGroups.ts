type ReadOperation = "read" | "page";
type RunBatch = (statements: D1PreparedStatement[], operation: ReadOperation) => Promise<D1Result[]>;
type QueuedRead = {
  statements: D1PreparedStatement[];
  operation: ReadOperation;
  resolve(results: D1Result[]): void;
  reject(error: unknown): void;
};

/** Whole reads in arrival order; one read's statements never span two groups, because its rows, and any epoch, must come from one transaction. */
function groupsWithin(reads: QueuedRead[], maxStatements: number) {
  const groups: QueuedRead[][] = [];
  let size = Infinity;
  for (const read of reads) {
    if (size + read.statements.length > maxStatements) {
      groups.push([]);
      size = 0;
    }
    groups.at(-1)!.push(read);
    size += read.statements.length;
  }
  return groups;
}

/**
 * Runs the reads issued together in one D1 round trip. A read waits for a timer, not a microtask,
 * so reads that reach the store after different numbers of awaits still share the trip.
 * Reads awaited one after another each keep their own trip.
 */
export function createD1ReadGroups(run: RunBatch, maxStatements: number) {
  let queue: QueuedRead[] = [];
  async function runGroup(group: QueuedRead[]) {
    try {
      const results = await run(group.flatMap(read => read.statements), group.some(read => read.operation === "page") ? "page" : "read");
      let offset = 0;
      for (const { statements, resolve } of group) {
        resolve(results.slice(offset, offset + statements.length));
        offset += statements.length;
      }
    }
    catch (error) {
      for (const { reject } of group) reject(error);
    }
  }
  function flush() {
    const reads = queue;
    queue = [];
    for (const group of groupsWithin(reads, maxStatements)) void runGroup(group);
  }
  return (statements: D1PreparedStatement[], operation: ReadOperation) => new Promise<D1Result[]>((resolve, reject) => {
    if (!queue.length) setTimeout(flush, 0);
    queue.push({ statements, operation, resolve, reject });
  });
}
