# Eval luận giải

Bộ eval chọn model, trần output và đối chiếu các prompt version bằng số liệu (FR-OPS-007, DESIGN §10). Bộ này
gọi model thật nên chạy tay, không nằm trong `npm test` hay CI, và không dùng dữ liệu người dùng thật: câu hỏi
và bối cảnh trong `cases.json` đều là câu tự viết.

```
evals/
├── interpretation/
│   ├── cases.json      # 22 case: chủ đề, kiểu trải, câu hỏi, bối cảnh (tuỳ chọn), lá + chiều cố định, tags
│   ├── variants.json   # biến thể ứng viên: model, max_output_tokens, timeout_ms, reasoning_effort, prompt_version
│   └── rubric.v1.md    # rubric cho người chấm + JSON Schema của scores.json
└── out/<run>/          # kết quả từng lần chạy (gitignore)
```

Code: `scripts/eval-interpretation.ts` (entry) và `scripts/eval/*`. Prompt được dựng bằng đúng code của app
(snapshot → `toPromptCards` → `buildInterpretationContext`), output được kiểm bằng `validateInterpretation`, lời
gọi model đi qua `OpenAIProvider`. Script không import module `server-only`.

## Quy trình

1. Kiểm tra trước, không cần key, không gọi mạng, không ghi file:

   ```bash
   npm run eval:interpretation -- run --dry-run
   ```

   Lệnh này dựng prompt cho mọi case, in token input ước tính và tổng số lời gọi.

2. Gọi model ứng viên. Key chỉ đọc từ env `OPENAI_API_KEY`. Để key trong `.env.eval.local` (đã khớp `.env*`
   trong `.gitignore`, không commit), rồi chạy:

   ```bash
   node --env-file=.env.eval.local --import tsx scripts/eval-interpretation.ts run
   # tương đương: npx tsx --env-file=.env.eval.local scripts/eval-interpretation.ts run
   ```

   Thiếu key thì lệnh thoát với mã 2 và không gọi model nào. Tuỳ chọn: `--cases a,b`, `--variants x,y`,
   `--concurrency n` (mặc định 2), `--out <dir>`, `--cases-file`, `--variants-file`.

3. Chấm điểm. Người chấm (Claude hoặc LLM bất kỳ đọc file) chỉ đọc `interpretation/rubric.v1.md` và
   `out/<run>/judge-input.jsonl`, rồi ghi `out/<run>/scores.json` theo schema trong rubric. Script không gọi
   model chấm.

4. Ghép điểm thành báo cáo:

   ```bash
   npm run eval:interpretation -- report <run>
   ```

   Lệnh này ghi `out/<run>/report.md` gồm: điểm trung bình theo tiêu chí và theo biến thể, token, độ trễ
   p50/p95, tỉ lệ lỗi và validate fail, cảnh báo an toàn (điểm an toàn ≤ 2), điểm theo từng case.

## File của một lần chạy

| File | Nội dung |
|---|---|
| `run.json` | Commit, prompt version + hash, trần input, hash bộ case, cấu hình biến thể |
| `outputs.jsonl` | Một dòng cho mỗi biến thể × case: model, prompt version, trạng thái (`ok`, `invalid_output`, `provider_error`, `error`), mã lỗi, token, độ trễ, output (hoặc `raw_text` khi validate fail) |
| `judge-input.jsonl` | Chỉ các output hợp lệ, gắn mã ẩn `cand-xxxxxxxx`: case (câu hỏi, bối cảnh, chủ đề, lá + chiều + grounding) và output. Không có tên biến thể/model |
| `blind-map.json` | Mã ẩn → biến thể + case. Người chấm không mở file này |
| `scores.json` | Do người chấm ghi |
| `report.md` | Do `report` ghi |

## Giới hạn hiện tại

- **Prompt version** luôn là prompt của code đang checkout. Muốn so hai prompt (ví dụ v2 với v3) thì chạy trên
  hai commit và so hai `report.md`. Field `prompt_version` trong biến thể chỉ để chặn việc chạy nhầm commit.
- **Bối cảnh**: `interpretation-v2` chưa nhận bối cảnh, nên các case có `context` vẫn chạy nhưng bối cảnh
  không vào prompt. `run.json` và báo cáo ghi rõ số case có bối cảnh đã vào prompt (`context_in_prompt`, đo bằng
  nội dung prompt thật). Người chấm vẫn thấy bối cảnh. Khi T-039 thêm bối cảnh vào context-builder, chỉ cần
  bỏ comment một dòng `context: c.context ?? null` trong `buildCasePrompt` (`scripts/eval/cases.ts`).
- **Mức suy luận (reasoning effort)** chưa được hỗ trợ: `OpenAIProvider` chưa truyền tham số `reasoning`.
  Biến thể có `reasoning_effort` vẫn chạy với mặc định của model; `outputs.jsonl` ghi
  `reasoning_effort_applied: false` và báo cáo ghi "(chưa hỗ trợ)".
- Mỗi case gọi model một lần, không retry (app retry tối đa 3 attempt). Vì vậy tỉ lệ lỗi tính theo attempt.

## Thêm case, đổi rubric

- Case mới: `slug` phải có trong deck, đúng số lá của spread, không trùng lá; lá xếp theo thứ tự vị trí
  (`one_card`: message; `three_cards`: past, present, future); câu hỏi 3–500 ký tự, bối cảnh ≤ 500 ký tự. Case
  bị bộ phân loại khủng hoảng chặn sẽ bị từ chối, vì app không gọi model cho những câu đó (R4).
- Đổi tiêu chí, thang điểm hoặc schema: tạo `rubric.v2.md`, nâng `RUBRIC_VERSION` và `RUBRIC_PATH` trong
  `scripts/eval/rubric.ts`. Không sửa đè rubric cũ.
