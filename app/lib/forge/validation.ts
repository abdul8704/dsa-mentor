export const resources = ["stats", "activity", "problems", "contests"] as const;
export type Resource = (typeof resources)[number];
export const dateIST = (now: Date) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(now);
export const shift = (day: string, n: number) =>
  new Date(Date.parse(day) + 86400000 * n).toISOString().slice(0, 10);

export function validate(
  resource: Resource,
  q: URLSearchParams,
  today: string,
) {
  const allowed =
    resource === "stats"
      ? []
      : resource === "activity"
        ? ["from", "to"]
        : [
            "from",
            "to",
            "platform",
            "page",
            "limit",
            ...(resource === "problems" ? ["difficulty", "tag"] : []),
          ];
  for (const [key, value] of q)
    if (!allowed.includes(key) || q.getAll(key).length !== 1 || !value.trim())
      return null;
  const {
    from,
    to,
    platform,
    difficulty,
    tag,
    page = "1",
    limit = "25",
  } = Object.fromEntries(q);
  for (const day of [from, to])
    if (
      day &&
      (!/^[1-9]\d{3}-\d\d-\d\d$/.test(day) ||
        !Number.isFinite(Date.parse(day)) ||
        shift(day, 0) !== day ||
        day > today)
    )
      return null;
  if (from && to && from > to) return null;
  if (
    resource === "activity" &&
    (!from || !to || Date.parse(to) - Date.parse(from) >= 90 * 86400000)
  )
    return null;
  if (
    platform &&
    !["leetcode", "codeforces", "atcoder", "cses"].includes(platform)
  )
    return null;
  if (
    difficulty &&
    !["easy", "medium", "hard", "very hard", "unclassified"].includes(
      difficulty,
    )
  )
    return null;
  if (tag && (tag.length > 80 || tag.includes("\0"))) return null;
  if (!/^[1-9]\d{0,3}$/.test(page) || !/^(?:[1-9]\d?|100)$/.test(limit))
    return null;
  return {
    today,
    from: resource === "stats" ? shift(today, -29) : from,
    to: resource === "stats" ? today : to,
    platform,
    difficulty,
    tag,
    page: +page,
    limit: +limit,
    offset: (+page - 1) * +limit,
  };
}
export type Filters = NonNullable<ReturnType<typeof validate>>;
