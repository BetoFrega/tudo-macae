export interface SearchChunk {
  key: string;
  title: string;
  text: string;
}

/** The page URL as `key` and the meta description as YAML front matter, the shape `presentSiteSearchChunks` reads. */
export function pageChunk(row: { path: string; title: string; description: string; text: string }, origin: string): SearchChunk {
  const frontMatter = row.description ? `---\ndescription: ${row.description.replace(/\s+/gu, " ")}\n---\n` : "";
  return { key: new URL(row.path, origin).href, title: row.title, text: `${frontMatter}${row.text}` };
}
