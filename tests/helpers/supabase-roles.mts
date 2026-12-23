// Implements: NFR-SEC-006 — mô phỏng role API của Supabase cho DB test: tạo anon/authenticated một lần và
// đặt quyền mặc định "GRANT ALL ON TABLES" như Supabase làm, để bảng do migration tạo ra nhận quyền đó và
// migration lock-down phải thu hồi được. Không cấp lại quyền khi role đã tồn tại (tránh làm sai trạng thái).
import { Client } from "pg";

const client = new Client({ connectionString: process.env.ROLE_DB_URL });
await client.connect();
for (const role of ["anon", "authenticated"]) {
  const { rowCount } = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role]);
  if (rowCount) continue;
  await client.query(`CREATE ROLE ${role} NOLOGIN`);
  await client.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
  await client.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO ${role}`);
}
await client.end();
