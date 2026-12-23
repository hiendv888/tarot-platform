-- Implements: FR-READ-020, FR-ANA-003 (R4, R5, R9) — DESIGN §10 Delta 2026-12-23.
-- 1) readings.context: bối cảnh tuỳ chọn người dùng nhập, cùng mức nhạy cảm với question (không log, chỉ owner
--    xem, xoá theo cascade sẵn có của readings). Cột nullable không default: chỉ đổi metadata, không rewrite bảng.
-- 2) reading_feedback: một đánh giá 👍/👎 (rating -1/1) mỗi reading, kèm prompt_version + model của reading;
--    không lưu nội dung. Xoá reading hoặc xoá user xoá luôn đánh giá (ON DELETE CASCADE). Bảng tạo sẵn cho T-041.
-- 3) Bảng mới bật RLS, không policy, và thu hồi quyền anon/authenticated như migration lock-down (NFR-SEC-006).

-- AlterTable
ALTER TABLE "readings" ADD COLUMN     "context" TEXT;

-- CreateTable
CREATE TABLE "reading_feedback" (
    "id" UUID NOT NULL,
    "reading_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "rating" SMALLINT NOT NULL,
    "prompt_version" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reading_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "reading_feedback_reading_id_key" ON "reading_feedback"("reading_id");

-- CreateIndex
CREATE INDEX "reading_feedback_user_id_idx" ON "reading_feedback"("user_id");

-- AddForeignKey
ALTER TABLE "reading_feedback" ADD CONSTRAINT "reading_feedback_reading_id_fkey" FOREIGN KEY ("reading_id") REFERENCES "readings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reading_feedback" ADD CONSTRAINT "reading_feedback_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CHECK (Prisma không biểu diễn được)
ALTER TABLE "reading_feedback" ADD CONSTRAINT "reading_feedback_rating_check" CHECK ("rating" IN (-1, 1));

-- Row Level Security: bật, không policy ⇒ anon/authenticated bị từ chối; Prisma (role chủ bảng) không ảnh hưởng.
ALTER TABLE "reading_feedback" ENABLE ROW LEVEL SECURITY;

-- Lặp khối lock-down: thu hồi mọi quyền của anon/authenticated trên public (gồm bảng vừa tạo) và quyền mặc định.
-- Bỏ qua khi role không tồn tại (PostgreSQL thường ở local/CI không có role của Supabase).
DO $$
DECLARE
  api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', api_role);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', api_role);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', api_role);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', api_role);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', api_role);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', api_role);
    END IF;
  END LOOP;
END $$;
