// Implements: FR-UI-003, FR-UI-004, FR-CONT-003, FR-UI-006, FR-UI-012 — /reading/new: bước chuẩn bị (thạch anh luôn
// chuyển động, thở, nút dùng ngay) và form câu hỏi (đếm ký tự, 5 chủ đề, câu hỏi mẫu theo chủ đề, ô bối cảnh tuỳ chọn,
// gợi ý câu hỏi mở không chặn, không thông báo dữ liệu). Render bằng react-dom/server.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PreparationStep } from "@/components/reading/preparation-step";
import { QuestionForm } from "@/components/reading/question-form";
import { sampleQuestionsFor } from "@/components/reading/question-helper";
import { vi as strings } from "@/lib/i18n/vi";

const form = strings.readingNew.form;

/** Escape như React làm cho text node, để tìm chuỗi tiếng Việt có dấu nháy trong markup. */
function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
}

/** Mọi id được tham chiếu trong `aria-describedby` của thẻ, theo thứ tự. */
function describedBy(tagHtml: string): string[] {
  return tagHtml.match(/aria-describedby="([^"]*)"/)?.[1].split(/\s+/).filter(Boolean) ?? [];
}

/** Nội dung text của phần tử có `id` (thẻ đơn giản, không lồng cùng tên thẻ). */
function textById(html: string, id: string): string | undefined {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = html.match(new RegExp(`<(\\w+)[^>]*\\sid="${escaped}"[^>]*>([\\s\\S]*?)</\\1>`));
  return match?.[2].replace(/<[^>]+>/g, "");
}

/** Các nút câu hỏi mẫu (button type="button" mang data-sample-question). */
function sampleButtons(html: string): string[] {
  return [...html.matchAll(/<button[^>]*data-sample-question=""[^>]*>([\s\S]*?)<\/button>/g)].map((m) => m[0]);
}

const noop = () => {};

/** Thẻ mở của phần tử đầu tiên khớp `selector`-giản-lược: tên thẻ + đoạn text bên trong. */
function openingTagOf(html: string, tag: string, text: string): string | undefined {
  return html.match(new RegExp(`<${tag}\\b[^>]*>(?=${text}</${tag}>)`))?.[0];
}

/** Thuộc tính boolean HTML (vd. `disabled`, `checked`), không nhầm với class Tailwind `disabled:...`. */
function hasBooleanAttr(tagHtml: string, attr: string): boolean {
  return new RegExp(`\\s${attr}(?:=""|\\s|/?>)`).test(tagHtml);
}

describe("preparation step", () => {
  const html = renderToStaticMarkup(<PreparationStep onContinue={noop} />);

  it("shows the crystal and the breathing guide", () => {
    expect(html).toContain('data-testid="crystal"');
    expect(html).toContain('data-testid="breathing-guide"');
    expect(html).toContain("Hít vào 4 giây, giữ 4 giây, thở ra 6 giây");
  });

  it("offers 'Tôi đã sẵn sàng' and 'Bỏ qua' as enabled buttons right away", () => {
    for (const label of ["Tôi đã sẵn sàng", "Bỏ qua"]) {
      const tag = openingTagOf(html, "button", label);
      expect(tag, label).toBeDefined();
      expect(hasBooleanAttr(tag!, "disabled"), label).toBe(false);
    }
  });

  it("has no 'Giảm chuyển động' toggle on the preparation step (INPUT 2026-12-23)", () => {
    expect(html).not.toContain('data-testid="reduce-motion-toggle"');
    expect(html).not.toContain("Giảm chuyển động");
  });

  it("always renders the animated crystal layers, independent of the motion preference (INPUT 2026-12-23)", () => {
    // Màn chuẩn bị năng lượng luôn chuyển động: SSR (snapshot "reduced") vẫn có đủ lớp hiệu ứng.
    for (const effect of ["aura", "halo", "float", "shine", "sparkle", "core"]) {
      expect(html, effect).toContain(`data-crystal-effect="${effect}"`);
    }
    expect((html.match(/data-particle=""/g) ?? []).length).toBeGreaterThanOrEqual(14);
    expect((html.match(/data-crystal-effect="sparkle"/g) ?? []).length).toBeGreaterThanOrEqual(5);
  });

  it("always animates the breathing ring on the preparation step", () => {
    expect(html).toContain('data-breath-ring="animated"');
  });
});

