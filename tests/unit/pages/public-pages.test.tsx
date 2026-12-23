// Implements: FR-CONT-001, FR-CONT-002, FR-CONT-003, FR-CONT-004, FR-ANA-003, FR-READ-020 — trang chủ, giới thiệu, quyền
// riêng tư.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import AboutPage, * as aboutModule from "@/app/about/page";
import Home, * as homeModule from "@/app/page";
import PrivacyPage, * as privacyModule from "@/app/privacy/page";
import { DailyCardSection } from "@/components/home/daily-card-section";
import { privacyPage } from "@/lib/i18n/pages";
import { vi as t } from "@/lib/i18n/vi";

// Nút "Rút lá bài hôm nay" (T-029) là client component dùng useRouter; ngoài Next không có app router.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => undefined }),
}));

const root = fileURLToPath(new URL("../../../", import.meta.url));
const source = (path: string) => readFileSync(`${root}${path}`, "utf8");
const textOf = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("home page (FR-CONT-001)", () => {
  const html = renderToStaticMarkup(<Home />);
  const text = textOf(html);

  it("has exactly one h1 and a hero CTA 'Bắt đầu hành trình Tarot' linking to /reading/new", () => {
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(t.home.cta).toBe("Bắt đầu hành trình Tarot");
    expect(html).toMatch(/<a[^>]*href="\/reading\/new"[^>]*>Bắt đầu hành trình Tarot<\/a>/);
  });

  it("introduces tarot", () => {
    expect(text).toContain("Tarot là gì?");
    expect(text).toContain("78 lá");
  });

  it("presents the two spreads: 1 lá (thông điệp, lời khuyên) and 3 lá (quá khứ – hiện tại – tương lai)", () => {
    expect(text).toContain("Hai kiểu trải bài");
    expect(text).toContain("Một lá");
    expect(text).toContain("Lời khuyên cho vấn đề hiện tại");
    expect(text).toContain("Ba lá");
    for (const position of ["Quá khứ", "Hiện tại", "Tương lai"]) expect(text).toContain(position);
    expect(text).toContain("mối liên hệ giữa các lá");
  });

  it("has the 'Lá bài hôm nay' section", () => {
    expect(text).toContain("Lá bài hôm nay");
  });

  it("explains how it works in 4 ordered steps", () => {
    expect(text).toContain("Cách thức hoạt động");
    const steps = ["Chuẩn bị năng lượng", "Đặt câu hỏi", "Bốc bài", "Luận giải &amp; hỏi tiếp"];
    const positions = steps.map((s) => html.indexOf(s));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(html).toMatch(/<ol[\s>]/);
  });

  it("uses heading levels without skipping (h1 then h2/h3 only)", () => {
    expect(html).not.toMatch(/<h[4-6][\s>]/);
    expect(html.indexOf("<h1")).toBeLessThan(html.indexOf("<h2"));
  });

  it("has Open Graph title and description", () => {
    const meta = homeModule.metadata;
    expect(meta.openGraph?.title).toBeTruthy();
    expect(meta.openGraph?.description).toBeTruthy();
    expect(meta.alternates?.canonical).toBe("/");
  });

  it("is static: no cookies, headers, DB or AI imports (NFR-PERF-003) and enforced by ensureStatic", () => {
    const homeComponents = readdirSync(`${root}components/home`).map((f) => source(`components/home/${f}`));
    const code = [source("app/page.tsx"), ...homeComponents].join("\n");
    expect(homeComponents.length).toBeGreaterThanOrEqual(3);
    expect(code).not.toMatch(/next\/headers|@\/lib\/db|@\/modules\/ai|@\/generated\/prisma|cookies\(/);
    expect(homeModule.ensureStatic).toBe("navigation");
  });
});

describe("daily card section", () => {
  it("renders the 'Lá bài hôm nay' heading and, by default, the daily button (T-029, FR-DRAW-008)", () => {
    const html = renderToStaticMarkup(<DailyCardSection />);
    expect(html).toMatch(/<h2[^>]*>Lá bài hôm nay<\/h2>/);
    expect(html).toMatch(/<button[^>]*>Rút lá bài hôm nay<\/button>/);
  });

  it("lets the caller swap the CTA (T-029 plugs in the daily API button)", () => {
    const html = renderToStaticMarkup(<DailyCardSection cta={<button type="button">Gọi daily</button>} />);
    expect(html).toContain("Gọi daily");
    expect(html).not.toContain('href="/reading/new"');
  });
});

describe("about page (FR-CONT-002)", () => {
  const html = renderToStaticMarkup(<AboutPage />);
  const text = textOf(html);

  it("has an introduction, a 'Hướng dẫn' section with ordered steps and the reference-only disclaimer", () => {
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html).toMatch(/<h2[^>]*>Hướng dẫn<\/h2>/);
    expect(html).toMatch(/<ol[\s>]/);
    expect(text).toContain(t.disclaimer);
    expect(text).toContain("tham khảo");
  });

  it("lists support hotlines as tel: links (R3/R4)", () => {
    for (const n of ["115", "113", "111"]) expect(html).toContain(`href="tel:${n}"`);
  });

  it("has Open Graph metadata and is enforced static", () => {
    expect(aboutModule.metadata.openGraph?.title).toBeTruthy();
    expect(aboutModule.metadata.openGraph?.description).toBeTruthy();
    expect(aboutModule.ensureStatic).toBe("navigation");
  });
});

