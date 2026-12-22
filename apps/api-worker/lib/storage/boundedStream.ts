/** Reads the whole stream, calling `fail` as soon as it exceeds `limit`. */
export async function readBounded(stream: ReadableStream<Uint8Array>, limit: number, fail: () => Error) {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > limit) throw fail();
      chunks.push(part.value);
    }
  }
  finally { await reader.cancel(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
