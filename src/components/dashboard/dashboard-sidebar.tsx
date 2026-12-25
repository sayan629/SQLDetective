import Link from "next/link";
import {
  BadgeCheck,
  BookOpen,
  CircleCheck,
  Compass,
  House,
  LayoutDashboard,
  Target,
  Trophy,
} from "lucide-react";

const items = [
  { label: "Overview", href: "/dashboard", icon: LayoutDashboard },
  { label: "Available cases", href: "/cases", icon: Compass },
  { label: "Continue", href: "#continue", icon: BookOpen },
  { label: "Completed", href: "#completed", icon: CircleCheck },
  { label: "Daily challenge", href: "#daily-challenge", icon: Target },
  { label: "Achievements", href: "#achievements", icon: Trophy },
  { label: "Leaderboard", href: "/leaderboard", icon: Trophy },
] as const;

export function DashboardSidebar() {
  return (
    <aside
      className="dashboard-sidebar"
      aria-label="Detective dashboard navigation"
    >
      <div className="sidebar-heading">
        <BadgeCheck size={16} aria-hidden="true" /> Detective workspace
      </div>
      <nav aria-label="Dashboard sections" className="dashboard-nav">
        {items.map(({ label, href, icon: Icon }, index) => (
          <Link
            className={index === 0 ? "active" : undefined}
            key={href}
            href={href}
            aria-current={index === 0 ? "page" : undefined}
          >
            <Icon size={17} aria-hidden="true" />
            {label}
          </Link>
        ))}
      </nav>
      <Link className="sidebar-home" href="/">
        <House size={16} aria-hidden="true" /> Back to home
      </Link>
    </aside>
  );
}