describe("privacy page (FR-CONT-003)", () => {
  const html = renderToStaticMarkup(<PrivacyPage />);
  const text = textOf(html);

  it("says questions and results are stored per browser in the HttpOnly cookie tarot_sid", () => {
    expect(text).toContain("tarot_sid");
    expect(text).toContain("HttpOnly");
    expect(text).toMatch(/theo trình duyệt/);
  });

  it("says data is sent to OpenAI for interpretation and not used to identify the user", () => {
    expect(text).toContain("OpenAI");
    expect(text).toMatch(/không dùng dữ liệu trải bài để xác định bạn là ai/);
  });

  it("explains how to delete one reading or all data from the history page", () => {
    expect(text).toContain("Xoá từng lần trải bài");
    expect(text).toContain("Xoá toàn bộ dữ liệu");
    expect(html).toMatch(/<a[^>]*href="\/history"/);
  });

  it("says a helpful / not helpful rating stores only the choice with the interpretation version, no content, and is deleted with the reading (FR-ANA-003)", () => {
    const sentence = privacyPage.sections.stored.items.find((item) => item.includes("hữu ích"));
    expect(sentence).toBeDefined();
    expect(sentence).toMatch(/chỉ lưu lựa chọn/);
    expect(sentence).toMatch(/phiên bản luận giải/);
    expect(sentence).toMatch(/không lưu nội dung/);
    expect(sentence).toMatch(/xoá cùng lần trải bài/);
    expect(text).toContain(sentence);
  });

  it("says the optional context is stored and sent to OpenAI like the question, and deleted with the reading (FR-READ-020)", () => {
    const sentence = privacyPage.sections.stored.items.find((item) => item.includes("Bối cảnh"));
    expect(sentence).toBeDefined();
    expect(sentence).toMatch(/nếu bạn nhập/);
    expect(sentence).toMatch(/OpenAI/);
    expect(sentence).toMatch(/như câu hỏi/);
    expect(sentence).toMatch(/xoá cùng lần trải bài/);
    expect(text).toContain(sentence);
    expect(privacyPage.sections.openai.body[0]).toMatch(/câu hỏi, bối cảnh \(nếu bạn nhập\)/);
  });

  it("has Open Graph metadata and is enforced static", () => {
    expect(privacyModule.metadata.openGraph?.title).toBeTruthy();
    expect(privacyModule.metadata.openGraph?.description).toBeTruthy();
    expect(privacyModule.ensureStatic).toBe("navigation");
  });
});
