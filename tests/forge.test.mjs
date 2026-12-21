import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks, createRequire } from "node:module";
import { readFileSync } from "node:fs";

// Native Node TS stripping needs explicit file extensions for local imports.
registerHooks({
  resolve(name, context, next) {
    if (context.parentURL?.includes("/lib/forge/") && name.startsWith("./"))
      return next(name + ".ts", context);
    return next(name, context);
  },
});
const { handle } = await import("../app/lib/forge/http.ts");
const { build } = await import("../app/lib/forge/service.ts");
const { validate, dateIST } = await import("../app/lib/forge/validation.ts");
const owner = "00000000-0000-0000-0000-000000000001";
const other = "00000000-0000-0000-0000-000000000002";
process.env.FORGE_API_KEY = "fixture";
process.env.FORGE_USER_ID = owner;
const empty = { accounts: [], days: [], runs: null, items: [] };
const call = (
  path,
  token = "Bearer fixture",
  method = "GET",
  read = async () => empty,
  allowed = true,
) =>
  handle(
    new Request("https://example.org/" + path, {
      method,
      headers: token ? { authorization: token } : {},
    }),
    path.split("?")[0],
    read,
    async () => allowed,
  );
test("bearer and configured owner only", async () => {
  for (const t of ["", "Bearer wrong", "Basic fixture"])
    assert.equal((await call("stats", t)).status, 401);
  for (const key of ["FORGE_USER_ID", "FORGE_API_KEY"]) {
    const value = process.env[key];
    delete process.env[key];
    assert.equal((await call("stats")).status, 401);
    process.env[key] = value;
  }
  for (const key of ["user_id", "userId", "username", "email"])
    assert.equal((await call("problems?" + key + "=" + other)).status, 400);
  const response = await call("stats", undefined, "GET", async (id) => {
    assert.equal(id, owner);
    return empty;
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  const body = await response.json();
  assert.equal(body.schemaVersion, 1);
  assert.equal(body.summary.totalSolved, null);
});
test("methods, failures, limits and validation", async () => {
  for (const m of ["POST", "DELETE", "PATCH", "PUT", "HEAD", "OPTIONS"])
    assert.equal((await call("stats", undefined, m)).status, 405);
  for (const p of [
    "activity",
    "activity?from=2025-02-29&to=2025-03-01",
    "activity?from=2025-01-01&to=2025-04-01",
    "problems?limit=101",
    "problems?page=0",
    "contests?page=1&page=2",
    "stats?x=1",
    "problems?difficulty=x",
  ])
    assert.equal((await call(p)).status, 400);
  assert.equal(
    (await call("stats", undefined, "GET", undefined, false)).status,
    429,
  );
  const error = await call("stats", undefined, "GET", async () => {
    throw Error("private");
  });
  assert.equal(error.status, 500);
  assert.doesNotMatch(await error.text(), /private/);
});
test("Postgres snapshot and response contracts", async () => {
  const { PGlite } = createRequire(import.meta.url)("@electric-sql/pglite");
  const db = new PGlite();
  await db.exec(`
 create role anon; create role authenticated; create role service_role;
 create table user_platforms(user_id uuid,platform text,handle text,last_synced_at timestamptz);
 create table user_platform_data(user_id uuid,platform text,updated_at timestamptz,solved_count int,easy int,medium int,hard int,rating int,max_rating int);
 create table solved_problems(user_id uuid,platform text,problem_id text,solved_at timestamptz);
 create table problems(platform text,problem_id text,title text,tags text[],difficulty text);
 create table user_contest(user_id uuid,platform text,contest_id text,date timestamptz,rank int,rating int);
 insert into user_platforms values ('${owner}','cses','one',null),('${owner}','leetcode','two',null),('${other}','leetcode','private',null);
 insert into user_platform_data values ('${owner}','cses','2026-12-21',1,null,null,null,0,0),('${owner}','leetcode','2026-12-21',3,2,1,0,1400,1500);
 insert into solved_problems values ('${owner}','cses','CSES1','2026-12-20 18:30Z'),('${owner}','leetcode','LCa','2026-12-20 18:29Z'),('${owner}','leetcode','LCa','2026-12-21'),('${owner}','leetcode','LCb','2026-12-14'),('${owner}','leetcode','LCc','2026-11-21'),('${other}','leetcode','private','2026-12-21');
 insert into problems values ('leetcode','LCa','A','{dp}','easy');
 insert into user_contest values ('${owner}','leetcode','a','2026-12-15',1,1400),('${owner}','leetcode','b','2026-12-21',2,null),('${other}','leetcode','secret','2026-12-21',3,1000);
 `);
  await db.exec(
    readFileSync("supabase/migrations/20261221160000_forge.sql", "utf8"),
  );
  assert.equal(
    (
      await db.query(
        "select has_function_privilege('authenticated','forge_v1(uuid,text,jsonb)','execute') ok",
      )
    ).rows[0].ok,
    false,
  );
  const now = new Date("2026-12-21T05:00Z");
  async function get(resource, query = "") {
    const f = validate(resource, new URLSearchParams(query), dateIST(now));
    const data = (
      await db.query("select forge_v1($1,$2,$3) snapshot", [
        owner,
        resource,
        JSON.stringify(f),
      ])
    ).rows[0].snapshot;
    return build(resource, f, data, now);
  }
  const { summary: s, platforms } = await get("stats");
  assert.deepEqual(
    [
      s.totalSolved,
      s.solvedToday,
      s.solvedYesterday,
      s.solvedLast7Days,
      s.solvedLast30Days,
      s.currentStreak,
      s.longestStreak,
      s.contestsLast7Days,
    ],
    [4, 1, 1, 2, 3, 2, 2, 2],
  );
  assert.equal(platforms[0].rating.current, null);
  assert.equal(s.difficulty.unclassified, 1);
  const { days } = await get("activity", "from=2026-12-19&to=2026-12-21");
  assert.deepEqual(
    days.map((d) => d.totalSolved),
    [0, 1, 1],
  );
  assert.equal(days[2].difficulty.unclassified, 1);
  const page = await get("problems", "limit=1");
  assert.equal(page.hasMore, true);
  assert.equal(page.items[0].problemId, "CSES1");
  assert.equal((await get("problems", "tag=dp")).items[0].date, "2026-12-20");
  assert.equal((await get("problems")).items.length, 4);
  const contests = await get("contests");
  assert.equal(contests.items.length, 2);
  assert.equal(contests.items[0].ratingChange, null);
  await db.exec(
    "update user_platform_data set updated_at='2026-12-20' where platform='cses'",
  );
  assert.equal((await get("stats")).summary.solvedToday, null);
  await db.exec(
    "delete from user_platforms where platform='cses'; update user_platform_data set updated_at='2026-12-21'",
  );
  assert.equal((await get("stats")).summary.currentStreak, 1);
  await db.close();
});
