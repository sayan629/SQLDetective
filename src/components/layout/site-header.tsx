"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { BrandMark } from "@/components/ui/brand-mark";
import { navigation } from "@/config/navigation";
import { AuthNav } from "@/components/layout/auth-nav";
import { NavigationLink } from "@/components/layout/navigation-link";

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const desktop = window.matchMedia("(min-width: 1101px)");
    const closeOnDesktop = () => {
      if (desktop.matches) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        toggleRef.current?.focus();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !headerRef.current?.contains(event.target)
      )
        setOpen(false);
    };
    const closeOnHistory = () => setOpen(false);
    desktop.addEventListener("change", closeOnDesktop);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("popstate", closeOnHistory);
    return () => {
      desktop.removeEventListener("change", closeOnDesktop);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("popstate", closeOnHistory);
    };
  }, [open]);

  return (
    <header
      ref={headerRef}
      className={"site-header" + (open ? " header-menu-open" : "")}
      onBlur={(event) => {
        if (
          open &&
          event.relatedTarget instanceof Node &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          setOpen(false);
      }}
    >
      <div className="container header-inner">
        <Link
          href="/"
          className="brand"
          aria-label="SQL Detective home"
          onClick={() => setOpen(false)}
        >
          <BrandMark />
          <span>
            SQL <span className="brand-light">Detective</span>
          </span>
        </Link>
        <button
          ref={toggleRef}
          type="button"
          className="header-menu-toggle"
          aria-label={open ? "Close navigation" : "Open navigation"}
          aria-expanded={open}
          aria-controls="site-navigation"
          onClick={() => setOpen(!open)}
        >
          {open ? (
            <X size={21} aria-hidden="true" />
          ) : (
            <Menu size={21} aria-hidden="true" />
          )}
        </button>
        <nav
          id="site-navigation"
          aria-label="Main navigation"
          className="main-nav"
          onClick={(event) => {
            if (!open || !(event.target instanceof Element)) return;
            const link = event.target.closest("a");
            if (link) {
              setOpen(false);
              if (new URL(link.href).pathname === window.location.pathname)
                requestAnimationFrame(() =>
                  toggleRef.current?.focus({ preventScroll: true }),
                );
            }
          }}
        >
          {navigation
            .filter((item) => item.href !== "/sign-in")
            .map((item) => (
              <NavigationLink
                key={item.href}
                href={item.href}
                label={item.label}
              />
            ))}
          <AuthNav onNavigate={() => setOpen(false)} />
          <Link href="/briefing" className="header-mobile-action">
            Open briefing <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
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
