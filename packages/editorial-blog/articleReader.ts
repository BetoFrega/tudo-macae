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
