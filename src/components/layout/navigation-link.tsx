"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavigationLink({
  href,
  label,
}: {
  href: string;
  label: string;
}) {
  const pathname = usePathname();
  const exact = pathname === href;
  const inSection =
    !href.includes("#") && href !== "/" && pathname.startsWith(href + "/");
  return (
    <Link
      href={href}
      aria-current={exact ? "page" : inSection ? "location" : undefined}
    >
      {label}
    </Link>
  );
}
