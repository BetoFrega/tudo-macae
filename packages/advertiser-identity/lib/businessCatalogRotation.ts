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

export interface RotationKey {
  group: 0 | 1;
  id: string;
}

export function rotationKey(business: BusinessPublicData): RotationKey {
  return { group: isCompleteBusiness(business) ? 0 : 1, id: business.id };
}

/**
 * Browsing order: complete pages first, then the rest, each group in a rotation
 * that changes with the civil date so no name prefix keeps the top spots.
 * Keys, not offsets, mark a page boundary: a business that changes group between
 * pages must not shift the boundary and repeat or skip others.
 */
export function compareRotationKeys(left: RotationKey, right: RotationKey, civilDate: string): number {
  return left.group - right.group
    || deterministicRotationScore(`${civilDate}:${left.id}`)
    - deterministicRotationScore(`${civilDate}:${right.id}`)
    || left.id.localeCompare(right.id);
}

export function rotateForDay(items: BusinessPublicData[], civilDate: string): BusinessPublicData[] {
  return items
    .map(business => ({ business, key: rotationKey(business) }))
    .sort((left, right) => compareRotationKeys(left.key, right.key, civilDate))
    .map(({ business }) => business);
}
