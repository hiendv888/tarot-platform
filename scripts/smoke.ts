// Implements: FR-OPS-006
// Smoke test sau deploy: `npm run smoke -- <url>`. Kiểm trang public + health, rồi tạo → xem → xoá một reading
// và xoá user smoke. Không gọi luận giải (không tốn token). Exit ≠ 0 khi có bước lỗi.
const base = (process.argv[2] ?? process.env.SMOKE_URL ?? "").replace(/\/$/, "");
if (!base) {
  console.error("smoke: cần URL, ví dụ npm run smoke -- https://tarot-platform-blush.vercel.app");
  process.exit(2);
}

let cookie = "";
let failures = 0;

async function step(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`FAIL ${name}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function call(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (cookie) headers.set("cookie", cookie);
  if (init.body) headers.set("content-type", "application/json");
  headers.set("origin", base);
  const res = await fetch(`${base}${path}`, { ...init, headers, redirect: "manual" });
  const set = res.headers.getSetCookie?.() ?? [];
  const sid = set.map((c) => c.split(";")[0]).find((c) => c.startsWith("tarot_sid="));
  if (sid) cookie = sid;
  return res;
}

function expectStatus(res: Response, ...ok: number[]) {
  if (!ok.includes(res.status)) throw new Error(`HTTP ${res.status}`);
}

async function main() {
  for (const path of ["/", "/cards", "/cards/the-fool", "/about", "/privacy", "/reading/new", "/sitemap.xml", "/robots.txt"]) {
    await step(`GET ${path}`, async () => expectStatus(await call(path), 200));
  }
  await step("GET /api/health", async () => {
    const res = await call("/api/health");
    const body = (await res.json()) as { status: string; db: string; deck: string; ai: string };
    if (res.status !== 200 || body.status !== "ok") throw new Error(`health ${res.status} ${JSON.stringify(body)}`);
    console.log(`     health: db=${body.db} deck=${body.deck} ai=${body.ai}`);
  });
  await step("GET /api/v1/tarot/cards = 78", async () => {
    const body = (await (await call("/api/v1/tarot/cards")).json()) as { cards: unknown[] };
    if (body.cards.length !== 78) throw new Error(`got ${body.cards.length}`);
  });
  let readingId = "";
  await step("POST /api/v1/readings", async () => {
    const res = await call("/api/v1/readings", {
      method: "POST",
      body: JSON.stringify({ question: "Kiểm tra hệ thống sau deploy?", topic: "general", spread_type: "three_cards" }),
    });
    expectStatus(res, 201);
    const body = (await res.json()) as { id: string; cards: unknown[] };
    if (body.cards.length !== 3) throw new Error(`cards ${body.cards.length}`);
    readingId = body.id;
  });
  await step("GET /api/v1/readings/{id}", async () => expectStatus(await call(`/api/v1/readings/${readingId}`), 200));
  await step("DELETE /api/v1/readings/{id}", async () => expectStatus(await call(`/api/v1/readings/${readingId}`, { method: "DELETE" }), 204));
  await step("GET deleted reading = 404", async () => expectStatus(await call(`/api/v1/readings/${readingId}`), 404));
  await step("DELETE /api/v1/users/me (dọn user smoke)", async () => expectStatus(await call("/api/v1/users/me", { method: "DELETE" }), 204));
  console.log(failures ? `smoke: ${failures} bước lỗi` : "smoke: PASS");
  process.exit(failures ? 1 : 0);
}

void main();
