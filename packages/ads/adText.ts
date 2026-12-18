/**
 * Ad text is plain text shown with its line breaks. Advertisers often paste Markdown
 * from other tools; its markers would otherwise appear literally, so presentation
 * drops them and keeps the words, the lines and any link address.
 */
export function presentAdText(text: string): string {
  return text
    .split("\n")
    .map(line => line
      .replace(/^(\s*)#{1,6}\s+/u, "$1")
      .replace(/^(\s*)[*+-]\s+/u, "$1• ")
      .replace(/\[([^[\]\n]+)\]\(([^()\s]+)\)/gu, "$1 ($2)")
      .replace(/\*\*(.+?)\*\*/gu, "$1")
      .replace(/__(.+?)__/gu, "$1")
      .replace(/(?<=\S)\s+#+\s*$/u, ""))
    .join("\n");
}
