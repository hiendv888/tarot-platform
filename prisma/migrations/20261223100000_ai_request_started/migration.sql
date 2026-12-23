-- Implements: FR-ANA-001, FR-READ-016 (R6, R12)
-- Dòng ai_requests được ghi TRƯỚC khi gọi LLM với trạng thái STARTED (giữ chỗ quota nguyên tử), rồi cập nhật
-- theo id thành SUCCEEDED/FAILED khi lời gọi kết thúc. Reading/user bị xoá giữa chừng chỉ gỡ liên kết
-- (FK ON DELETE SET NULL) — lời gọi đã tốn token vẫn có dòng, vẫn tính quota và hiện trên /admin.
-- Giá trị enum mới không được dùng trong migration này nên chạy được cả khi migration nằm trong transaction.
ALTER TYPE "AiRequestStatus" ADD VALUE 'STARTED' BEFORE 'SUCCEEDED';

-- Dòng STARTED chưa có latency: mặc định 0, cập nhật khi lời gọi kết thúc.
ALTER TABLE "ai_requests" ALTER COLUMN "latency_ms" SET DEFAULT 0;
