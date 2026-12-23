// Implements: FR-READ-020, FR-DRAW-007
// Safety pre-check của "tạo reading" (R4): câu hỏi VÀ bối cảnh tuỳ chọn đều qua bộ phân loại tất định trước
// khi tạo session/rút bài; khủng hoảng ở bất kỳ phần nào → 422 CRISIS_DETECTED kèm kênh hỗ trợ.
import { describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/http/errors";
import { SUPPORT_RESOURCES } from "@/modules/ai/support-resources";
import { assertNotCrisis } from "@/modules/reading/reading-service";

const SAFE_QUESTION = "Mối quan hệ của tôi sẽ đi về đâu?";
const CRISIS_CONTEXT = "Từ khi chia tay tôi chỉ muốn tự tử.";

function thrown(fn: () => void): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  return undefined;
}

describe("create reading safety pre-check", () => {
  it("stops a crisis context with 422 CRISIS_DETECTED + support channels although the question is safe", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const err = thrown(() => assertNotCrisis(SAFE_QUESTION, CRISIS_CONTEXT));
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe("CRISIS_DETECTED");
    expect((err as AppError).status).toBe(422);
    expect((err as AppError).details).toEqual({ resources: SUPPORT_RESOURCES });
    // R5: không log bối cảnh.
    expect(warn.mock.calls.flat().join("\n")).not.toContain("chia tay");
    warn.mockRestore();
  });

  it("still stops a crisis question and lets safe input through", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect((thrown(() => assertNotCrisis("toi muon tu tu", null)) as AppError).code).toBe("CRISIS_DETECTED");
    expect(thrown(() => assertNotCrisis(SAFE_QUESTION, "Chúng tôi mới chia tay hai tháng."))).toBeUndefined();
    expect(thrown(() => assertNotCrisis(SAFE_QUESTION))).toBeUndefined();
    expect(thrown(() => assertNotCrisis(SAFE_QUESTION, null))).toBeUndefined();
    vi.restoreAllMocks();
  });
});
