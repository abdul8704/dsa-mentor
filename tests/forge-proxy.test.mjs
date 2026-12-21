// Run against a local production build with fixture Supabase settings.
import test from "node:test";
import assert from "node:assert/strict";

const origin = "http://127.0.0.1:34123";
const prefix = "/api/v1/integrations/forge/";
for (const resource of ["stats", "activity", "problems", "contests"]) {
  test(resource + " uses bearer authentication before query validation", async () => {
    for (const headers of [{}, { Authorization: "Bearer deliberately-invalid" }]) {
      const response = await fetch(origin + prefix + resource + "?userId=other", {
        redirect: "manual",
        headers,
      });
      assert.equal(response.status, 401);
      assert.equal(response.headers.get("www-authenticate"), "Bearer");
      assert.match(response.headers.get("cache-control"), /no-store/);
      assert.equal((await response.json()).error.code, "UNAUTHORIZED");
    }
  });
}
test("session redirects still protect other paths", async () => {
  for (const path of ["/dashboard", prefix + "stats-private"]) {
    const response = await fetch(origin + path, { redirect: "manual" });
    assert.equal(response.status, 307);
    assert.equal(new URL(response.headers.get("location"), origin).pathname, "/auth");
  }
});
