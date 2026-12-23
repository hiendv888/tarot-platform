// Implements: FR-UI-001 — thông báo trạng thái/lỗi; lỗi dùng role=alert để trình đọc màn hình đọc ngay.
import type { ComponentProps, ReactNode } from "react";

export type AlertVariant = "info" | "success" | "warning" | "error";

export type AlertProps = Omit<ComponentProps<"div">, "title"> & {
  variant?: AlertVariant;
  title?: ReactNode;
};

const styles: Record<AlertVariant, string> = {
  info: "border-crystal/50 bg-surface",
  success: "border-success/60 bg-surface",
  warning: "border-gold/70 bg-surface",
  error: "border-danger/70 bg-surface",
};

const titleColor: Record<AlertVariant, string> = {
  info: "text-crystal",
  success: "text-success",
  warning: "text-gold",
  error: "text-danger",
};

export function Alert({ variant = "info", title, className, children, role, ...rest }: AlertProps) {
  return (
    <div
      role={role ?? (variant === "error" ? "alert" : "status")}
      className={["rounded-xl border-l-4 border p-4 text-sm text-text", styles[variant], className ?? ""]
        .filter(Boolean)
        .join(" ")}
      {...rest}
    >
      {title ? <p className={`mb-1 font-semibold ${titleColor[variant]}`}>{title}</p> : null}
      <div className="text-text">{children}</div>
    </div>
  );
}
