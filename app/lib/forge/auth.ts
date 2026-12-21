import { createHash, timingSafeEqual } from "node:crypto";
const digest = (s: string) => createHash("sha256").update(s).digest();
export function authenticate(header: string | null) {
  const { FORGE_API_KEY: key, FORGE_USER_ID: id } = process.env;
  const token = header?.match(/^Bearer ([^\s,]+)$/i)?.[1];
  if (
    !key ||
    !id ||
    !token ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
      id,
    ) ||
    !timingSafeEqual(digest(key), digest(token))
  )
    return null;
  return id;
}
