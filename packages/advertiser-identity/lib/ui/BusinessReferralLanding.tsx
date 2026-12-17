"use client";
import { useEffect } from "react";
import { businessReferralLandedEvent } from "../../businessAnalytics";
import { referralParameter, referrerIdFrom } from "../../businessReferral";
import { useIdentityIntegrations } from "./context";

/** Records the arrival through a referral link once per document load; the proxy keeps the referral itself. */
export function BusinessReferralLanding() {
  const { capture } = useIdentityIntegrations();
  useEffect(() => {
    const referrerId = referrerIdFrom(new URLSearchParams(window.location.search).get(referralParameter));
    if (!referrerId) return;
    const event = businessReferralLandedEvent({ referrerId });
    capture(event.name, event.properties);
  }, [capture]);
  return null;
}