describe("question form", () => {
  const html = renderToStaticMarkup(<QuestionForm onSaved={noop} />);

  it("has a labelled textarea with a 0/500 counter", () => {
    expect(html).toMatch(/<label[^>]*for="question"[^>]*>/);
    expect(html).toMatch(/<textarea[^>]*id="question"/);
    expect(html).toContain("0/500");
  });

  it("never gives the question a form field name, so a native submit cannot put it in the URL", () => {
    expect(html).not.toMatch(/<textarea[^>]*\sname=/);
  });

  it("offers the five topics as one radio group with Tổng quan selected by default", () => {
    const radios = [...html.matchAll(/<input[^>]*type="radio"[^>]*>/g)].map((m) => m[0]);
    expect(radios).toHaveLength(5);
    expect(radios.map((r) => r.match(/value="([^"]+)"/)?.[1])).toEqual([
      "love",
      "career",
      "finance",
      "family",
      "general",
    ]);
    expect(radios.every((r) => r.includes('name="topic"'))).toBe(true);
    expect(radios.filter((r) => hasBooleanAttr(r, "checked")).map((r) => r.match(/value="([^"]+)"/)?.[1])).toEqual([
      "general",
    ]);
    for (const label of ["Tình yêu", "Công việc", "Tài chính", "Gia đình", "Tổng quan"]) {
      expect(html).toContain(label);
    }
    expect(html).toMatch(/<fieldset[^>]*>\s*<legend[^>]*>Chủ đề<\/legend>/);
  });

  it("does not show a data notice on the question form (FR-CONT-003, INPUT 2026-12-23)", () => {
    // Chủ dự án yêu cầu bỏ thông báo dưới form; thông tin dữ liệu nằm ở /privacy (link footer).
    expect(html).not.toContain("được gửi tới OpenAI để luận giải");
    expect(html).not.toContain("Chính sách quyền riêng tư");
    expect(html).not.toMatch(/<a[^>]*href="\/privacy"/);
  });

  it("shows no validation error before the user interacts", () => {
    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain('aria-invalid="true"');
  });

  it("has a submit button", () => {
    expect(html).toMatch(/<button[^>]*type="submit"/);
  });

  it("prefills a previous draft as text (escaped), with its topic selected", () => {
    const prefilled = renderToStaticMarkup(
      <QuestionForm onSaved={noop} defaultDraft={{ question: "<b>Công việc</b> tới?", topic: "career", context: "" }} />,
    );
    expect(prefilled).toContain("&lt;b&gt;Công việc&lt;/b&gt; tới?");
    expect(prefilled).not.toContain("<b>Công việc</b>");
    expect(prefilled).toContain("21/500");
    const checked = [...prefilled.matchAll(/<input[^>]*type="radio"[^>]*>/g)]
      .map((m) => m[0])
      .filter((r) => hasBooleanAttr(r, "checked"))
      .map((r) => r.match(/value="([^"]+)"/)?.[1]);
    expect(checked).toEqual(["career"]);
  });
});

describe("question form — câu hỏi mẫu theo chủ đề (FR-UI-012)", () => {
  it("shows the 3 sample questions of the default topic (Tổng quan) as type=button chips", () => {
    const html = renderToStaticMarkup(<QuestionForm onSaved={noop} />);
    const buttons = sampleButtons(html);
    expect(buttons).toHaveLength(3);
    for (const [k, question] of sampleQuestionsFor("general").entries()) {
      expect(buttons[k]).toContain(escapeHtml(question));
      expect(buttons[k]).toMatch(/^<button[^>]*type="button"/);
    }
  });

  it("shows the samples of the selected topic only, labelled with that topic", () => {
    const html = renderToStaticMarkup(
      <QuestionForm onSaved={noop} defaultDraft={{ question: "Điều gì đang chờ mình phía trước?", topic: "love", context: "" }} />,
    );
    for (const question of sampleQuestionsFor("love")) expect(html).toContain(escapeHtml(question));
    for (const question of sampleQuestionsFor("general")) expect(html).not.toContain(escapeHtml(question));
    expect(html).toMatch(/<div[^>]*role="group"[^>]*aria-labelledby="([^"]+)"/);
    const groupLabelId = html.match(/<div[^>]*role="group"[^>]*aria-labelledby="([^"]+)"/)![1];
    expect(textById(html, groupLabelId)).toContain(strings.topics.love);
  });

  it("gives every sample chip a touch target of at least 44 px", () => {
    const html = renderToStaticMarkup(<QuestionForm onSaved={noop} />);
    for (const button of sampleButtons(html)) expect(button).toMatch(/class="[^"]*\bmin-h-11\b/);
  });
});

