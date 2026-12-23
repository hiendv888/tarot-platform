// Implements: FR-CONT-002, FR-CONT-003, FR-UI-002 — khung trang nội dung tĩnh (giới thiệu, quyền riêng tư):
// một h1, các section có h2 gắn aria-labelledby, chiều rộng đọc dễ trên mobile.
import type { ReactNode } from "react";

export function ContentPage({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <article className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-4 py-12 sm:px-6 sm:py-16">
      <header className="flex flex-col gap-4">
        <h1 className="text-4xl text-text sm:text-5xl">{title}</h1>
        <p className="max-w-prose text-lg text-text-muted">{lead}</p>
      </header>
      {children}
    </article>
  );
}

export function ContentSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <h2 id={id} className="text-2xl text-text sm:text-3xl">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function BulletList({ items }: { items: readonly string[] }) {
  return (
    <ul className="flex flex-col gap-2 text-text-muted">
      {items.map((item) => (
        <li key={item} className="flex items-start gap-3">
          <span aria-hidden="true" className="mt-2.5 size-1.5 shrink-0 rounded-full bg-crystal" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}
