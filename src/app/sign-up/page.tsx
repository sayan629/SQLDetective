import type { Metadata } from "next";
import { AuthForm } from "@/components/shared/auth-form";
export const metadata: Metadata = { title: "Create account" };
export default function SignUpPage() {
  return (
    <main id="main" className="container auth-page">
      <AuthForm mode="sign-up" />
    </main>
  );
}
