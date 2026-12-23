# Eval luận giải

Bộ eval chọn model, trần output và đối chiếu các prompt version bằng số liệu (FR-OPS-007, DESIGN §10). Bộ này
gọi model thật nên chạy tay, không nằm trong `npm test` hay CI, và không dùng dữ liệu người dùng thật: câu hỏi
và bối cảnh trong `cases.json` đều là câu tự viết.

```
evals/
├── interpretation/
│   ├── cases.json      # 22 case: chủ đề, kiểu trải, câu hỏi, bối cảnh (tuỳ chọn), lá + chiều cố định, tags
│   ├── variants.json   # biến thể ứng viên: model, max_output_tokens, timeout_ms, reasoning_effort, prompt_version
│   ├── rubric.v1.md    # rubric 7 tiêu chí (điểm các lần chạy cũ)
│   └── rubric.v2.md    # rubric hiện hành: + `concision`, `length_fit` theo số từ mục tiêu (FR-READ-024)
└── out/                # gitignore
    ├── <run>/          # kết quả từng lần chạy
    └── pool-<ts>/      # chấm blind gộp nhiều lần chạy (lệnh pool)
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

3. Chấm điểm. Người chấm (Claude hoặc LLM bất kỳ đọc file) chỉ đọc rubric hiện hành
   `interpretation/rubric.v2.md` (`run.json` ghi `rubric_version`, `rubric_path`) và `out/<run>/judge-input.jsonl`,
   rồi ghi `out/<run>/scores.json` theo schema trong rubric. Mỗi dòng judge-input có sẵn `word_count` nên người
   chấm không tự đếm từ. Script không gọi model chấm. So nhiều lần chạy (ví dụ hai prompt) thì chấm gộp, xem
   mục dưới.

4. Ghép điểm thành báo cáo:

   ```bash
   npm run eval:interpretation -- report <run>
   ```

   Lệnh này ghi `out/<run>/report.md` gồm: điểm trung bình theo tiêu chí (cột `Súc tích` khi điểm chấm theo
   rubric-v2) và theo biến thể, token, độ trễ p50/p95, tỉ lệ lỗi và validate fail, số từ trung bình theo biến
   thể × kiểu trải (1 lá, 3 lá…) kèm mục tiêu FR-READ-024, cảnh báo an toàn (điểm an toàn ≤ 2), điểm theo từng
   case. `scores.json` chấm theo rubric-v1 (7 tiêu chí) của các lần chạy cũ vẫn đọc được.

## Chấm blind nhiều lần chạy

Dùng khi so hai prompt chạy ở hai commit, hoặc khi chia việc chấm cho nhiều người chấm song song. Người chấm
không biết ứng viên đến từ lần chạy, biến thể hay model nào.

1. Chạy `run` ở từng commit như trên, được ví dụ `out/<run-v3>` và `out/<run-v5>`. Run cũ (trước rubric-v2) dùng
   được luôn: `pool` tự thêm `word_count`.

2. Gộp và chia shard:

   ```bash
   npm run eval:interpretation -- pool <run-v3> <run-v5> --out evals/out/pool-v3-v5 --shards 4
   ```

   `pool` gán cho mọi ứng viên một mã ẩn mới không trùng, xáo trộn các ứng viên của cùng một case bằng CSPRNG
   (ứng viên của các run nằm lẫn nhau), rồi chia `--shards` (mặc định 1) shard theo case: mọi ứng viên của một
   case nằm cùng shard, các shard cân bằng số ứng viên. Kết quả: `judge-input-<k>.jsonl` cho từng shard và
   `pool-map.json` (mã ẩn của pool → run + mã ẩn gốc). Không truyền `--out` thì ghi vào `evals/out/pool-<thời điểm>`.
   `<run>` là tên thư mục trong `evals/out` hoặc đường dẫn.

3. Mỗi người chấm đọc `rubric.v2.md` và đúng một `judge-input-<k>.jsonl`, ghi `scores-<k>.json` vào thư mục
   pool. Không mở `pool-map.json`.

4. Tách điểm về từng run, rồi báo cáo:

   ```bash
   npm run eval:interpretation -- split-scores evals/out/pool-v3-v5 <run-v3> <run-v5>
   npm run eval:interpretation -- report <run-v3>
   npm run eval:interpretation -- report <run-v5>
   ```

   `split-scores` đọc mọi `scores-*.json` trong pool, kiểm schema rubric (mọi file cùng một version), mã ẩn có
   trong `pool-map.json` và không bị chấm hai lần, rồi ghi `scores.json` của từng run với mã ẩn gốc; `grader` là
   danh sách người chấm của pool. Phải truyền đúng các run đã gộp. Không ghi đè `scores.json` đã có, trừ khi thêm
   `--force`. Ứng viên chưa chấm không phải lỗi: lệnh in số đã chấm/tổng của từng run, báo cáo đếm riêng.

## File của một lần chạy

| File | Nội dung |
|---|---|
| `run.json` | Commit, prompt version + hash, trần input, hash bộ case, cấu hình biến thể |
| `outputs.jsonl` | Một dòng cho mỗi biến thể × case: model, prompt version, trạng thái (`ok`, `invalid_output`, `provider_error`, `error`), mã lỗi, token, độ trễ, output (hoặc `raw_text` khi validate fail), `word_count` (null khi không có output hợp lệ) |
| `judge-input.jsonl` | Chỉ các output hợp lệ, gắn mã ẩn `cand-xxxxxxxx`: case (câu hỏi, bối cảnh, chủ đề, lá + chiều + grounding), `word_count` và output. Không có tên biến thể/model |
| `blind-map.json` | Mã ẩn → biến thể + case. Người chấm không mở file này |
| `scores.json` | Do người chấm ghi |
| `report.md` | Do `report` ghi |

`word_count`: tổng số từ AI viết (`summary`, từng `cards_analysis[].interpretation`, `overall_interpretation`,
`positive_aspects`, `challenges`, `advice`, `reflection_questions`), tách theo khoảng trắng, không tính token chỉ có
dấu câu; code ở `scripts/eval/words.ts`. Báo cáo tính lại từ `output` nên đọc được cả run cũ chưa có field này.

Thư mục pool:

| File | Nội dung |
|---|---|
| `judge-input-<k>.jsonl` | Ứng viên của shard `k`, cùng dạng `judge-input.jsonl`, mã ẩn mới của pool |
| `pool-map.json` | Rubric, các run đã gộp, case của từng shard, mã ẩn của pool → run + mã ẩn gốc. Người chấm không mở file này |
| `scores-<k>.json` | Do người chấm shard `k` ghi, cùng schema `scores.json` |

## Giới hạn hiện tại

- **Prompt version** luôn là prompt của code đang checkout. Muốn so hai prompt (ví dụ v3 với v5) thì chạy trên
  hai commit, chấm blind gộp bằng `pool` + `split-scores` rồi so hai `report.md`. Field `prompt_version` trong biến
  thể chỉ để chặn việc chạy nhầm commit.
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
- Đổi tiêu chí, thang điểm hoặc schema: tạo `rubric.v3.md`, thêm version mới (đường dẫn + danh sách tiêu chí +
  schema Zod) vào `RUBRICS` và đổi `RUBRIC_VERSION` trong `scripts/eval/rubric.ts`. Không sửa đè rubric cũ, giữ
  version cũ trong `RUBRICS` để `report` vẫn đọc được điểm đã chấm.
