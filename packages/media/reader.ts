import type { Media, MediaRevision } from "./model";

export interface MediaReaderDependencies {
  store: {
    read(id: string): Promise<Media | null>;
    revisions(id: string): Promise<MediaRevision[]>;
  };
}

function mediaId(id: string) {
  const normalized = id.trim();
  if (!normalized) throw new TypeError("Informe uma Mídia válida.");
  return normalized;
}

export function createMediaReader({ store }: MediaReaderDependencies) {
  return {
    get: async (id: string) => store.read(mediaId(id)),
    async byIds(ids: string[]) {
      if (ids.length > 50) throw new TypeError("A leitura aceita no máximo 50 Mídias por vez.");
      const normalized = ids.map(mediaId);
      const records = await Promise.all(normalized.map(id => store.read(id)));
      return records.flatMap(value => value ?? []);
    },
    listRevisions: async (id: string) => store.revisions(mediaId(id)),
  };
}
