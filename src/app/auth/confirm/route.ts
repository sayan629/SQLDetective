import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  if (
    !isSupabaseConfigured() ||
    !tokenHash ||
    !type ||
    !["signup", "recovery", "email"].includes(type)
  )
    return NextResponse.redirect(
      new URL("/sign-in?error=invalid-link", url.origin),
    );
  const { error } = await (
    await createClient()
  ).auth.verifyOtp({ token_hash: tokenHash, type });
  if (error)
    return NextResponse.redirect(
      new URL("/sign-in?error=invalid-link", url.origin),
    );
  return NextResponse.redirect(
    new URL(type === "recovery" ? "/update-password" : "/account", url.origin),
  );
}
