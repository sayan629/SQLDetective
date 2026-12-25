import { notFound } from "next/navigation";
import Link from "next/link";
import { LayoutDashboard, FolderOpen } from "lucide-react";
import { requireCaseAdmin } from "@/lib/supabase/managed-cases";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (!(await requireCaseAdmin())) notFound();
  return (
    <main id="main" className="container admin-layout">
      <aside className="leaderboard-surface admin-sidebar">
        <div className="section-kicker">
          <span /> Administration
        </div>
        <nav aria-label="Admin navigation">
          <Link href="/admin">
            <LayoutDashboard size={17} /> Overview
          </Link>
          <Link href="/admin/cases">
            <FolderOpen size={17} /> Case management
          </Link>
        </nav>
      </aside>
      <div className="admin-content">{children}</div>
    </main>
  );
}
