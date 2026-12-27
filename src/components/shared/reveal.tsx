"use client";

import { motion, useReducedMotion } from "motion/react";
import { motionEase, motionTiming } from "@/components/shared/motion-presets";

export function Reveal({
  children,
  entrance = false,
}: {
  children: React.ReactNode;
  entrance?: boolean;
}) {
  const reduced = useReducedMotion();
  const initial = reduced ? false : { opacity: 0.75, y: 6 };
  return entrance ? (
    <motion.div
      initial={initial}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: reduced ? 0 : motionTiming.reveal,
        ease: motionEase,
      }}
    >
      {children}
    </motion.div>
  ) : (
    <motion.div
      initial={initial}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{
        duration: reduced ? 0 : motionTiming.reveal,
        ease: motionEase,
      }}
    >
      {children}
    </motion.div>
  );
}
