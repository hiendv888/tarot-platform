-- Implements: NFR-SEC-006 (R5, R9)
-- Supabase Data API (PostgREST) cho role anon/authenticated truy cập schema public bằng anon key bán công khai.
-- 1) Bật RLS cho bảng lịch sử migration của Prisma (không có policy = từ chối với anon/authenticated).
-- 2) Thu hồi mọi quyền của anon/authenticated trên public, kể cả quyền mặc định cho object tạo sau này.
-- Prisma kết nối bằng role chủ bảng nên không bị ảnh hưởng. Khối DO bỏ qua khi role không tồn tại
-- (PostgreSQL thường ở local/CI không có role của Supabase).
ALTER TABLE "_prisma_migrations" ENABLE ROW LEVEL SECURITY;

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
