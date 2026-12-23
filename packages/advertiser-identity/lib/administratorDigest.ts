import { formatSaoPauloDateTimeInput } from "@tudomacae/civil-time";

/** First hour of the day, in Macaé, the digest may go out. */
const digestHour = 8;
/** What the first digest looks back on, before any other one closed a period. */
const firstPeriodMs = 24 * 60 * 60 * 1000;

export interface NewListing {
  id: string;
  title: string;
  /** Empty for an Advertiser Profile, whose administrative page needs only the id. */
  slug: string;
  ownerId: string | undefined;
  createdAt: number;
}

/** An e-mail that never left; the person it was meant for knows nothing about the decision. */
export interface FailedNotice {
  businessId: string;
  businessTitle: string;
  recipient: "claimant" | "owner" | "administrators";
  at: number;
}

export interface AdministratorDigest {
  profiles: NewListing[];
  ads: NewListing[];
  failedNotices: FailedNotice[];
}

export interface AdministratorDigestStore {
  /** Takes `day` (`YYYY-MM-DD` in Macaé) for one run and returns where the last closed period ended; false when another run already took it. */
  reserveDay(day: string): Promise<{ closedAt: number | undefined } | false>;
  /** Gives `day` back, so a later run tries again over the same period. */
  releaseDay(day: string): Promise<void>;
  /** Ends the period at `closedAt` and drops the failed notices it already reported. */
  close(closedAt: number): Promise<void>;
  /** Every published Advertiser Profile and Ad, and every failed notice since the last closed period. */
  read(): Promise<AdministratorDigest>;
}

/** One e-mail a day tells each administrator what people published since the last digest and which notices failed; a day without news sends nothing. */
export function createAdministratorDigest(dependencies: {
  store: AdministratorDigestStore;
  administratorEmails(): Promise<string[]>;
  /** Accounts whose publications are no news: administrators, editors and automated tests. */
  internalAccounts(): Promise<ReadonlySet<string>>;
  send(to: string, digest: AdministratorDigest): Promise<void>;
}) {
  const { store } = dependencies;

  async function newsBetween(since: number, now: number): Promise<AdministratorDigest> {
    const [all, internal] = await Promise.all([store.read(), dependencies.internalAccounts()]);
    const published = (listings: NewListing[]) => listings
      .filter(({ createdAt, ownerId }) => createdAt > since && createdAt <= now && ownerId !== undefined && !internal.has(ownerId))
      .toSorted((left, right) => right.createdAt - left.createdAt);
    return { profiles: published(all.profiles), ads: published(all.ads), failedNotices: all.failedNotices.filter(({ at }) => at <= now) };
  }

  async function deliver(since: number, now: number) {
    const digest = await newsBetween(since, now);
    const news = digest.profiles.length + digest.ads.length + digest.failedNotices.length;
    if (news === 0) return { news, sent: 0, failed: 0 };
    const administrators = await dependencies.administratorEmails();
    const results = await Promise.allSettled(administrators.map(to => dependencies.send(to, digest)));
    const failed = results.filter(result => result.status === "rejected").length;
    return { news, sent: administrators.length - failed, failed };
  }

  return {
    async sendDue(now: number): Promise<{ news: number; sent: number; failed: number }> {
      const [day, time] = formatSaoPauloDateTimeInput(now).split("T") as [string, string];
      const reserved = Number(time.slice(0, 2)) >= digestHour && await store.reserveDay(day);
      if (!reserved) return { news: 0, sent: 0, failed: 0 };
      try {
        const result = await deliver(reserved.closedAt ?? now - firstPeriodMs, now);
        // News that reached nobody stays in the period, and a later run tries again.
        if (result.news > 0 && result.sent === 0) await store.releaseDay(day);
        else await store.close(now);
        return result;
      }
      catch (error) {
        await store.releaseDay(day);
        throw error;
      }
    },
  };
}
