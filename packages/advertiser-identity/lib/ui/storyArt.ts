import { presentAdText } from "@tudomacae/ads/adText";

export const storySize = { width: 1080, height: 1920 } as const;
const brand = "#0000f6";
const font = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

function wrap(context: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/u).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (context.measureText(candidate).width <= maxWidth || !line) line = candidate;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = `${kept[maxLines - 1]!.replace(/\s+\S*$/u, "")}…`;
  return kept;
}

function drawLines(context: CanvasRenderingContext2D, lines: string[], top: number, lineHeight: number) {
  lines.forEach((line, index) => context.fillText(line, storySize.width / 2, top + index * lineHeight));
  return top + lines.length * lineHeight;
}

/**
 * Draws the 9:16 story card. It carries no QR: the story is watched on the phone
 * that would have to scan it. The owner pastes the page link in the platform's
 * link sticker instead, so the card leaves the lower third for it.
 */
export function drawStoryArt(context: CanvasRenderingContext2D, story: { title: string; description: string; whatsapp?: string; host: string }) {
  const { width, height } = storySize;
  context.fillStyle = brand;
  context.fillRect(0, 0, width, height);
  context.textAlign = "center";
  context.textBaseline = "top";
  context.fillStyle = "#fff";

  context.font = `600 44px ${font}`;
  context.fillText("Me encontre no Tudo Macaé", width / 2, 260);

  context.font = `800 112px ${font}`;
  let y = drawLines(context, wrap(context, story.title, width - 160, 3), 380, 126);

  context.font = `400 50px ${font}`;
  context.globalAlpha = 0.9;
  y = drawLines(context, wrap(context, presentAdText(story.description), width - 200, 4), y + 48, 68);
  context.globalAlpha = 1;

  if (story.whatsapp) {
    const pill = { width: 820, height: 150 };
    const top = Math.max(y + 90, 1080);
    context.fillStyle = "#fff";
    context.beginPath();
    context.roundRect((width - pill.width) / 2, top, pill.width, pill.height, pill.height / 2);
    context.fill();
    context.fillStyle = brand;
    context.font = `600 40px ${font}`;
    context.fillText("Peça pelo WhatsApp", width / 2, top + 22);
    context.font = `800 56px ${font}`;
    context.fillText(story.whatsapp, width / 2, top + 72);
  }

  context.fillStyle = "#fff";
  context.font = `600 44px ${font}`;
  context.fillText(story.host, width / 2, height - 200);
}
