import type { BusinessTypeDecision, createBusinessTypeRequests } from "@tudomacae/advertiser-identity/businessTypeRequest";
import { route } from "./route";

type Requests = ReturnType<typeof createBusinessTypeRequests>;

export const businessTypeRequests = {
  pending: route<() => ReturnType<Requests["listPending"]>>("businessTypeRequests.pending", () => null),
  request: route<(businessId: string, text: string) => ReturnType<Requests["request"]>>("businessTypeRequests.request", (businessId, text) => ({ id: businessId, text }), true),
  decide: route<(businessId: string, decision: BusinessTypeDecision) => ReturnType<Requests["decide"]>>("businessTypeRequests.decide", (businessId, decision) => ({ id: businessId, decision }), true),
  close: route<(businessId: string) => ReturnType<Requests["close"]>>("businessTypeRequests.close", businessId => ({ id: businessId }), true),
};
