export function recoveryRedirectUrl(origin: string): string {
  const callback = new URL("/auth/callback", origin);
  callback.searchParams.set("next", "/update-password");
  return callback.toString();
}
