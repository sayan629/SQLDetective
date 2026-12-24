import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { authRedirectUrl } from "@/lib/supabase/auth-redirect";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const requested = url.searchParams.get("next") ?? "/account";
  const next = requested === "/update-password" ? requested : "/account";
  if (!isSupabaseConfigured() || !code)
    return NextResponse.redirect(
      authRedirectUrl(request, "/sign-in?error=invalid-link"),
    );
  const { error } = await (
    await createClient()
  ).auth.exchangeCodeForSession(code);
  if (error)
    return NextResponse.redirect(
      authRedirectUrl(request, "/sign-in?error=invalid-link"),
    );
  return NextResponse.redirect(authRedirectUrl(request, next));
}
