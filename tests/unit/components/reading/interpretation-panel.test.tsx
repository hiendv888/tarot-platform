// Implements: FR-UI-008, FR-HIST-008, FR-UI-011 — trang kết quả render tới string (react-dom/server): mở reading FAILED
// hiện ngay thông báo lỗi + "Thử lại" (không ở trạng thái "Đang luận giải", không tự gọi interpret); hết lượt ⇒ thông
// báo giới hạn. Follow-up gặp 422 CRISIS_DETECTED ⇒ cả view thay bằng màn hình hỗ trợ: không lá, không luận giải.
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { crisisResourcesFrom, parseReadingDetail, type ReadingDetail } from "@/components/reading/api-client";
import { FollowUpChat, type FollowUpChatProps } from "@/components/reading/follow-up-chat";
import { InterpretationPanel, InterpretationPanelView } from "@/components/reading/interpretation-panel";
import { resultText } from "@/lib/i18n/result";
import { CRISIS_MESSAGE } from "@/modules/ai/support-resources";
import { completedReadingDto, readingDto } from "@/tests/helpers/ui-fixtures";

const noop = () => {};

function detail(dto: unknown): ReadingDetail {
  const parsed = parseReadingDetail(dto);
  if (!parsed) throw new Error("fixture invalid");
  return parsed;
}

describe("result page: FAILED reading on open", () => {
  it("shows the cards, the error and an enabled 'Thử lại' — not the interpreting state", () => {
    const html = renderToStaticMarkup(<InterpretationPanel reading={detail(readingDto({ status: "failed", failure_count: 1 }))} />);
    expect(html).toContain("Chàng Khờ");
    expect(html).toContain('data-testid="interpretation-error"');
    expect(html).toContain(resultText.failures.generic.title);
    expect(html).toMatch(/<button[^>]*data-testid="interpret-retry"[^>]*>/);
    expect(html).not.toMatch(/<button[^>]*data-testid="interpret-retry"[^>]*\sdisabled/);
    expect(html).not.toContain(resultText.status.interpreting);
  });

  it("shows the retry-limit message without a retry button once 3 attempts failed", () => {
    const html = renderToStaticMarkup(<InterpretationPanel reading={detail(readingDto({ status: "failed", failure_count: 3 }))} />);
    expect(html).toContain(resultText.failures.retryLimit.title);
    expect(html).not.toContain('data-testid="interpret-retry"');
    expect(html).toMatch(/<a[^>]*href="\/reading\/new"/);
  });
});

describe("result page: crisis from a follow-up (422 CRISIS_DETECTED)", () => {
  const completed = detail(completedReadingDto());
  const html = renderToStaticMarkup(
    <InterpretationPanelView
      reading={completed}
      view={{ kind: "crisis", resources: crisisResourcesFrom({ resources: [] }) }}
      initialMessages={null}
      onRetry={noop}
      onFollowUpCrisis={noop}
    />,
  );

  it("replaces the whole reading view with the caring message and tappable support channels", () => {
    expect(html).toContain(CRISIS_MESSAGE);
    for (const number of ["115", "113", "111"]) expect(html).toMatch(new RegExp(`<a[^>]*href="tel:${number}"`));
    expect(html).toMatch(/<a[^>]*href="\/"[^>]*>[^<]*Quay về trang chủ/);
    expect(html).toMatch(/<h1\b/);
  });

  it("shows no card, no interpretation, no question and no follow-up box", () => {
    expect(html).not.toContain("<img");
    expect(html).not.toMatch(/tarot\/cards/);
    for (const text of ["Chàng Khờ", "Cái Chết", "Mặt Trời", "Tóm tắt luận giải.", "Lời khuyên cụ thể.", completed.question]) {
      expect(html).not.toContain(text);
    }
    expect(html).not.toContain('data-testid="follow-up-chat"');
    expect(html).not.toContain(resultText.title);
  });

  it("hands the follow-up chat the callback that lifts a crisis to the whole view", () => {
    const onFollowUpCrisis = () => {};
    const tree = InterpretationPanelView({
      reading: completed,
      view: { kind: "ready", interpretation: completed.interpretation! },
      initialMessages: [],
      onRetry: noop,
      onFollowUpCrisis,
    });
    const followUp = (tree.props as { followUp: ReactElement<FollowUpChatProps> }).followUp;
    expect(followUp.type).toBe(FollowUpChat);
    expect(followUp.props.onCrisis).toBe(onFollowUpCrisis);
  });

  it("still renders the stored reading when there is no crisis", () => {
    const normal = renderToStaticMarkup(
      <InterpretationPanelView
        reading={completed}
        view={{ kind: "ready", interpretation: completed.interpretation! }}
        initialMessages={[]}
        onRetry={noop}
        onFollowUpCrisis={noop}
      />,
    );
    expect(normal).toContain("Chàng Khờ");
    expect(normal).toContain('data-testid="follow-up-chat"');
    expect(normal).not.toContain(CRISIS_MESSAGE);
  });
});
