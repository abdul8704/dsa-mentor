import { authenticate } from "./auth";
import { build } from "./service";
import { resources, validate, dateIST, type Resource } from "./validation";
import type { Failure } from "./types";
import type { readSnapshot } from "./query";
const headers = { "Cache-Control": "private, no-store" };
function fail(status: number, code: Failure["error"]["code"], message: string) {
  return Response.json(
    { schemaVersion: 1, error: { code, message } } satisfies Failure,
    {
      status,
      headers: {
        ...headers,
        ...(status === 405 ? { Allow: "GET" } : {}),
        ...(status === 401 ? { "WWW-Authenticate": "Bearer" } : {}),
      },
    },
  );
}
export async function handle(
  req: Request,
  name: string,
  read: typeof readSnapshot,
  allowed: () => Promise<boolean>,
) {
  if (req.method !== "GET") return fail(405, "METHOD_NOT_ALLOWED", "Use GET.");
  const user = authenticate(req.headers.get("authorization"));
  if (!user)
    return fail(401, "UNAUTHORIZED", "Invalid integration credentials.");
  const resource = resources.find((r: Resource) => r === name);
  if (!resource) return fail(404, "NOT_FOUND", "Unknown resource.");
  try {
    const now = new Date();
    const filters = validate(
      resource,
      new URL(req.url).searchParams,
      dateIST(now),
    );
    if (!filters)
      return fail(400, "INVALID_QUERY", "Invalid query parameters.");
    if (!(await allowed()))
      return fail(429, "RATE_LIMITED", "Retry next minute.");
    return Response.json(
      build(resource, filters, await read(user, resource, filters), now),
      { headers },
    );
  } catch {
    return fail(500, "INTERNAL_ERROR", "Snapshot unavailable.");
  }
}
