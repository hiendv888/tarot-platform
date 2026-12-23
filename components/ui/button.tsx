// Implements: FR-UI-001, FR-UI-009 — Button/ButtonLink: primary gold (CTA), secondary, ghost; focus ring gold.
import Link from "next/link";
import type { ComponentProps } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost";
export type ButtonSize = "md" | "lg";

export type ButtonStyleProps = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
};

const base =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full font-medium transition-colors " +
  "focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-gold " +
  "disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-gold text-on-gold hover:bg-gold-strong",
  secondary: "border border-line-strong bg-surface text-text hover:bg-surface-raised",
  ghost: "text-text-muted underline-offset-4 hover:text-text hover:underline",
};

const sizes: Record<ButtonSize, string> = {
  md: "px-5 py-2 text-sm",
  lg: "px-7 py-3 text-base",
};

export function buttonClasses({ variant = "primary", size = "md", fullWidth = false, className }: ButtonStyleProps): string {
  return [base, variants[variant], sizes[size], fullWidth ? "w-full" : "", className ?? ""]
    .filter(Boolean)
    .join(" ");
}

export type ButtonProps = ComponentProps<"button"> &
  ButtonStyleProps & {
    /** Khoá nút và báo bận (aria-busy) — dùng khi đang chờ request, chống bấm hai lần. */
    loading?: boolean;
  };

export function Button({
  variant,
  size,
  fullWidth,
  className,
  loading = false,
  disabled,
  type = "button",
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses({ variant, size, fullWidth, className })}
      {...rest}
    >
      {loading ? (
        <span
          aria-hidden="true"
          className="size-4 rounded-full border-2 border-current border-r-transparent motion-safe:animate-spin"
        />
      ) : null}
      {children}
    </button>
  );
}

export type ButtonLinkProps = ComponentProps<typeof Link> & ButtonStyleProps;

/** Liên kết điều hướng có hình dáng nút. Điều hướng luôn là `<a>`, không phải `<button>`. */
export function ButtonLink({ variant, size, fullWidth, className, ...rest }: ButtonLinkProps) {
  return <Link className={buttonClasses({ variant, size, fullWidth, className })} {...rest} />;
}
