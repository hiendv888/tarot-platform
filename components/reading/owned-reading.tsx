// Implements: FR-HIST-008, FR-UI-008, FR-UI-010, FR-HIST-002 — phần server của /reading/result/{id} và /history/{id}: đọc reading
// qua historyApi với userId lấy từ cookie session (R9). Không có session, id sai dạng, reading của người khác hay đã
// xoá đều là notFound() (404 đồng nhất). Chỉ đọc DB — không bao giờ gọi LLM ở đây (FR-HIST-008, R6).
// Phải nằm trong <Suspense> vì đọc cookie và params lúc request (Cache Components).
import "server-only";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { parseMessages, parseReadingDetail, type ChatMessage } from "@/components/reading/api-client";
import { InterpretationPanel } from "@/components/reading/interpretation-panel";
import { Skeleton } from "@/components/ui/skeleton";
import { isAppError } from "@/lib/http/errors";
import { getSessionUser } from "@/lib/http/session";
import { resultText as t } from "@/lib/i18n/result";
import { historyApi } from "@/modules/history/history-api";
import type { ReadingDto } from "@/modules/reading/dto";

async function findOwned(id: string, userId: string): Promise<ReadingDto | null> {
  try {
    return await historyApi.get(id, userId);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") return null;
    throw error;
  }
}

export async function OwnedReading({ params }: { params: Promise<{ id: string }> }) {
  // Prerender dừng ở đây: session + DB chỉ đọc khi có request thật (không chạy lúc build, không có env bí mật).
  await connection();
  const { id } = await params;
  const user = await getSessionUser();
  if (!user) notFound();
  const dto = await findOwned(id, user.id);
  if (dto === null) notFound();
  // Snapshot hỏng ⇒ fail closed qua error boundary, không hiển thị lá đoán mò (R7). Message không chứa nội dung.
  const reading = parseReadingDetail(dto);
  if (!reading) throw new Error("reading payload invalid");
  // Hội thoại đã lưu render cùng trang (FR-HIST-008: xem lại không gọi LLM). Parse lỗi ⇒ client tự tải lại.
  const messages: ChatMessage[] | null =
    reading.status === "completed" ? parseMessages(await historyApi.messages(reading.id, user.id)) : null;
  return <InterpretationPanel key={reading.id} reading={reading} initialMessages={messages} />;
}

/** Khung chờ trong static shell, trước khi reading của owner được đọc. */
export function ReadingSkeleton() {
  return (
    <section aria-busy="true" className="mx-auto grid w-full max-w-3xl gap-6 px-4 py-8 sm:py-12">
      <p className="sr-only" role="status">
        {t.loading}
      </p>
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="h-16 w-full" />
      <div className="mx-auto grid w-full max-w-2xl grid-cols-3 gap-3 sm:gap-6">
        <Skeleton className="aspect-[7/12] w-full" />
        <Skeleton className="aspect-[7/12] w-full" />
        <Skeleton className="aspect-[7/12] w-full" />
      </div>
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-11/12" />
    </section>
  );
}
