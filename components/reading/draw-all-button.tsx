// Implements: FR-UI-015 — nút "Rút ngẫu nhiên tất cả": chọn hộ các lá úp còn thiếu (caller gọi applyPickAll). Hết lá phải
// chọn hoặc bộ chọn đã khoá ⇒ nút báo không dùng được bằng aria-disabled và bỏ qua lần bấm, nhưng vẫn giữ focus (như bộ lá
// úp) để người dùng bàn phím không mất vị trí khi request đang chạy. R1: chỉ là trình diễn, không gửi chỉ số lá lên server.
import { canPickAll, type SelectionState } from "@/components/reading/selection";
import { Button, type ButtonVariant } from "@/components/ui/button";
import { drawAllText as t } from "@/lib/i18n/spreads";

export type DrawAllButtonProps = {
  selection: Pick<SelectionState, "required" | "picks" | "locked">;
  onDrawAll: () => void;
  variant?: ButtonVariant;
  className?: string;
};

export function DrawAllButton({ selection, onDrawAll, variant = "secondary", className }: DrawAllButtonProps) {
  const available = canPickAll(selection);
  return (
    <Button
      variant={variant}
      className={className}
      aria-disabled={available ? undefined : true}
      onClick={() => {
        if (available) onDrawAll();
      }}
    >
      {t.label}
    </Button>
  );
}
