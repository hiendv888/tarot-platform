// Implements: FR-OPS-007
// Entry của bộ eval luận giải: `npm run eval:interpretation -- run|report …` (xem evals/README.md).
// Chạy bằng tsx ngoài Next: không import module `server-only`; provider thật là OpenAIProvider (adapter duy nhất
// được import `openai`), key đọc từ env OPENAI_API_KEY và chỉ truyền vào provider — không in, không ghi file (R10).
import { fileURLToPath } from "node:url";
import { OpenAIProvider } from "@/modules/ai/providers/openai-provider";
import { runCli } from "./eval/cli";

const root = fileURLToPath(new URL("..", import.meta.url));

runCli(process.argv.slice(2), {
  root,
  env: process.env,
  io: {
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
  },
  createProvider: (apiKey, model) => new OpenAIProvider({ apiKey, modelFor: () => model }),
}).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    // Chỉ in tên lỗi: message của lỗi lạ có thể mang nội dung case/output.
    process.stderr.write(`eval: lỗi không mong đợi (${error instanceof Error ? error.name : "unknown"})\n`);
    process.exitCode = 1;
  },
);
