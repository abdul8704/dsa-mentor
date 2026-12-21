import type { Tables } from "../../../types/db";
import type {
  Stats,
  Activity,
  Problems,
  Contests,
  Problem,
  Contest,
  Platform,
  Difficulty,
  Distribution,
} from "./types";
import { dateIST, shift, type Resource, type Filters } from "./validation";
type Account = { [K in keyof Data]: Data[K] | null } & {
  platform: Platform;
  handle: string;
  last_synced_at: string | null;
  recorded: number;
};
type Data = Pick<
  Tables<"user_platform_data">,
  | "easy"
  | "medium"
  | "hard"
  | "rating"
  | "max_rating"
  | "solved_count"
  | "updated_at"
>;
type Row = {
  platform: Platform;
  day: string;
  difficulty: Difficulty | "contest";
  n: number;
};
export interface Snapshot {
  accounts: Account[];
  days: Row[] | null;
  runs: { currentStreak: number; longestStreak: number } | null;
  items: (Omit<Problem, "url"> | Contest)[] | null;
}
function url(id: string) {
  if (/^LC[\w-]+$/.test(id))
    return "https://leetcode.com/problems/" + id.slice(2) + "/";
  if (/^CSES\d+$/.test(id))
    return "https://cses.fi/problemset/task/" + id.slice(4) + "/";
  const cf = id.match(/^CF(\d+)([A-Z]\d*)$/);
  if (cf)
    return "https://codeforces.com/problemset/problem/" + cf[1] + "/" + cf[2];
  const at = id.match(/^ATC([a-z0-9]+)_[a-z0-9]+$/i);
  return at
    ? "https://atcoder.jp/contests/" + at[1] + "/tasks/" + id.slice(3)
    : null;
}
const sum = (rows: Row[]) => rows.reduce((n, r) => n + r.n, 0);
const empty = (): Distribution => ({
  easy: 0,
  medium: 0,
  hard: 0,
  "very hard": 0,
  unclassified: 0,
});
export function build(
  resource: Resource,
  f: Filters,
  data: Snapshot,
  now: Date,
): Stats | Activity | Problems | Contests {
  const sync = data.accounts.map((a) => ({
    platform: a.platform,
    accountSyncedAt: a.last_synced_at,
    lastSyncedAt: a.updated_at,
    available: a.solved_count != null && !!a.updated_at,
    historyComplete: a.recorded === a.solved_count,
  }));
  const oldest =
    sync.length && sync.every((a) => a.lastSyncedAt)
      ? new Date(
          Math.min(...sync.map((a) => Date.parse(a.lastSyncedAt!))),
        ).toISOString()
      : null;
  const base = {
    schemaVersion: 1,
    source: "algomentor",
    timezone: "Asia/Kolkata",
    generatedAt: now.toISOString(),
    lastSyncedAt: oldest,
    sync,
  } as const;
  if (resource === "problems" || resource === "contests") {
    const { page, limit } = f;
    const items = data.items!.slice(0, limit);
    const meta = { ...base, page, limit, hasMore: data.items!.length > limit };
    if (resource === "contests") return { ...meta, items: items as Contest[] };
    return {
      ...meta,
      items: (items as Omit<Problem, "url">[]).map((p) => ({
        ...p,
        url: url(p.problemId),
      })),
    };
  }
  const rows = data.days!;
  const covered = (a: (typeof sync)[number], day: string) =>
    a.available && dateIST(new Date(a.lastSyncedAt!)) >= day;
  const all = (scope: typeof sync, day: string) =>
    scope.length > 0 &&
    scope.every((a) => a.historyComplete && covered(a, day));
  function contests(scope: typeof sync, from: string, to: string) {
    const rated = scope.filter((a) => a.platform !== "cses");
    return rated.length && rated.every((a) => covered(a, to))
      ? sum(
          rows.filter(
            (r) =>
              r.difficulty === "contest" &&
              r.day >= from &&
              r.day <= to &&
              rated.some((a) => a.platform === r.platform),
          ),
        )
      : null;
  }
  if (resource === "activity") {
    const days: Activity["days"] = [];
    for (let date = f.from; date <= f.to; date = shift(date, 1)) {
      const solves = rows.filter(
        (r) => r.day === date && r.difficulty !== "contest",
      );
      const difficulty = empty();
      for (const r of solves)
        if (r.difficulty !== "contest") difficulty[r.difficulty] += r.n;
      const complete = all(sync, date);
      days.push({
        date,
        totalSolved: complete ? sum(solves) : null,
        difficulty: complete ? difficulty : null,
        contests: contests(sync, date, date),
        platforms: sync.map((a) => ({
          platform: a.platform,
          solved: all([a], date)
            ? sum(solves.filter((r) => r.platform === a.platform))
            : null,
        })),
      });
    }
    return { ...base, days };
  }
  const { today } = f;
  const yesterday = shift(today, -1);
  function counts(accounts: Account[]) {
    const scope = sync.filter((s) =>
      accounts.some((a) => a.platform === s.platform),
    );
    const solves = rows.filter(
      (r) =>
        r.difficulty !== "contest" &&
        scope.some((a) => a.platform === r.platform),
    );
    const count = (from: string, to = today) =>
      all(scope, to)
        ? sum(solves.filter((r) => r.day >= from && r.day <= to))
        : null;
    const totalSolved =
      scope.length && scope.every((a) => a.available)
        ? accounts.reduce((n, a) => n + a.solved_count!, 0)
        : null;
    const d = { easy: 0, medium: 0, hard: 0, unclassified: 0 };
    for (const a of accounts)
      for (const key of ["easy", "medium", "hard"] as const)
        d[key] += a[key] ?? 0;
    d.unclassified = (totalSolved ?? 0) - d.easy - d.medium - d.hard;
    return {
      totalSolved,
      difficulty: totalSolved === null || d.unclassified < 0 ? null : d,
      solvedToday: count(today),
      solvedYesterday: count(yesterday, yesterday),
      solvedLast7Days: count(shift(today, -6)),
      solvedLast30Days: count(f.from),
      contestsLast7Days: contests(scope, shift(today, -6), today),
      contestsLast30Days: contests(scope, f.from, today),
    };
  }
  return {
    ...base,
    summary: {
      ...counts(data.accounts),
      ...(all(sync, today)
        ? data.runs!
        : { currentStreak: null, longestStreak: null }),
    },
    platforms: data.accounts.map((a, i) => ({
      ...sync[i],
      username: a.handle,
      ...counts([a]),
      rating: {
        current: a.platform === "cses" ? null : a.rating || null,
        peak: a.platform === "cses" ? null : a.max_rating || null,
      },
    })),
  };
}
