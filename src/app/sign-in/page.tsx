import type { Metadata } from "next";
import { AuthForm } from "@/components/shared/auth-form";
export const metadata: Metadata = { title: "Sign in" };
export default function SignInPage() {
  return (
    <main id="main" className="container auth-page">
      <AuthForm mode="sign-in" />
    </main>
  );
}
