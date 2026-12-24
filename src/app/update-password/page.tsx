import type { Metadata } from "next";
import { UpdatePasswordForm } from "@/components/shared/update-password-form";
export const metadata: Metadata = { title: "Choose a new password" };
export default function UpdatePasswordPage() {
  return (
    <main id="main" className="container auth-page">
      <UpdatePasswordForm />
    </main>
  );
}
