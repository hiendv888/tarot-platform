// Implements: FR-UI-003, FR-UI-004, FR-CONT-003, FR-UI-006 — /reading/new: bước chuẩn bị (thạch anh luôn chuyển động,
// thở, nút dùng ngay) và form câu hỏi (đếm ký tự, 5 chủ đề, không thông báo dữ liệu). Render bằng react-dom/server.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PreparationStep } from "@/components/reading/preparation-step";
import { QuestionForm } from "@/components/reading/question-form";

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
      <QuestionForm onSaved={noop} defaultDraft={{ question: "<b>Công việc</b> tới?", topic: "career" }} />,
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
