import { saoPauloDayAndHour } from "@tudomacae/civil-time";
import type { ReportCategory } from "./reportCategories";
import type { ModerationTargetKind } from "./moderation";
import { identityTypeOf, isClaimableAdvertiserProfile, type AdvertiserProfileData } from "./model";

/** The hour of the Macaé day from which the digest may go out. */
const digestHour = 8;
/** What the first digest covers, when no earlier check says where to start. */
const firstWindowMs = 24 * 60 * 60 * 1000;
/** A write dates its record before it commits, so the last minutes wait for the next digest; longer than any request takes. */
const settlingMs = 5 * 60 * 1000;

/** The stored fields of an Anúncio that the digest reads. */
export interface DigestAd {
  id: string;
  title: string;
  slug: string;
  userId?: string;
  createdAt: number;
  /** Absent on an Anúncio published before the field existed; its creation then stands in. */
  publishedAt?: number;
  publicationState?: string;
  deleting?: boolean;
  /** Present while the Anúncio waits in the trash with its Perfil. */
  trashRestoreStatus?: string;
  testFixture?: true;
}

/** A claim notice that did not reach at least one of its recipients. */
export interface ClaimNoticeFailure {
  businessId: string;
  businessTitle: string;
  audience: "administrators" | "claimant" | "owner";
  at: number;
}

/** An open report; its text never reaches an inbox. */
export interface DigestReport { title: string; category: ReportCategory; createdAt: number }

/** The same for a notice about hidden, restored or deleted content, which may no longer have a page of its own. */
export interface ModerationNoticeFailure {
  moderated: { kind: ModerationTargetKind; title: string };
  audience: "administrators" | "owner";
  at: number;
}

/** A receipt or decision that did not reach who reported, or an urgent report that did not reach an administrator. */
export interface ReportNoticeFailure {
  /** A failure stored without `id` and `moment` cannot point to its case. */
  reported: { kind: ModerationTargetKind; id?: string | undefined; title: string };
  moment?: "received" | "decided" | undefined;
  audience: "administrators" | "reporter";
  at: number;
}

export type NoticeFailure = ClaimNoticeFailure | ModerationNoticeFailure | ReportNoticeFailure;

export interface AdministratorDigestNews {
  /** Perfis created after `since`; the digest itself keeps only Negócios. */
  profiles: AdvertiserProfileData[];
  ads: DigestAd[];
  noticeFailures: NoticeFailure[];
  /** Every open report, however old: it repeats each day until an administrator decides. */
  openReports: DigestReport[];
}

export interface AdministratorDigest {
  businesses: { id: string; title: string; claimable: boolean }[];
  ads: { id: string; title: string; slug: string }[];
  noticeFailures: NoticeFailure[];
  openReports: DigestReport[];
}

export interface AdministratorDigestStore {
  /** The instant up to which earlier digests already looked. */
  checkedThrough(): Promise<number | undefined>;
  /** May return older records too; the digest applies the exact window. */
  readSince(since: number): Promise<AdministratorDigestNews>;
  saveCheckedThrough(at: number): Promise<void>;
}

export type AdministratorDigestRun = { due: false } | { due: true; businesses: number; ads: number; noticeFailures: number; openReports: number; sent: number; failed: number };

const publishedAt = (ad: DigestAd) => ad.publishedAt ?? ad.createdAt;
const isPublished = (ad: DigestAd) => (ad.publicationState ?? "published") === "published" && !ad.deleting && ad.trashRestoreStatus === undefined;

function digestOf(news: AdministratorDigestNews, internal: ReadonlySet<string>, since: number, through: number): AdministratorDigest {
  const fromOutside = ({ userId }: { userId?: string }) => userId === undefined || !internal.has(userId);
  const inWindow = (at: number) => at > since && at <= through;
  return {
    businesses: news.profiles
      .filter(profile => identityTypeOf(profile) === "business" && !profile.testFixture && profile.trashedAt === undefined && fromOutside(profile) && inWindow(profile.createdAt))
      .map(profile => ({ id: profile.id, title: profile.title, claimable: isClaimableAdvertiserProfile(profile) })),
    ads: news.ads.filter(ad => isPublished(ad) && !ad.testFixture && fromOutside(ad) && inWindow(publishedAt(ad))).map(({ id, title, slug }) => ({ id, title, slug })),
    noticeFailures: news.noticeFailures.filter(failure => inWindow(failure.at)),
    openReports: news.openReports.toSorted((left, right) => left.createdAt - right.createdAt),
  };
}

/**
 * Tells every administrator, once per Macaé day from 8h, what appeared since the last check. A day without news
 * or open reports sends nothing. When every message fails the check stays unsaved, so a later run repeats the same window; without
 * any administrator there is nobody to repeat it for.
 */
export function createAdministratorDigest(dependencies: {
  store: AdministratorDigestStore;
  administratorEmails(): Promise<string[]>;
  /** Accounts whose own publications are no news: administrators, editors and the production journey. */
  internalAccounts(): Promise<ReadonlySet<string>>;
  send(to: string, digest: AdministratorDigest): Promise<void>;
}) {
  const { store } = dependencies;
  return {
    async run(now: number): Promise<AdministratorDigestRun> {
      const today = saoPauloDayAndHour(now);
      if (today.hour < digestHour) return { due: false };
      const checked = await store.checkedThrough();
      if (checked !== undefined && saoPauloDayAndHour(checked).day === today.day) return { due: false };
      const through = now - settlingMs;
      const since = checked ?? through - firstWindowMs;
      const [news, internal] = await Promise.all([store.readSince(since), dependencies.internalAccounts()]);
      const digest = digestOf(news, internal, since, through);
      const counts = { businesses: digest.businesses.length, ads: digest.ads.length, noticeFailures: digest.noticeFailures.length, openReports: digest.openReports.length };
      let sent = 0;
      let failed = 0;
      if (counts.businesses + counts.ads + counts.noticeFailures + counts.openReports > 0) {
        const administrators = await dependencies.administratorEmails();
        const results = await Promise.allSettled(administrators.map(to => dependencies.send(to, digest)));
        sent = results.filter(result => result.status === "fulfilled").length;
        failed = results.length - sent;
        const refusal = results.find(result => result.status === "rejected");
        // The first refusal carries the mail provider's cause, which the maintenance log classifies.
        if (sent === 0 && refusal) throw refusal.reason;
      }
      await store.saveCheckedThrough(through);
      return { due: true, ...counts, sent, failed };
    },
  };
}
