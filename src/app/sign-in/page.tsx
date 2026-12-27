import type { Metadata } from "next";
import { AuthForm } from "@/components/shared/auth-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    verified?: string;
  }>;
}) {
  const { error, verified } = await searchParams;

  return (
    <main id="main" className="container auth-page">
      <AuthForm
        mode="sign-in"
        initialError={
          error === "invalid-link"
            ? "The sign-in link is invalid or expired. Please try again."
            : ""
        }
        initialMessage={
          verified === "true"
            ? "Email verified successfully. You can now sign in."
            : error === "confirmation"
              ? "If you've already verified your email, you can sign in. Otherwise, request a new confirmation link."
              : ""
        }
      />
    </main>
  );
}
