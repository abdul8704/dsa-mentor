import { getServiceRoleClient } from "../supabase/service-client";
import type { Filters, Resource } from "./validation";
import type { Snapshot } from "./service";
export async function readSnapshot(
  userId: string,
  resource: Resource,
  filters: Filters,
): Promise<Snapshot> {
  const { data, error } = await getServiceRoleClient().rpc("forge_v1", {
    owner_id: userId,
    resource,
    filters,
  });
  if (error || !data) throw new Error("Snapshot unavailable");
  return data;
}
