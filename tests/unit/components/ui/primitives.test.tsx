// Implements: FR-UI-001, FR-UI-002 — primitive UI dùng chung: Button, ButtonLink, Card, Dialog, Skeleton, Alert.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink, buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, nextFocusIndex } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";

describe("Button", () => {
  it("renders a native button with type=button by default (no accidental form submit)", () => {
    const html = renderToStaticMarkup(<Button>Tiếp tục</Button>);
    expect(html).toMatch(/^<button[^>]*type="button"/);
    expect(html).toContain("Tiếp tục");
  });

  it("primary uses gold background, secondary and ghost do not", () => {
    expect(buttonClasses({ variant: "primary" })).toContain("bg-gold");
    expect(buttonClasses({ variant: "secondary" })).not.toContain("bg-gold");
    expect(buttonClasses({ variant: "ghost" })).not.toContain("bg-gold");
  });

  it("loading disables the button and marks it busy", () => {
    const html = renderToStaticMarkup(<Button loading>Gửi</Button>);
    expect(html).toContain("disabled");
    expect(html).toContain('aria-busy="true"');
  });

  it("ButtonLink renders an anchor with the same visual classes", () => {
    const html = renderToStaticMarkup(
      <ButtonLink href="/reading/new" variant="primary">
        Bắt đầu
      </ButtonLink>,
    );
    expect(html).toMatch(/^<a[^>]*href="\/reading\/new"/);
    expect(html).toContain("bg-gold");
  });
});

describe("Card, Skeleton, Alert", () => {
  it("Card renders children on the surface colour", () => {
    const html = renderToStaticMarkup(<Card>Nội dung</Card>);
    expect(html).toContain("bg-surface");
    expect(html).toContain("Nội dung");
  });

  it("Skeleton is hidden from assistive technology", () => {
    expect(renderToStaticMarkup(<Skeleton className="h-4" />)).toContain('aria-hidden="true"');
  });

  it("error Alert is announced with role=alert, info Alert with role=status", () => {
    expect(renderToStaticMarkup(<Alert variant="error">Lỗi</Alert>)).toContain('role="alert"');
    expect(renderToStaticMarkup(<Alert variant="info">Tin</Alert>)).toContain('role="status"');
  });

  it("Alert renders user-visible text as text, not HTML", () => {
    const html = renderToStaticMarkup(<Alert variant="info">{"<img src=x onerror=alert(1)>"}</Alert>);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });
});

describe("Dialog", () => {
  it("renders a labelled modal dialog element", () => {
    const html = renderToStaticMarkup(
      <Dialog open={false} onClose={() => {}} title="Xoá lịch sử?">
        <p>Không hoàn tác được.</p>
      </Dialog>,
    );
    expect(html).toMatch(/<dialog[^>]*aria-modal="true"/);
    expect(html).toMatch(/aria-labelledby="[^"]+"/);
    expect(html).toContain("Xoá lịch sử?");
    expect(html).toContain("Đóng");
  });

  it("focus trap wraps Tab from the last element to the first", () => {
    expect(nextFocusIndex({ count: 3, current: 2, shift: false })).toBe(0);
  });

  it("focus trap wraps Shift+Tab from the first element to the last", () => {
    expect(nextFocusIndex({ count: 3, current: 0, shift: true })).toBe(2);
  });

  it("focus trap pulls focus back in when it is outside the dialog", () => {
    expect(nextFocusIndex({ count: 3, current: -1, shift: false })).toBe(0);
    expect(nextFocusIndex({ count: 3, current: -1, shift: true })).toBe(2);
  });

  it("focus trap lets the browser move focus inside the dialog", () => {
    expect(nextFocusIndex({ count: 3, current: 1, shift: false })).toBeNull();
    expect(nextFocusIndex({ count: 3, current: 1, shift: true })).toBeNull();
  });

  it("focus trap keeps focus put when there is nothing focusable", () => {
    expect(nextFocusIndex({ count: 0, current: -1, shift: false })).toBe(-1);
  });
});
