import { isClaimableAdvertiserProfile, type ActivityArea, type AdvertiserProfileData } from "./model";
import { activityAreaCivilDate } from "./lib/advertiserProfileRules";
import { businessNameSimilarity } from "./lib/businessNameSimilarity";
import { deterministicRotationScore } from "./lib/deterministicRotation";
import {
  compareRotationKeys,
  memoizedActivityAreas,
  rotateForDay,
  rotationKey,
} from "./lib/businessCatalogRotation";
import {
  assessBusiness,
  decodeCursor,
  decodeRotationCursor,
  encodeCursor,
  encodeRotationCursor,
  isPublicCatalogCandidate,
  normalizeBusinessName,
  queryKey,
  toBusiness,
  toListedBusiness,
  type ActiveActivityAreas,
  type BusinessCatalogPosition,
  type BusinessCatalogRotationPosition,
  type BusinessCatalogStore,
  type BusinessPublicData,
  type BusinessReadiness,
} from "./lib/businessCatalogRules";

export {
  BusinessCatalogCursorError,
  isPublicCatalogCandidate,
  normalizeBusinessName,
} from "./lib/businessCatalogRules";
export type {
  BusinessCatalogCandidatePage,
  BusinessCatalogPosition,
  BusinessPublicData,
  BusinessReadiness,
  BusinessReadinessGap,
} from "./lib/businessCatalogRules";

export function createBusinessReader(dependencies: {
  store: Pick<BusinessCatalogStore, "getById">;
  activityAreas: ActiveActivityAreas;
}) {
  return {
    async read(input: { id: string }): Promise<BusinessPublicData | null> {
      if (!input.id.trim()) return null;
      const profile = await dependencies.store.getById(input.id);
      return profile ? toBusiness(profile, dependencies.activityAreas) : null;
    },
  };
}

const claimableByNameLimit = 3;

type BusinessListInput = {
  namePrefix?: string;
  activityArea?: ActivityArea;
  categoryId?: string;
  cursor?: string;
  limit?: number;
};
type BusinessListPage = { items: BusinessPublicData[]; nextCursor?: string };
type BusinessListQuery = ReturnType<typeof businessListQuery>;

function businessListQuery(input: BusinessListInput) {
  const normalizedNamePrefix = normalizeBusinessName(input.namePrefix ?? "");
  const categoryId = input.categoryId?.trim();
  if (normalizedNamePrefix && input.activityArea) {
    throw new TypeError("Escolha busca por nome ou área de atuação, não ambos.");
  }
  const queryModes = [normalizedNamePrefix, input.activityArea, categoryId]
    .filter(Boolean).length;
  if (queryModes > 1) {
    throw new TypeError("Escolha busca por nome, Categoria ou Área de atuação, não mais de uma opção.");
  }
  const candidateFilter = {
    ...(normalizedNamePrefix ? { normalizedNamePrefix } : {}),
    ...(input.activityArea ? { activityArea: input.activityArea } : {}),
  };
  return {
    activityArea: input.activityArea,
    categoryId,
    candidateFilter,
    effective: { ...candidateFilter, ...(categoryId ? { categoryId } : {}) },
  };
}

function inCategory(business: BusinessPublicData, categoryId: string | undefined) {
  return !categoryId || business.activityAreas.some(area => area.categoryId === categoryId);
}

function fullPage(
  items: BusinessPublicData[],
  key: string,
  position: BusinessCatalogPosition,
  hasMore: boolean,
): BusinessListPage {
  return { items, ...(hasMore ? { nextCursor: encodeCursor(key, position) } : {}) };
}

async function categoryBusiness(
  profile: AdvertiserProfileData,
  categoryId: string,
  activityAreas: ActiveActivityAreas,
): Promise<BusinessPublicData | null> {
  if (!profile.activityAreas?.some(area => area.categoryId === categoryId)) return null;
  const business = await toListedBusiness(profile, activityAreas);
  return business && inCategory(business, categoryId) ? business : null;
}

