// Implements: FR-UI-001 — khối nội dung trên nền surface.
import type { ComponentProps } from "react";

export type CardProps = ComponentProps<"div"> & {
  /** Thẻ HTML: `section`/`article` khi khối có tiêu đề riêng. */
  as?: "div" | "section" | "article";
};

export function Card({ as: Tag = "div", className, ...rest }: CardProps) {
  return (
    <Tag
      className={["rounded-2xl border border-line bg-surface p-5 text-text sm:p-6", className ?? ""]
        .filter(Boolean)
        .join(" ")}
      {...rest}
    />
  );
}
