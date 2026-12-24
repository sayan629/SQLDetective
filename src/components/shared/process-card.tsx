"use client";

import { motion, useReducedMotion } from "motion/react";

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
      transition={{ duration: 0.42, delay: reduced ? 0 : index * 0.09 }}
      whileHover={reduced ? undefined : { y: -5 }}
    >
      {children}
      <span className="step-cue" aria-hidden="true">
        ↗
      </span>
    </motion.article>
  );
}
