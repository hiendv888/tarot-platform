// Implements: FR-DECK-010, FR-UI-002, FR-UI-009 — lưới 78 lá theo nhóm, lọc theo tên ngay trên trang
// (có dấu hoặc không dấu). Chỉ nhận summary (slug, tên, thumbnail) từ server, không nhận catalog đầy đủ.
"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cardsPage } from "@/lib/i18n/cards";
import { filterLibraryGroups, type LibraryCard, type LibraryGroup } from "@/lib/tarot/library";

export type CardGridProps = { groups: LibraryGroup[] };

/** Số ô đầu tiên tải ảnh ngay (thường nằm trong màn hình đầu); còn lại lazy. */
const EAGER_THUMBS = 6;

export function CardGrid({ groups }: CardGridProps) {
  const [query, setQuery] = useState("");
  const visible = filterLibraryGroups(groups, query);
  const count = visible.reduce((total, group) => total + group.cards.length, 0);
  const copy = cardsPage.search;

  return (
    <div className="flex flex-col gap-10">
      <div role="search" className="flex flex-col gap-2">
        <label htmlFor="card-search" className="text-sm font-medium text-text">
          {copy.label}
        </label>
        <input
          id="card-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={copy.placeholder}
          aria-describedby="card-search-hint"
          autoComplete="off"
          spellCheck={false}
          className="min-h-11 w-full rounded-full border border-line-strong bg-surface px-5 text-base text-text placeholder:text-text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold sm:max-w-md"
        />
        <p id="card-search-hint" className="text-sm text-text-muted">
          {copy.hint}
        </p>
        <p aria-live="polite" className="text-sm text-text-muted">
          {count === 0 ? copy.empty : copy.resultCount(count)}
        </p>
        {count === 0 ? (
          <div>
            <Button variant="secondary" onClick={() => setQuery("")}>
              {copy.clear}
            </Button>
          </div>
        ) : null}
      </div>

      {visible.map((group, groupIndex) => (
        <section key={group.id} aria-labelledby={`card-group-${group.id}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-line/60 pb-2">
            <h2 id={`card-group-${group.id}`} className="text-2xl text-text sm:text-3xl">
              {group.title}{" "}
              <span lang="en" className="font-body text-base font-normal text-text-muted">
                {group.titleEn}
              </span>
            </h2>
            <p className="text-sm text-text-muted">{cardsPage.cardCount(group.cards.length)}</p>
          </div>
          <ul className="mt-5 grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-7">
            {group.cards.map((card, index) => (
              <li key={card.slug}>
                <CardTile card={card} eager={groupIndex === 0 && index < EAGER_THUMBS} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function CardTile({ card, eager }: { card: LibraryCard; eager: boolean }) {
  return (
    <Link
      href={`/cards/${card.slug}`}
      className="group flex flex-col gap-2 rounded-xl p-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
    >
      <span className="relative block aspect-[7/12] overflow-hidden rounded-lg border border-line bg-surface">
        <Image
          src={card.thumb}
          alt=""
          fill
          loading={eager ? "eager" : "lazy"}
          sizes="(min-width: 1024px) 128px, (min-width: 768px) 18vw, (min-width: 640px) 23vw, 30vw"
          className="object-cover transition-transform duration-300 motion-safe:group-hover:scale-[1.03]"
        />
      </span>
      <span className="text-sm leading-snug text-text group-hover:underline">{card.nameVi}</span>
      <span lang="en" className="-mt-1.5 text-xs text-text-muted">
        {card.nameEn}
      </span>
    </Link>
  );
}
