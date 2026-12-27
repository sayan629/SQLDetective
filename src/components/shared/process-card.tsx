"use client";

import { motion, useReducedMotion } from "motion/react";
import { motionEase, motionTiming } from "@/components/shared/motion-presets";

export function ProcessCard({
  children,
  index,
}: {
  children: React.ReactNode;
  index: number;
}) {
  const reduced = useReducedMotion();
  return (
    <motion.article
      className="step-card"
      initial={reduced ? false : { opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{
        duration: reduced ? 0 : motionTiming.reveal,
        ease: motionEase,
        delay: reduced ? 0 : index * motionTiming.stagger,
      }}
      whileHover={reduced ? undefined : { y: -3 }}
    >
      {children}
      <span className="step-cue" aria-hidden="true">
        ↗
      </span>
    </motion.article>
  );
}
