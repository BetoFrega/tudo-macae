import { expect, test, vi } from "vitest";
import { createMediaReader, type MediaReaderDependencies } from "@tudomacae/media/reader";

function fixture() {
  const store: MediaReaderDependencies["store"] = { read: vi.fn(async () => null), revisions: vi.fn(async () => []) };
  return { store, reader: createMediaReader({ store }) };
}

test("rejects blank identities asynchronously before persistence", async () => {
  const { reader, store } = fixture();
  await expect(reader.get(" ")).rejects.toThrow("Informe uma Mídia válida.");
  await expect(reader.listRevisions(" ")).rejects.toThrow("Informe uma Mídia válida.");
  expect(store.read).not.toHaveBeenCalled();
  expect(store.revisions).not.toHaveBeenCalled();
});

test("normalizes every requested identity before reads and enforces the batch limit", async () => {
  const { reader, store } = fixture();
  await expect(reader.byIds([" first ", " second "])).resolves.toEqual([]);
  expect(store.read).toHaveBeenNthCalledWith(1, "first");
  expect(store.read).toHaveBeenNthCalledWith(2, "second");
  vi.mocked(store.read).mockClear();
  await expect(reader.byIds(["valid", " "])).rejects.toThrow("Informe uma Mídia válida.");
  await expect(reader.byIds(Array(51).fill("id"))).rejects.toThrow("A leitura aceita no máximo 50 Mídias por vez.");
  expect(store.read).not.toHaveBeenCalled();
});
