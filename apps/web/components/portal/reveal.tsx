"use client";

import { BlurFade } from "@repo/ui/components/blur-fade";

export function Reveal({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <BlurFade
      duration={0.4}
      offset={8}
      blur="3px"
      className={`agd-reveal ${className ?? ""}`}
    >
      {children}
    </BlurFade>
  );
}
