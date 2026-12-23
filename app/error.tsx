// Implements: FR-UI-001 — error boundary tiếng Việt cho mọi route dưới root layout.
// Không log `error` ở client: message có thể chứa dữ liệu người dùng (R5); server đã log theo `digest`.
"use client";

import { useEffect, useRef } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { vi as t } from "@/lib/i18n/vi";

function errorDigest(error: unknown): string | null {
  if (error instanceof Error && "digest" in error && typeof error.digest === "string") return error.digest;
  return null;
}

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const digest = errorDigest(error);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <section className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-5 px-4 py-16 text-center">
      <h1 ref={headingRef} tabIndex={-1} className="text-3xl text-text focus:outline-none">
        {t.errors.errorTitle}
      </h1>
      <p className="text-text-muted">{t.errors.errorBody}</p>
      {digest ? (
        <p className="text-xs text-text-muted">
          {t.errors.errorCode}: <code>{digest}</code>
        </p>
      ) : null}
      <div className="flex flex-wrap justify-center gap-3">
        <Button onClick={() => retry()}>{t.common.retry}</Button>
        <ButtonLink href="/" variant="secondary">
          {t.common.backHome}
        </ButtonLink>
      </div>
    </section>
  );
}
