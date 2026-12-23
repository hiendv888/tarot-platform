# tests/

| Thư mục | Project Vitest | Ghi chú |
|---|---|---|
| `unit/` | `unit` | offline, không DB, không mạng |
| `integration/` | `integration` | PostgreSQL thật (`TEST_DATABASE_URL`), chạy tuần tự |
| `golden/` | `golden` | fixture `golden/<capability>/<case>/{input,llm-response,expected,meta}.json`, fake LLM |
| `e2e/` | Playwright | luồng trình duyệt với `AI_PROVIDER=fake` |
| `helpers/` | — | tiện ích dùng chung |

Golden fixture: `expected.json` viết từ FR trong `specs/FUNCTIONAL.md`, không chép từ output của code.
Không gọi LLM thật ở bất kỳ test nào.
