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
  return (
    <Link href={href} aria-current={pathname === href ? "page" : undefined}>
      {label}
    </Link>
  );
}
