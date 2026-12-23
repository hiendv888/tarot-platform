// Implements: FR-UI-003, FR-UI-004 — luồng /reading/new: bước chuẩn bị → form câu hỏi → /reading/spread.
// Không gọi API ở bước này; câu hỏi chỉ nằm trong sessionStorage, không vào URL (R5).
"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserSessionStorage, readDraft, type ReadingDraft } from "@/components/reading/draft";
import { PreparationStep } from "@/components/reading/preparation-step";
import { QuestionForm } from "@/components/reading/question-form";

export const SPREAD_STEP_PATH = "/reading/spread";

export function ReadingIntro() {
  const router = useRouter();
  const [step, setStep] = useState<"prepare" | "question">("prepare");
  const [previousDraft, setPreviousDraft] = useState<ReadingDraft | null>(null);

  function showQuestionForm() {
    // Người dùng quay lại sửa câu hỏi: điền sẵn nháp còn trong tab này.
    setPreviousDraft(readDraft(browserSessionStorage()));
    setStep("question");
  }

  if (step === "prepare") return <PreparationStep onContinue={showQuestionForm} />;
  return <QuestionForm defaultDraft={previousDraft} onSaved={() => router.push(SPREAD_STEP_PATH)} />;
}