export function createBusinessCatalog(dependencies: {
  store: BusinessCatalogStore;
  activityAreas: ActiveActivityAreas;
  now?: () => number;
}) {
  const now = dependencies.now ?? Date.now;

  async function collectAll(query: BusinessListQuery): Promise<BusinessPublicData[]> {
    const activityAreas = memoizedActivityAreas(dependencies.activityAreas);
    const profiles = await dependencies.store.listAllCandidates(
      query.candidateFilter.activityArea ? { activityArea: query.candidateFilter.activityArea } : {},
    );
    // Each distinct activity area costs a store round trip; awaiting them one profile at a time made a
    // catalog read wait for every area in sequence.
    const businesses = await Promise.all(profiles.map(profile => toListedBusiness(profile, activityAreas)));
    return businesses.filter((business): business is BusinessPublicData =>
      business !== null && inCategory(business, query.categoryId));
  }

  async function rotatingPage(
    query: BusinessListQuery,
    key: string,
    limit: number,
    cursor: string | undefined,
  ): Promise<BusinessListPage> {
    const { civilDate, after }: BusinessCatalogRotationPosition = cursor
      ? decodeRotationCursor(cursor, key)
      : { civilDate: activityAreaCivilDate(now()) };
    const remaining = rotateForDay(await collectAll(query), civilDate)
      .filter(business => !after || compareRotationKeys(rotationKey(business), after, civilDate) > 0);
    const items = remaining.slice(0, limit);
    const last = items.at(-1);
    return last && remaining.length > limit
      ? { items, nextCursor: encodeRotationCursor(key, { civilDate, after: rotationKey(last) }) }
      : { items };
  }

  async function collectBusinesses(
    query: BusinessListQuery,
    key: string,
    limit: number,
    after: BusinessCatalogPosition | undefined,
  ): Promise<BusinessListPage> {
    const items: BusinessPublicData[] = [];
    let position = after;
    while (items.length < limit) {
      const candidatePage = await dependencies.store.listCandidates({
        ...query.candidateFilter,
        ...(position ? { after: position } : {}),
        limit,
      });
      if (candidatePage.items.length === 0) return { items };
      for (const [index, candidate] of candidatePage.items.entries()) {
        position = candidate.position;
        const business = await toListedBusiness(candidate.profile, dependencies.activityAreas);
        if (business && inCategory(business, query.categoryId)) items.push(business);
        if (items.length === limit) {
          const hasMore = index < candidatePage.items.length - 1
            || candidatePage.next !== undefined;
          return fullPage(items, key, position, hasMore);
        }
      }
      if (!candidatePage.next) return { items };
      position = candidatePage.next;
    }
    return { items };
  }

  return {
    async assess(profile: AdvertiserProfileData): Promise<BusinessReadiness> {
      return assessBusiness(profile, dependencies.activityAreas);
    },
    async assessMany(profiles: AdvertiserProfileData[]): Promise<BusinessReadiness[]> {
      const activityAreas = memoizedActivityAreas(dependencies.activityAreas);
      return Promise.all(profiles.map(profile => assessBusiness(profile, activityAreas)));
    },
    async listAll(): Promise<BusinessPublicData[]> {
      return collectAll(businessListQuery({}));
    },
    async listRepresentedActivityAreas(): Promise<ActivityArea[]> {
      const represented = new Map<string, ActivityArea>();
      for (const profile of await dependencies.store.listAllCandidates({})) {
        if (profile.testFixture || !isPublicCatalogCandidate(profile)) continue;
        for (const area of profile.activityAreas ?? []) {
          represented.set(`${area.categoryId}:${area.subcategoryId}`, area);
        }
      }
      return [...represented.values()];
    },
    /** Listed Businesses without an owner whose name suggests the typed one, the most alike first. */
    async findClaimableByName(input: { name: string }): Promise<BusinessPublicData[]> {
      const similar = (await dependencies.store.listAllCandidates({}))
        .filter(isClaimableAdvertiserProfile)
        .flatMap((profile) => {
          const similarity = businessNameSimilarity(input.name, profile.title);
          return similarity === null ? [] : [{ profile, similarity }];
        })
        .sort((left, right) => right.similarity - left.similarity);
      const activityAreas = memoizedActivityAreas(dependencies.activityAreas);
      const businesses = await Promise.all(similar.map(({ profile }) => toListedBusiness(profile, activityAreas)));
      return businesses.filter(business => business !== null).slice(0, claimableByNameLimit);
    },
    async list(input: BusinessListInput): Promise<BusinessListPage> {
      const query = businessListQuery(input);
      if (query.activityArea && !(await dependencies.activityAreas.isActive(query.activityArea))) {
        return { items: [] };
      }
      const key = queryKey(query.effective);
      const limit = Math.min(50, Math.max(1, input.limit ?? 20));
      if (!query.candidateFilter.normalizedNamePrefix) {
        return rotatingPage(query, key, limit, input.cursor);
      }
      const after = input.cursor ? decodeCursor(input.cursor, key) : undefined;
      return collectBusinesses(query, key, limit, after);
    },
    async previewCategory(input: {
      categoryId: string;
      civilDate: string;
    }): Promise<BusinessPublicData[]> {
      const categoryId = input.categoryId.trim();
      if (!categoryId || !/^\d{4}-\d{2}-\d{2}$/u.test(input.civilDate)) {
        throw new TypeError("Categoria ou data civil inválida para o preview de Negócios.");
      }

      const ranked: Array<{
        business: BusinessPublicData;
        score: number;
      }> = [];
      const activityAreas = memoizedActivityAreas(dependencies.activityAreas);
      const businesses = await Promise.all((await dependencies.store.listAllCandidates({}))
        .map(profile => categoryBusiness(profile, categoryId, activityAreas)));
      for (const business of businesses) {
        if (!business) continue;
        ranked.push({
          business,
          score: deterministicRotationScore(
            `${input.civilDate}:${business.id}:${categoryId}`,
          ),
        });
      }
      ranked.sort((left, right) =>
        left.score - right.score || left.business.id.localeCompare(right.business.id));
      ranked.splice(6);

      return ranked.map(candidate => candidate.business);
    },
    read: createBusinessReader(dependencies).read,
  };
}
