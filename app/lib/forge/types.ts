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
