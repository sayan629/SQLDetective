import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { BrandMark } from "@/components/ui/brand-mark";
import { navigation } from "@/config/navigation";
import { AuthNav } from "@/components/layout/auth-nav";

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="container header-inner">
        <Link href="/" className="brand" aria-label="SQL Detective home">
          <BrandMark />
          <span>
            SQL <span className="brand-light">Detective</span>
          </span>
        </Link>
        <nav aria-label="Main navigation" className="main-nav">
          {navigation
            .filter((item) => item.href !== "/sign-in")
            .map((item) => (
              <Link key={item.href} href={item.href}>
                {item.label}
              </Link>
            ))}
          <AuthNav />
        </nav>
        <Link
          href="/briefing"
          className="button button-small button-outline header-action"
        >
          Open briefing <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </header>
  );
}
