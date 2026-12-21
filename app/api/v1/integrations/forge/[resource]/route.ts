import { handle } from "@/app/lib/forge/http";
import { readSnapshot } from "@/app/lib/forge/query";
import { checkRateLimit } from "@/app/lib/public-api/rate-limit";

export async function GET(
  req: Request,
  context: { params: Promise<{ resource: string }> },
) {
  return handle(
    req,
    (await context.params).resource,
    readSnapshot,
    async () => (await checkRateLimit("integration:forge")).allowed,
  );
}
export {
  GET as HEAD,
  GET as POST,
  GET as PUT,
  GET as DELETE,
  GET as PATCH,
  GET as OPTIONS,
};
