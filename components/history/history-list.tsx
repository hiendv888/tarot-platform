// Implements: FR-HIST-007, FR-HIST-009, FR-SEC-005, FR-SEC-007, FR-UI-015 — danh sách lịch sử (client): trang đầu do server render,
// lọc chủ đề + sắp xếp mới/cũ gọi lại API, "Tải thêm" theo cursor, xoá một reading qua hộp thoại xác nhận ("Huỷ" không
// gửi gì), "Cài đặt hiển thị" (công tắc giảm chuyển động — FR-UI-006) và "Dữ liệu của tôi" — xoá toàn bộ sau khi gõ
// "XOA". Mục có từ 4 lá (spread chuyên sâu, tới 10 lá) dùng thumbnail nhỏ xuống dòng, không cuộn ngang ở 320 px.
// Câu hỏi chỉ hiện dạng text, không vào URL (R5).
"use client";

import Image from "next/image";
import Link from "next/link";
import { useId, useRef, useState } from "react";
import {
  deleteMyData,
  deleteReading,
  listReadings,
  type ListOrder,
  type ReadingListItem,
  type ReadingListPage,
  type ReadingStatus,
} from "@/components/reading/api-client";
import { ReduceMotionToggle } from "@/components/motion/reduce-motion-toggle";
import { TOPICS, isTopic, type Topic } from "@/components/reading/draft";
import {
  DELETE_ALL_CONFIRM_TEXT,
  appendPage,
  canConfirmDeleteAll,
  formatReadingDateTime,
  questionExcerpt,
  removeReading,
  statusLabel,
  thumbDensity,
} from "@/components/history/history-format";
import { orientationLabel } from "@/components/tarot/tarot-card";
import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { historyText as t } from "@/lib/i18n/history";
import { vi } from "@/lib/i18n/vi";

export type HistoryListProps = {
  /** Trang đầu (mới nhất trước, mọi chủ đề) do server đọc theo session. */
  initialPage: ReadingListPage;
  /** Có session hợp lệ — mới hiện mục "Dữ liệu của tôi". */
  hasSession: boolean;
};

type LoadMode = "reload" | "more";

export function historyDetailPath(id: string): string {
  return `/history/${encodeURIComponent(id)}`;
}

