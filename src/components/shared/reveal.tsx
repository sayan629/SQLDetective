"use client";

import { motion, useReducedMotion } from "motion/react";

export function Reveal({
  children,
  entrance = false,
}: {
  children: React.ReactNode;
  entrance?: boolean;
}) {
  const reduced = useReducedMotion();
  const initial = reduced ? false : { opacity: 0, y: 12 };
  return entrance ? (
    <motion.div
      initial={initial}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
    >
      {children}
    </motion.div>
  ) : (
    <motion.div
      initial={initial}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.4 }}
    >
      {children}
    </motion.div>
  );
}
