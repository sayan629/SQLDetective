import type { Metadata } from "next";
import { AuthForm } from "@/components/shared/auth-form";
export const metadata: Metadata = { title: "Reset password" };
export default function ResetPasswordPage() {
  return (
    <main id="main" className="container auth-page">
      <AuthForm mode="reset" />
    </main>
  );
}