export function HistoryList({ initialPage, hasSession }: HistoryListProps) {
  const [items, setItems] = useState<ReadingListItem[]>(initialPage.readings);
  const [cursor, setCursor] = useState<string | null>(initialPage.next_cursor);
  const [topic, setTopic] = useState<Topic | null>(null);
  const [order, setOrder] = useState<ListOrder>("desc");
  const [loading, setLoading] = useState<LoadMode | null>(null);
  const [listError, setListError] = useState<LoadMode | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ReadingListItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  // Chỉ response của lần tải mới nhất được áp dụng (đổi bộ lọc nhanh liên tiếp).
  const requestRef = useRef(0);
  const deleteLockRef = useRef(false);
  const topicId = useId();
  const orderId = useId();

  async function load(query: { topic: Topic | null; order: ListOrder }, mode: LoadMode) {
    const token = ++requestRef.current;
    setLoading(mode);
    setListError(null);
    setNotice(null);
    const result = await listReadings({ ...query, cursor: mode === "more" ? cursor : null });
    if (token !== requestRef.current) return;
    setLoading(null);
    if (!result.ok) {
      setListError(mode);
      return;
    }
    setItems((current) => (mode === "more" ? appendPage(current, result.data.readings) : result.data.readings));
    setCursor(result.data.next_cursor);
  }

  function changeTopic(value: string) {
    const next = isTopic(value) ? value : null;
    setTopic(next);
    void load({ topic: next, order }, "reload");
  }

  function changeOrder(value: string) {
    const next: ListOrder = value === "asc" ? "asc" : "desc";
    setOrder(next);
    void load({ topic, order: next }, "reload");
  }

  function loadMore() {
    if (loading || !cursor) return;
    void load({ topic, order }, "more");
  }

  function askDelete(item: ReadingListItem) {
    setDeleteFailed(false);
    setPendingDelete(item);
  }

  function cancelDelete() {
    if (deleteLockRef.current) return;
    setPendingDelete(null);
  }

  async function confirmDelete() {
    const target = pendingDelete;
    if (!target || deleteLockRef.current) return;
    deleteLockRef.current = true;
    setDeleting(true);
    setDeleteFailed(false);
    const result = await deleteReading(target.id);
    deleteLockRef.current = false;
    setDeleting(false);
    // 404: reading đã không còn (xoá ở tab khác) — kết quả với người dùng là như nhau.
    if (result.ok || result.code === "NOT_FOUND") {
      setItems((current) => removeReading(current, target.id));
      setPendingDelete(null);
      setNotice(t.deleteOne.done);
      return;
    }
    setDeleteFailed(true);
  }

  const filtered = topic !== null;

  return (
    <div className="grid gap-8">
      <section aria-label={t.filters.label} className="flex flex-wrap items-end gap-4">
        <div className="grid gap-1">
          <label htmlFor={topicId} className="text-sm text-text-muted">
            {t.filters.topic}
          </label>
          <select
            id={topicId}
            value={topic ?? ""}
            onChange={(event) => changeTopic(event.target.value)}
            data-testid="history-topic-filter"
            className="min-h-11 rounded-xl border border-line-strong bg-surface px-3 text-text focus-visible:outline-2 focus-visible:outline-gold"
          >
            <option value="">{t.filters.allTopics}</option>
            {TOPICS.map((value) => (
              <option key={value} value={value}>
                {vi.topics[value]}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1">
          <label htmlFor={orderId} className="text-sm text-text-muted">
            {t.filters.order}
          </label>
          <select
            id={orderId}
            value={order}
            onChange={(event) => changeOrder(event.target.value)}
            data-testid="history-order"
            className="min-h-11 rounded-xl border border-line-strong bg-surface px-3 text-text focus-visible:outline-2 focus-visible:outline-gold"
          >
            <option value="desc">{t.filters.newest}</option>
            <option value="asc">{t.filters.oldest}</option>
          </select>
        </div>
      </section>

      <p role="status" aria-live="polite" className="sr-only">
        {loading === "reload" ? t.updating : (notice ?? "")}
      </p>
      {notice ? (
        <Alert variant="success" role="presentation">
          {notice}
        </Alert>
      ) : null}

      {listError ? (
        <Alert variant="error" title={t.listError.title}>
          <p>{t.listError.body}</p>
          <div className="mt-3">
            <Button variant="secondary" onClick={() => void load({ topic, order }, listError)}>
              {t.listError.retry}
            </Button>
          </div>
        </Alert>
      ) : null}

      <div aria-busy={loading === "reload" || undefined} className={loading === "reload" ? "opacity-60" : undefined}>
        {items.length === 0 ? (
          filtered ? (
            <div className="grid justify-items-start gap-3 rounded-2xl border border-line bg-surface p-6">
              <p className="text-text">{t.emptyFiltered.title}</p>
              <Button variant="secondary" onClick={() => changeTopic("")}>
                {t.emptyFiltered.clear}
              </Button>
            </div>
          ) : (
            <HistoryEmpty />
          )
        ) : (
          <ul data-testid="history-list" className="grid gap-4">
            {items.map((item) => (
              <HistoryItemView key={item.id} item={item} onDelete={askDelete} />
            ))}
          </ul>
        )}
      </div>

      {cursor && items.length > 0 ? (
        <div className="flex justify-center">
          <Button variant="secondary" loading={loading === "more"} onClick={loadMore} data-testid="history-load-more">
            {t.loadMore}
          </Button>
        </div>
      ) : null}

      <Dialog
        open={pendingDelete !== null}
        onClose={cancelDelete}
        title={t.deleteOne.title}
        description={t.deleteOne.body}
        closeOnBackdrop={!deleting}
      >
        {pendingDelete ? (
          <p className="mb-4 rounded-xl border border-line bg-bg/40 p-3 text-sm text-text [overflow-wrap:anywhere]">
            {questionExcerpt(pendingDelete.question)}
          </p>
        ) : null}
        {deleteFailed ? (
          <Alert variant="error" className="mb-4">
            {t.deleteOne.error}
          </Alert>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={cancelDelete} disabled={deleting} data-testid="history-delete-cancel">
            {t.deleteOne.cancel}
          </Button>
          <Button
            onClick={() => void confirmDelete()}
            loading={deleting}
            data-testid="history-delete-confirm"
          >
            {t.deleteOne.confirm}
          </Button>
        </div>
      </Dialog>

      <SettingsSection />
      {hasSession ? <MyDataSection /> : null}
    </div>
  );
}

/** Cài đặt ở trình duyệt này — không cần session (preference lưu localStorage, server best-effort). */
function SettingsSection() {
  return (
    <section aria-labelledby="settings-title" className="grid gap-3 rounded-2xl border border-line bg-surface/60 p-5 sm:p-6">
      <h2 id="settings-title" className="text-2xl text-text">
        {t.settings.title}
      </h2>
      <ReduceMotionToggle />
    </section>
  );
}

function StatusBadge({ status }: { status: ReadingStatus }) {
  const tone =
    status === "completed"
      ? "border-success/60 text-success"
      : status === "failed"
        ? "border-danger/60 text-danger"
        : status === "blocked_safety"
          ? "border-line-strong text-text-muted"
          : "border-gold/60 text-gold";
  return <span className={`rounded-full border px-2.5 py-0.5 text-xs ${tone}`}>{statusLabel(status)}</span>;
}

export function HistoryItemView({ item, onDelete }: { item: ReadingListItem; onDelete: (item: ReadingListItem) => void }) {
  const titleId = `history-item-${item.id}`;
  const density = thumbDensity(item.cards.length);
  const compact = density === "compact";
  return (
    <li data-testid="history-item" className="grid gap-3 rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        <time dateTime={item.created_at} className="text-text-muted tabular-nums">
          {formatReadingDateTime(item.created_at)}
        </time>
        {item.topic ? (
          <span className="rounded-full border border-crystal/60 px-2.5 py-0.5 text-xs text-text">{vi.topics[item.topic]}</span>
        ) : null}
        <span className="text-xs text-text-muted">{vi.spreads[item.spread_type].name}</span>
        {item.is_daily ? <span className="text-xs text-gold">{t.item.daily}</span> : null}
        <StatusBadge status={item.status} />
      </div>
      <Link
        id={titleId}
        href={historyDetailPath(item.id)}
        className="text-base text-text underline-offset-4 hover:text-gold hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold [overflow-wrap:anywhere]"
      >
        {questionExcerpt(item.question)}
      </Link>
      <div className={`flex items-end justify-between gap-3 ${compact ? "flex-wrap" : ""}`}>
        <ul
          aria-label={t.item.cards}
          data-density={density}
          className={compact ? "flex min-w-0 flex-wrap gap-1" : "flex flex-wrap gap-2"}
        >
          {item.cards.map((card) => {
            const reversed = card.orientation === "reversed";
            return (
              <li key={card.display_order} className="grid justify-items-center gap-1">
                <Image
                  src={card.thumb}
                  alt={reversed ? `${card.name_vi}, ${orientationLabel(card.orientation)}` : card.name_vi}
                  width={42}
                  height={72}
                  unoptimized
                  className={`h-auto rounded border border-gold/40 ${compact ? "w-7" : "w-10"} ${reversed ? "rotate-180" : ""}`}
                />
                {reversed ? (
                  <span
                    aria-hidden="true"
                    className={`font-semibold leading-none text-gold ${compact ? "text-[9px]" : "text-[10px]"}`}
                  >
                    {orientationLabel(card.orientation)}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
        <Button
          variant="ghost"
          onClick={() => onDelete(item)}
          aria-describedby={titleId}
          data-testid="history-delete"
          className={compact ? "ms-auto" : undefined}
        >
          {t.item.delete}
        </Button>
      </div>
    </li>
  );
}

export function HistoryEmpty() {
  return (
    <div data-testid="history-empty" className="grid justify-items-center gap-4 rounded-2xl border border-line bg-surface px-6 py-10 text-center">
      <p className="text-xl text-text">{t.empty.title}</p>
      <p className="text-text-muted">{t.empty.body}</p>
      <ButtonLink href="/reading/new" size="lg">
        {t.empty.cta}
      </ButtonLink>
    </div>
  );
}

function MyDataSection() {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [erasing, setErasing] = useState(false);
  const [failed, setFailed] = useState(false);
  const lockRef = useRef(false);
  const inputId = useId();
  const confirmable = canConfirmDeleteAll(typed);

  function openDialog() {
    setTyped("");
    setFailed(false);
    setOpen(true);
  }

  function close() {
    if (lockRef.current) return;
    setOpen(false);
  }

  async function erase() {
    if (!confirmable || lockRef.current) return;
    lockRef.current = true;
    setErasing(true);
    setFailed(false);
    const result = await deleteMyData();
    if (result.ok) {
      // Cookie session đã bị server xoá: tải lại để trang render trạng thái rỗng từ server.
      window.location.reload();
      return;
    }
    lockRef.current = false;
    setErasing(false);
    setFailed(true);
  }

  return (
    <section aria-labelledby="my-data-title" className="grid gap-3 rounded-2xl border border-line bg-surface/60 p-5 sm:p-6">
      <h2 id="my-data-title" className="text-2xl text-text">
        {t.myData.title}
      </h2>
      <p className="text-sm text-text-muted">{t.myData.body}</p>
      <div>
        <Button variant="secondary" onClick={openDialog} data-testid="delete-all-data">
          {t.myData.deleteAll}
        </Button>
      </div>
      <Dialog open={open} onClose={close} title={t.deleteAll.title} description={t.deleteAll.body} closeOnBackdrop={!erasing}>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void erase();
          }}
        >
          <div className="grid gap-1">
            <label htmlFor={inputId} className="text-sm text-text">
              {t.deleteAll.inputLabel(DELETE_ALL_CONFIRM_TEXT)}
            </label>
            <input
              id={inputId}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              data-testid="delete-all-input"
              className="min-h-11 rounded-xl border border-line-strong bg-bg px-3 text-text focus-visible:outline-2 focus-visible:outline-gold"
            />
          </div>
          {failed ? <Alert variant="error">{t.deleteAll.error}</Alert> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={close} disabled={erasing}>
              {t.deleteAll.cancel}
            </Button>
            <Button
              type="submit"
              disabled={!confirmable}
              loading={erasing}
              data-testid="delete-all-confirm"
            >
              {t.deleteAll.confirm}
            </Button>
          </div>
        </form>
      </Dialog>
    </section>
  );
}
