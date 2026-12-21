# AlgoMentor → FORGE v1

The existing worker writes Supabase. The Next.js route authenticates FORGE independently of browser sessions, validates filters, applies the existing limiter and reads one PostgreSQL snapshot. No judge calls, synchronization triggers, goal writes or public profile settings are involved. FORGE evaluates goals and may cache responses privately.

## Deployment and secrets

1. From the app repository run `npm ci`, `npm run test:forge` (Node 24), `npx tsc --noEmit`, `npm run lint` and `npm run build` with the normal app configuration.
2. Review and apply [the migration](../../supabase/migrations/20261221160000_forge.sql) in the target Supabase SQL editor, staging first. It adds a stable invoker function for database-side first-solve grouping, streaks and bounded history. No table changes or RLS changes. Verify anon and authenticated cannot execute it. Roll back after disabling the API with `drop function public.forge_v1(uuid,text,jsonb);`.
3. In the existing Next.js hosting environment configure server-only FORGE_USER_ID (owner's Supabase Auth UUID) and FORGE_API_KEY (dedicated random 32-byte secret encoded as hex). Retain NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and existing Redis settings. Deploy via the existing Vercel workflow. Missing integration settings fail closed.
4. Put only the matching FORGE_API_KEY in the Cloudflare Worker secret store, e.g. `npx wrangler secret put FORGE_API_KEY` from the receiving Worker project. Keep secrets out of browser code, MCP arguments, URLs, request logs and source control. Rotate both copies together. Remove the AlgoMentor key to revoke.
5. Check unauthenticated 401, then test all four reads and compare handles and totals to the intended dashboard before enabling goals. Use HTTPS and send `Authorization: Bearer <key>`. All responses use private, no-store caching.

## GET requests

With FORGE_API_KEY already in your shell environment, run

```sh
base=https://algomentor.abdul-aziz.dev/api/v1/integrations/forge
curl -fsS -H "Authorization: Bearer $FORGE_API_KEY" "$base/stats"
curl -fsS -H "Authorization: Bearer $FORGE_API_KEY" "$base/activity?from=2026-12-01&to=2026-12-21"
curl -fsS -H "Authorization: Bearer $FORGE_API_KEY" "$base/problems?platform=leetcode&difficulty=medium&tag=dp&page=1&limit=25"
curl -fsS -H "Authorization: Bearer $FORGE_API_KEY" "$base/contests?page=1&limit=25"
```

- **stats** accepts no parameters.
- **activity** requires from and to, up to 90 calendar days inclusive. Use explicit dates for a calendar week.
- **problems** and **contests** accept optional from, to, platform, page (1–9999, default 1), limit (1–100, default 25). Newest first, undated last, ties by platform and ID. Follow hasMore. New syncs can shift offsets between pages. Deduplicate by platform and ID.
- **problems** also accepts difficulty and exact case-sensitive tag (1–80 UTF-16 units, no NUL). URL encode spaces. See types below for enums. Unknown, repeated, blank and identity parameters are rejected.

Example activity response with no connected accounts

```json
{"schemaVersion":1,"source":"algomentor","timezone":"Asia/Kolkata","generatedAt":"2026-12-21T09:00:00.000Z","lastSyncedAt":null,"sync":[],"days":[{"date":"2026-12-21","totalSolved":null,"platforms":[],"difficulty":null,"contests":null}]}
```

Example error

```json
{"schemaVersion":1,"error":{"code":"UNAUTHORIZED","message":"Invalid integration credentials."}}
```

400 INVALID_QUERY, 401 UNAUTHORIZED, 404 NOT_FOUND, 405 METHOD_NOT_ALLOWED, 429 RATE_LIMITED and 500 INTERNAL_ERROR. The existing limiter targets 60 authorized valid requests per fixed minute across endpoints with per-instance fallback when Redis is unavailable. Retry 429 next minute and back off on 500. Never interpret errors or nulls as zero.

## Interpretation and limitations

Dates are real YYYY-MM-DD calendar days (years 1000 onward, through today), inclusive in Asia/Kolkata. Windows end today and start 6 or 29 days earlier. First solve means earliest stored solved_at per connected platform and problem ID across all dates, before filtering. A streak ending yesterday remains current until IST midnight tonight. Dashboard UTC windows, repeat submissions and worker streaks can differ.

Lifetime totals sum user_platform_data.solved_count as on the dashboard. Each judge counts its own problems independently. Matching problems across judges count twice. Lifetime difficulty uses worker easy, medium and hard counts with any remainder unclassified, null for inconsistent totals. Activity uses catalog labels including very hard. Missing labels become unclassified. CSES difficulty is estimated by the worker. URLs are derived for recognized ID formats only.

available indicates a stored total and worker updated_at. lastSyncedAt is that timestamp per platform and the oldest across accounts overall, null if any timestamp is missing. accountSyncedAt is the account link's last_synced_at, which may reflect linking only. historyComplete checks distinct history count against the worker total. It cannot detect every gap or prove a sync succeeded. Missing coverage, mismatches or a snapshot predating the requested end day yield null solve metrics for affected scopes. Today's counts are provisional through the snapshot. Stale lifetime totals and recorded history remain readable. Check freshness before awarding goals. Empty lists mean no stored matches. Disconnected platforms are excluded.

Contests count dated user_contest records using worker event timestamps, sometimes rating-update times. A date-only stored value cannot recover the original instant. Undated rows appear only without date filters. No separate contest name is stored. Previous rating is the preceding stored result on that platform before filtering. Zero rank/rating placeholders and CSES contest metrics are null. LeetCode pending entries can copy prior results without a pending flag. Contest history has no independent completeness marker. Verify provisional results on a later sync.

## Cloudflare Worker backend helper

Call from authenticated FORGE backend code. Keep the origin fixed and reject redirects.

```ts
async function fetchStats(env: { FORGE_API_KEY: string }): Promise<Stats> {
  const response = await fetch("https://algomentor.abdul-aziz.dev/api/v1/integrations/forge/stats", {
    headers: { Authorization: "Bearer " + env.FORGE_API_KEY },
    redirect: "error",
    cache: "no-store"
  })
  if (!response.ok) throw new Error("AlgoMentor HTTP " + response.status)
  const data = await response.json<Stats>()
  if (data.schemaVersion !== 1 || data.source !== "algomentor") throw new Error("Unexpected snapshot")
  return data
}
```

## Response types

[OpenAPI 3.1](forge.openapi.json) · [TypeScript source](../../app/lib/forge/types.ts)

```ts
export type Platform = "leetcode" | "codeforces" | "atcoder" | "cses";
export type Difficulty =
  "easy" | "medium" | "hard" | "very hard" | "unclassified";
export type Distribution = Record<Difficulty, number>;
type Metric = number | null;
export interface Sync {
  platform: Platform;
  lastSyncedAt: string | null;
  accountSyncedAt: string | null;
  available: boolean;
  historyComplete: boolean;
}
interface Base {
  schemaVersion: 1;
  source: "algomentor";
  timezone: "Asia/Kolkata";
  generatedAt: string;
  lastSyncedAt: string | null;
  sync: Sync[];
}
interface Counts {
  totalSolved: Metric;
  solvedToday: Metric;
  solvedYesterday: Metric;
  solvedLast7Days: Metric;
  solvedLast30Days: Metric;
  contestsLast7Days: Metric;
  contestsLast30Days: Metric;
  difficulty: {
    easy: number;
    medium: number;
    hard: number;
    unclassified: number;
  } | null;
}
interface PlatformStats extends Counts, Sync {
  username: string;
  rating: { current: Metric; peak: Metric };
}
export interface Stats extends Base {
  summary: Counts & { currentStreak: Metric; longestStreak: Metric };
  platforms: PlatformStats[];
}
export interface Activity extends Base {
  days: {
    date: string;
    totalSolved: Metric;
    platforms: { platform: Platform; solved: Metric }[];
    difficulty: Distribution | null;
    contests: Metric;
  }[];
}
export interface Problem {
  platform: Platform;
  problemId: string;
  title: string | null;
  url: string | null;
  difficulty: Difficulty;
  tags: string[] | null;
  firstSolvedAt: string;
  date: string;
}
export interface Contest {
  platform: Platform;
  contestId: string;
  date: string | null;
  rank: Metric;
  previousRating: Metric;
  newRating: Metric;
  ratingChange: Metric;
}
interface Page extends Base {
  page: number;
  limit: number;
  hasMore: boolean;
}
export interface Problems extends Page {
  items: Problem[];
}
export interface Contests extends Page {
  items: Contest[];
}
export interface Failure {
  schemaVersion: 1;
  error: {
    code:
      | "INVALID_QUERY"
      | "UNAUTHORIZED"
      | "NOT_FOUND"
      | "METHOD_NOT_ALLOWED"
      | "RATE_LIMITED"
      | "INTERNAL_ERROR";
    message: string;
  };
}
```
