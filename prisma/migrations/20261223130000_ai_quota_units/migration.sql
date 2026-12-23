-- Implements: FR-READ-016, FR-READ-022 (R6) — quota AI có trọng số theo số lá (review fix T-046, 2026-12-23).
-- ai_requests.quota_units: số lượt quota một attempt chiếm. Attempt luận giải spread 7–10 lá = 2 (trần token/attempt
-- khoảng gấp đôi spread nhanh), còn lại 1. Quota user và trần ngày toàn hệ thống đếm SUM(quota_units) thay cho COUNT(*).
-- Dòng cũ nhận default 1 — đúng với mọi dòng đã ghi trước đây (spread 1–3 lá và follow-up).
--
-- Khoá: Prisma chạy từng câu lệnh của script này như transaction riêng (đã kiểm: câu trước vẫn commit khi câu sau
-- lỗi), nên tách CHECK thành NOT VALID + VALIDATE thật sự rút ngắn ACCESS EXCLUSIVE — VALIDATE quét bảng chỉ với
-- SHARE UPDATE EXCLUSIVE (đọc/ghi vẫn chạy). ADD COLUMN có DEFAULT hằng là thay đổi metadata trên PG ≥ 11, không
-- rewrite bảng. lock_timeout giới hạn thời gian chờ khoá để migration không xếp hàng chặn mọi truy vấn sau nó;
-- hết hạn thì migration lỗi, chạy lại an toàn vì các câu lệnh đều idempotent.
-- Quyền: cột mới không mang quyền cột nào; quyền bảng của anon/authenticated đã thu hồi ở
-- 20261223060000_lock_down_supabase_api và RLS của ai_requests vẫn bật — không cần lặp khối lock-down.
SET lock_timeout = '5s';

ALTER TABLE "ai_requests" ADD COLUMN IF NOT EXISTS "quota_units" SMALLINT NOT NULL DEFAULT 1;

ALTER TABLE "ai_requests" DROP CONSTRAINT IF EXISTS "ai_requests_quota_units_check";
ALTER TABLE "ai_requests" ADD CONSTRAINT "ai_requests_quota_units_check" CHECK ("quota_units" BETWEEN 1 AND 4) NOT VALID;
ALTER TABLE "ai_requests" VALIDATE CONSTRAINT "ai_requests_quota_units_check";

RESET lock_timeout;
