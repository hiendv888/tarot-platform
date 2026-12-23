-- Implements: FR-DRAW-010 — trải bài chuyên sâu (INPUT 2026-12-23): mở rộng danh sách spread hợp lệ.
-- Chỉ thay CHECK constraint; không đổi cột. Đặt sau 20261223110000_reading_context_feedback (phiên b9).
ALTER TABLE "readings" DROP CONSTRAINT IF EXISTS "readings_spread_type_check";
ALTER TABLE "readings" ADD CONSTRAINT "readings_spread_type_check" CHECK ("spread_type" IN (
  'one_card', 'three_cards', 'week_ahead',
  'five_cards', 'crossroads', 'untangle', 'relationship', 'celtic_cross'
));
