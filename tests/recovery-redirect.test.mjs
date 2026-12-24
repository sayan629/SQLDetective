import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { recoveryRedirectUrl } from "../src/lib/supabase/recovery-url.ts";

test("LAN recovery sends the LAN callback to Supabase", async () => {
  let requestedUrl;
  const supabase = createClient("https://example.supabase.co", "test-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input) => {
        requestedUrl = new URL(input instanceof Request ? input.url : input);
        return Response.json({});
      },
    },
  });
  const { error } = await supabase.auth.resetPasswordForEmail(
    "test@example.invalid",
    { redirectTo: recoveryRedirectUrl("http://192.168.1.33:3000") },
  );
  assert.equal(error, null);
  assert.equal(requestedUrl.pathname, "/auth/v1/recover");
  const redirect = new URL(requestedUrl.searchParams.get("redirect_to"));
  assert.equal(redirect.origin, "http://192.168.1.33:3000");
  assert.equal(redirect.pathname, "/auth/callback");
  assert.equal(redirect.searchParams.get("next"), "/update-password");
  assert.ok(!redirect.href.includes("localhost"));
});
