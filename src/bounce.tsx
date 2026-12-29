// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** The app's one feel: things land a little past where they are going and settle. Under reduced motion they just appear. */

import * as React from "react";
import { m } from "motion/react";

export const BOUNCE = { type: "spring", stiffness: 420, damping: 21 } as const;
export const SOFT = { type: "spring", stiffness: 260, damping: 19 } as const;

/** Pops in, springs to a new place when `at` changes, and shrinks away inside an AnimatePresence. No fade on the way in: glass inside a see-through parent loses its backdrop. */
export function Pop({ at, className, children, ...rest }: { at?: unknown; className?: string; children: React.ReactNode } & Omit<React.ComponentProps<typeof m.div>, "children" | "className">) {
  return (
    <m.div
      layout="position"
      layoutDependency={at}
      className={className}
      initial={{ scale: 0.8, y: 18 }}
      animate={{ scale: 1, y: 0 }}
      exit={{ scale: 0.85, opacity: 0, transition: { duration: 0.13 } }}
      transition={BOUNCE}
      {...rest}
    >
      {children}
    </m.div>
  );
}
