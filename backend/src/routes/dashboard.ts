import { Router } from "express";
import { db } from "../lib/db.js";
import { ah } from "../lib/http.js";
import { can } from "../lib/permissions.js";

export const dashboard = Router();

const DAY = 86_400_000;
const TZ = "Asia/Dubai";
const POSITIVE = ["love", "like"];

/** Share of positive reactions, or null when nobody reacted. */
async function satisfaction(from: Date, to: Date) {
  const groups = await db.feedback.groupBy({ by: ["reaction"], where: { createdAt: { gte: from, lt: to } }, _count: { _all: true } });
  const total = groups.reduce((a, g) => a + g._count._all, 0);
  const good = groups.filter((g) => POSITIVE.includes(g.reaction)).reduce((a, g) => a + g._count._all, 0);
  return { pct: total ? Math.round((good / total) * 100) : null, votes: total };
}

/** YYYY-MM-DD of a date in the store's time zone. */
const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });

dashboard.get("/", can("dashboard.view"), ah(async (_req, res) => {
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * DAY);
  const twoWeeksAgo = new Date(now.getTime() - 14 * DAY);
  const since = new Date(now.getTime() - 30 * DAY);

  const [stores, products, pending, approved, generating, examples, activeModel, convWeek, convPrev, pubWeek, pubPrev, satWeek, satPrev, rows] =
    await Promise.all([
      db.store.count(),
      db.product.count(),
      db.asset.count({ where: { status: "PENDING" } }),
      db.asset.count({ where: { status: "APPROVED" } }),
      db.asset.count({ where: { status: { in: ["QUEUED", "GENERATING"] } } }),
      db.trainingExample.count(),
      db.fineTuneJob.findFirst({ where: { active: true }, select: { fineTunedModel: true } }),
      db.conversation.count({ where: { createdAt: { gte: weekAgo } } }),
      db.conversation.count({ where: { createdAt: { gte: twoWeeksAgo, lt: weekAgo } } }),
      db.asset.count({ where: { status: "APPROVED", publishedAt: { gte: weekAgo } } }),
      db.asset.count({ where: { status: "APPROVED", publishedAt: { gte: twoWeeksAgo, lt: weekAgo } } }),
      satisfaction(weekAgo, now),
      satisfaction(twoWeeksAgo, weekAgo),
      db.$queryRaw<{ d: string; n: number }[]>`
        SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${TZ}, 'YYYY-MM-DD') AS d, count(*)::int AS n
        FROM "Conversation" WHERE "createdAt" >= ${since} GROUP BY 1`,
    ]);

  // One entry per day for the last 30 days, oldest first, zero-filled.
  const counts = new Map(rows.map((r) => [r.d, Number(r.n)]));
  const daily = Array.from({ length: 30 }, (_, i) => {
    const date = dayKey(new Date(now.getTime() - (29 - i) * DAY));
    return { date, count: counts.get(date) ?? 0 };
  });

  res.json({
    stores, products, pending, approved, generating, examples,
    activeModel: activeModel?.fineTunedModel ?? null,
    conversations: { week: convWeek, prevWeek: convPrev },
    published: { total: approved, week: pubWeek, prevWeek: pubPrev },
    satisfaction: { week: satWeek.pct, prevWeek: satPrev.pct, votes: satWeek.votes },
    daily,
  });
}));
