import { mcpMetadataPath } from "./mcp";
import { syntheticJourneyBusinessPath, syntheticJourneyCleanupPath } from "./syntheticJourney";
import { whatsappWebhookPath } from "./whatsappWebhook";

/** Routes answered to servers rather than browsers: the MCP connector, Meta's WhatsApp webhook and the production journey. They take no browser origin or session cookie. */
export const machinePaths: ReadonlySet<string> = new Set(["/api/mcp", mcpMetadataPath, syntheticJourneyBusinessPath, syntheticJourneyCleanupPath, whatsappWebhookPath]);
