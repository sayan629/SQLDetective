import type { NextRequest } from "next/server";

export function authRedirectUrl(request: NextRequest, path: string): URL {
  const origin = new URL(request.url);
  const host = request.headers.get("host");
  if (host) origin.host = host;
  return new URL(path, origin.origin);
}
