import {
  isCompleteBusiness,
  type ActiveActivityAreas,
  type BusinessPublicData,
} from "./businessCatalogRules";
import { deterministicRotationScore } from "./deterministicRotation";

export function memoizedActivityAreas(activityAreas: ActiveActivityAreas): ActiveActivityAreas {
  const checks = new Map<string, Promise<boolean>>();
  return {
    isActive(area) {
      const key = JSON.stringify([area.categoryId, area.subcategoryId]);
      let check = checks.get(key);
      if (!check) {
        check = activityAreas.isActive(area);
        checks.set(key, check);
      }
      return check;
    },
  };
}

/**
 * Browsing order: complete pages first, then the rest, each group in a rotation
 * that changes with the civil date so no name prefix keeps the top spots.
 */
export function rotateForDay(items: BusinessPublicData[], civilDate: string): BusinessPublicData[] {
  return items
    .map(business => ({
      business,
      group: isCompleteBusiness(business) ? 0 : 1,
      score: deterministicRotationScore(`${civilDate}:${business.id}`),
    }))
    .sort((left, right) =>
      left.group - right.group
      || left.score - right.score
      || left.business.id.localeCompare(right.business.id))
    .map(({ business }) => business);
}
