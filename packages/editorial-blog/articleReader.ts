import type { Media } from "@tudomacae/media/model";

export interface ArticleReaderContent {
  corrections?: Array<{
    summary: string;
    createdAt: number;
    editorId?: string | undefined;
  }>;
  title: string;
  body: string;
  path: string;
  editorName?: string;
  assisted?: boolean;
  sources: Array<{
    name: string;
    url?: string;
    reportedAt?: number | null;
    accessedAt?: number;
  }>;
  media: Array<{ id: string; digest?: string; alt: string; caption: string; credit: string; generated?: boolean }>;
  leadMediaId?: string | null;
  legacyHeaderMediaIds?: string[];
}

export type ArticleReaderMedia = ArticleReaderContent["media"][number];

/** The fields of a Media that readers see. */
export function readerMedia(item: Media): ArticleReaderMedia {
  return {
    id: item.id, ...(item.digest ? { digest: item.digest } : {}), alt: item.alt, caption: item.caption,
    credit: item.provenance.credit, generated: item.provenance.origin === "generated",
  };
}
