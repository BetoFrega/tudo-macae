import { z } from "zod";
import { proxyMachineRequest } from "@/integrations/authentication/httpProxy";
import { invalidateActivityAreaAdvertisers } from "@/features/advertiser-profile/actions/invalidateActivityAreaAdvertisers";

/** Set by the API Worker when a tool created a Business; names the listings this Worker caches. */
const activityAreasHeader = "x-classifieds-activity-areas";
const activityAreas = z.array(z.object({ categoryId: z.string().min(1), subcategoryId: z.string().min(1) }));

// The Business is already created; an unreadable header only leaves listings to expire on their own.
function changedAreas(header: string) {
  try {
    return activityAreas.safeParse(JSON.parse(header)).data;
  }
  catch {
    return undefined;
  }
}

export async function POST(request: Request) {
  const response = await proxyMachineRequest(request, "/api/mcp");
  const header = response.headers.get(activityAreasHeader);
  if (header) {
    response.headers.delete(activityAreasHeader);
    const areas = changedAreas(header);
    if (areas) invalidateActivityAreaAdvertisers(areas);
  }
  return response;
}

export function GET(request: Request) {
  return proxyMachineRequest(request, "/api/mcp");
}
