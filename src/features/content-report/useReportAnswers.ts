"use client";

import { startTransition, useEffect, useState } from "react";
import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import { reportCategories } from "@tudomacae/advertiser-identity/reportCategories";
import { takeReportDraft, type ReportAnswers, type ReportField } from "./reportDraft";

/** The answers of the report form as they count: what one reason forces or ignores does not erase what was chosen. */
export function useReportAnswers(kind: ModerationTargetKind, id: string, uploaded: string[]) {
  const [given, setAnswers] = useState<ReportAnswers>({ category: undefined, mode: undefined, name: "", text: "", photos: [] });
  const ownership = given.category !== undefined && reportCategories[given.category].ownership === true;
  // A photo that left the page since it was marked no longer counts.
  const photos = given.category === "intimate" ? given.photos.filter(photo => uploaded.includes(photo)) : [];
  // The choice made for another reason waits, in case the person goes back to it.
  const answers: ReportAnswers = { ...given, photos, ...(ownership ? { mode: "identified" } : {}) };
  const [invalid, setInvalid] = useState<ReportField>();

  // The server cannot see the draft, so it returns after the first render.
  useEffect(() => {
    const draft = takeReportDraft(kind, id);
    if (draft) startTransition(() => setAnswers(draft));
  }, [kind, id]);

  /** A corrected answer takes its message away. */
  const answer = <Name extends ReportField>(field: Name) => (value: ReportAnswers[Name]) => {
    setAnswers(current => ({ ...current, [field]: value }));
    setInvalid(current => (current === field ? undefined : current));
  };

  return { answers, ownership, photos, invalid, setInvalid, answer };
}
