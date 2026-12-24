import { ArrowLeft } from "lucide-react";
import { ActionLink } from "@/components/ui/action-link";

export default function NotFound() {
  return (
    <main id="main" className="container interior">
      <div className="section-kicker">
        <span /> Error 404
      </div>
      <h1>Page not found</h1>
      <p>This page could not be located.</p>
      <ActionLink href="/">
        <ArrowLeft size={17} aria-hidden="true" /> Back to home
      </ActionLink>
    </main>
  );
}
