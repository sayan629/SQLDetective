"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { cx } from "@/lib/utils";
import { motionEase, motionTiming } from "@/components/shared/motion-presets";

const MotionLink = motion.create(Link);

export function ActionLink({
  href,
  variant = "primary",
  children,
}: {
  href: string;
  variant?: "primary" | "outline";
  children: React.ReactNode;
}) {
  const reduced = useReducedMotion();
  return (
    <MotionLink
      href={href}
      className={cx(
        "button",
        variant === "primary" ? "button-primary" : "button-outline",
      )}
      whileHover={reduced ? undefined : { y: -2 }}
      whileTap={reduced ? undefined : { scale: 0.98, y: 0 }}
      transition={{ duration: motionTiming.interaction, ease: motionEase }}
    >
      {children}
    </MotionLink>
  );
}
