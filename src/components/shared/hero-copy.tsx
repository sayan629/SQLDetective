"use client";

import { motion, useReducedMotion } from "motion/react";

const items = {
  hidden: { opacity: 0, y: 12 },
  shown: { opacity: 1, y: 0 },
};

export function HeroCopy({ children }: { children: React.ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      className="hero-copy"
      initial={reduced ? false : "hidden"}
      animate="shown"
      variants={{
        hidden: {},
        shown: { transition: { staggerChildren: 0.08 } },
      }}
    >
      {Array.isArray(children)
        ? children.map((child, index) => (
            <motion.div
              key={index}
              variants={items}
              transition={{ duration: 0.4 }}
            >
              {child}
            </motion.div>
          ))
        : children}
    </motion.div>
  );
}
