// Implements: FR-UI-001, FR-UI-006 — khung chờ; nhấp nháy chỉ khi không yêu cầu giảm chuyển động.
export type SkeletonProps = { className?: string };

/**
 * Khối giữ chỗ trang trí, ẩn với trình đọc màn hình. Vùng chứa skeleton nên có
 * trạng thái chữ riêng (vd. `aria-busy` + câu "Đang tải…") để người dùng biết đang chờ gì.
 */
export function Skeleton({ className }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={["rounded-lg bg-surface-raised motion-safe:animate-pulse", className ?? ""].filter(Boolean).join(" ")}
    />
  );
}
