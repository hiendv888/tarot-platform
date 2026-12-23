// Implements: FR-DRAW-008, FR-CONT-001 — nút "Rút lá bài hôm nay" trên trang chủ. Client component: trang chủ vẫn
// prerender tĩnh, API chỉ được gọi khi người dùng bấm. POST /api/v1/readings/daily (server cố định câu hỏi, chủ đề,
// spread và ngày giờ VN; cùng ngày trả lại đúng reading) → chuyển tới /reading/result/{id}. Lỗi hiện ngay dưới nút.
"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { createDailyReading, type ApiFailure } from "@/components/reading/api-client";
import { describeFailure } from "@/components/reading/failure-copy";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { homePage } from "@/lib/i18n/pages";

export function dailyResultPath(readingId: string): string {
  return `/reading/result/${encodeURIComponent(readingId)}`;
}

export function DailyCardCta() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  // Ref cập nhật đồng bộ: bấm đúp trong cùng một frame vẫn chỉ một request.
  const lockRef = useRef(false);
  const copy = homePage.daily;

  async function draw() {
    if (lockRef.current) return;
    lockRef.current = true;
    setBusy(true);
    setFailure(null);
    const result = await createDailyReading();
    if (result.ok) {
      // Giữ trạng thái bận tới khi trang kết quả thay thế trang chủ.
      router.push(dailyResultPath(result.data.id));
      return;
    }
    lockRef.current = false;
    setBusy(false);
    setFailure(result);
  }

  const failureCopy = failure ? describeFailure(failure) : null;

  return (
    <div className="flex flex-col items-center gap-3 sm:items-start">
      <Button onClick={() => void draw()} loading={busy} data-testid="daily-card-button">
        {busy ? copy.loading : copy.cta}
      </Button>
      <div aria-live="polite" className="w-full max-w-prose">
        {failureCopy ? (
          <Alert variant="error" title={failureCopy.title} className="text-left" data-testid="daily-card-error">
            <p>{failureCopy.body}</p>
            {failureCopy.detail ? <p className="mt-1 text-text-muted">{failureCopy.detail}</p> : null}
          </Alert>
        ) : null}
      </div>
    </div>
  );
}
