export interface Article {
  id: string;
  storyId: string;
  title: string;
  slug: string;
  body: string;
  mediaIds: string[];
  leadMediaId?: string | null;
  legacyHeaderMediaIds?: string[];
  status: "draft" | "awaitingPublication" | "published" | "offAir" | "rejected";
  publishedAt?: number;
  publishedBy?: string;
  publicationReceiptId?: string;
  corrections: Array<{ correctedAt: number; summary: string }>;
  createdAt: number;
  updatedAt: number;
}
