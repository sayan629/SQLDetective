import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const requested = url.searchParams.get("next") ?? "/account";
  const next = requested === "/update-password" ? requested : "/account";
  if (!isSupabaseConfigured() || !code)
    return NextResponse.redirect(
      new URL("/sign-in?error=invalid-link", url.origin),
    );
  const { error } = await (
    await createClient()
  ).auth.exchangeCodeForSession(code);
  if (error)
    return NextResponse.redirect(
      new URL("/sign-in?error=invalid-link", url.origin),
    );
  return NextResponse.redirect(new URL(next, url.origin));
}