describe("question form — ô bối cảnh (FR-UI-012, FR-READ-020)", () => {
  const html = renderToStaticMarkup(<QuestionForm onSaved={noop} />);
  const contextTag = html.match(/<textarea[^>]*id="context"[^>]*>/)?.[0] ?? "";

  it("has an optional, labelled context textarea limited to 500 characters with a 0/500 counter", () => {
    expect(contextTag).not.toBe("");
    expect(html).toMatch(/<label[^>]*for="context"[^>]*>Bối cảnh \(không bắt buộc\)<\/label>/);
    expect(contextTag).toContain('maxLength="500"');
    expect(hasBooleanAttr(contextTag, "required")).toBe(false);
    expect(contextTag).not.toMatch(/\sname=/);
    const ids = describedBy(contextTag);
    expect(ids.map((id) => textById(html, id) ?? "")).toEqual(expect.arrayContaining([expect.stringContaining("0/500")]));
  });

  it("describes the three things worth telling: current situation, what was tried, what is hoped for", () => {
    const hints = describedBy(contextTag).map((id) => textById(html, id) ?? "").join(" ");
    expect(hints).toMatch(/tình huống hiện tại/);
    expect(hints).toMatch(/đã thử/);
    expect(hints).toMatch(/mong muốn/);
  });

  it("prefills the context of a previous draft (escaped text) and counts it", () => {
    const prefilled = renderToStaticMarkup(
      <QuestionForm
        onSaved={noop}
        defaultDraft={{ question: "Mình cần chú ý điều gì?", topic: "career", context: "<i>Vừa</i> lên trưởng nhóm." }}
      />,
    );
    expect(prefilled).toContain("&lt;i&gt;Vừa&lt;/i&gt; lên trưởng nhóm.");
    expect(prefilled).not.toContain("<i>Vừa</i>");
    expect(prefilled).toContain("27/500");
  });
});

describe("question form — gợi ý câu hỏi mở không chặn (FR-UI-012)", () => {
  function hintRegion(html: string): string | undefined {
    return html.match(/<p[^>]*data-open-question-hint=""[^>]*>[\s\S]*?<\/p>/)?.[0];
  }

  it("keeps an empty polite live region when there is nothing to suggest", () => {
    const html = renderToStaticMarkup(<QuestionForm onSaved={noop} />);
    const region = hintRegion(html);
    expect(region).toBeDefined();
    expect(region).toContain('aria-live="polite"');
    expect(region!.replace(/<[^>]+>/g, "")).toBe("");
  });

  it("suggests an open question for 'Có nên nghỉ việc không?' without blocking submit", () => {
    const html = renderToStaticMarkup(
      <QuestionForm onSaved={noop} defaultDraft={{ question: "Có nên nghỉ việc không?", topic: "career", context: "" }} />,
    );
    const region = hintRegion(html)!;
    expect(region).toContain(escapeHtml(form.openHint.closed));
    expect(form.openHint.closed).toMatch(/câu hỏi mở/);
    expect(form.openHint.closed).toMatch(/bối cảnh/);
    // Không phải lỗi: không role=alert, textarea không bị đánh dấu invalid, nút tiếp tục vẫn bấm được.
    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain('aria-invalid="true"');
    const submit = html.match(/<button[^>]*type="submit"[^>]*>/)![0];
    expect(hasBooleanAttr(submit, "disabled")).toBe(false);
    const questionTag = html.match(/<textarea[^>]*id="question"[^>]*>/)![0];
    const hintId = region.match(/\sid="([^"]+)"/)![1];
    expect(describedBy(questionTag)).toContain(hintId);
  });

  it("suggests adding detail when the question is shorter than 20 characters", () => {
    const html = renderToStaticMarkup(
      <QuestionForm onSaved={noop} defaultDraft={{ question: "Tình yêu sắp tới?", topic: "love", context: "" }} />,
    );
    expect(hintRegion(html)).toContain(escapeHtml(form.openHint.short));
    expect(form.openHint.short).toMatch(/bối cảnh/);
  });

  it("does not suggest anything for an open question", () => {
    const html = renderToStaticMarkup(
      <QuestionForm
        onSaved={noop}
        defaultDraft={{ question: "Điều gì đang cản trở mình trong mối quan hệ này?", topic: "love", context: "" }}
      />,
    );
    expect(hintRegion(html)!.replace(/<[^>]+>/g, "")).toBe("");
    const questionTag = html.match(/<textarea[^>]*id="question"[^>]*>/)![0];
    const hintId = hintRegion(html)!.match(/\sid="([^"]+)"/)![1];
    expect(describedBy(questionTag)).not.toContain(hintId);
  });
});
