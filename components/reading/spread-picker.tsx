// Implements: FR-UI-014, FR-DRAW-010, FR-UI-009 — bước chọn spread: một radiogroup gồm hai nhóm "Nhanh" và "Chuyên sâu"
// lấy từ SPREAD_CONFIG. Mỗi lựa chọn là <input type="radio"> thật trong <label> (Tab vào nhóm, phím mũi tên đổi lựa chọn
// qua cả hai nhóm vì cùng `name`): tên + số lá làm tên truy cập, mục đích (và ghi chú thời gian với spread chuyên sâu)
// làm mô tả. "Xem các vị trí" là <details> nằm ngoài <label>, nên mở danh sách vị trí không chọn spread.
"use client";

import { useId } from "react";
import { spreadPickerText as t } from "@/lib/i18n/spreads";
import { SPREAD_CONFIG, spreadsByGroup, type SpreadGroup, type SpreadType } from "@/modules/reading/spread-config";

export type SpreadPickerProps = {
  /** Spread đang chọn; `null` khi chưa chọn (không radio nào được check). */
  value: SpreadType | null;
  onChange: (type: SpreadType) => void;
  /** `name` chung của các radio; mặc định là id sinh bởi React (duy nhất trên trang). */
  name?: string;
};

const GROUPS: readonly SpreadGroup[] = ["quick", "deep"];

export function SpreadPicker({ value, onChange, name }: SpreadPickerProps) {
  const baseId = useId();
  const groupName = name ?? baseId;
  return (
    <div role="radiogroup" aria-label={t.label} className="grid gap-8">
      {GROUPS.map((group) => {
        const headingId = `${baseId}-${group}`;
        return (
          <div key={group} role="group" aria-labelledby={headingId} className="grid gap-3">
            <h2 id={headingId} className="text-2xl text-text">
              {t.groups[group]}
            </h2>
            <ul className="grid gap-4 sm:grid-cols-2">
              {spreadsByGroup(group).map((type) => (
                <SpreadOption
                  key={type}
                  type={type}
                  idPrefix={`${baseId}-${type}`}
                  name={groupName}
                  checked={value === type}
                  onChange={onChange}
                />
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

type SpreadOptionProps = {
  type: SpreadType;
  idPrefix: string;
  name: string;
  checked: boolean;
  onChange: (type: SpreadType) => void;
};

function SpreadOption({ type, idPrefix, name, checked, onChange }: SpreadOptionProps) {
  const config = SPREAD_CONFIG[type];
  const deep = config.group === "deep";
  const ids = {
    name: `${idPrefix}-name`,
    count: `${idPrefix}-count`,
    purpose: `${idPrefix}-purpose`,
    note: `${idPrefix}-note`,
  };
  return (
    <li className="grid content-start gap-3 rounded-2xl border border-line bg-surface p-5 text-text transition-colors has-checked:border-gold has-checked:bg-surface-raised sm:p-6">
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="radio"
          name={name}
          value={type}
          checked={checked}
          onChange={() => onChange(type)}
          aria-labelledby={`${ids.name} ${ids.count}`}
          aria-describedby={deep ? `${ids.purpose} ${ids.note}` : ids.purpose}
          className="mt-2 size-4 shrink-0 accent-gold"
        />
        <span className="grid min-w-0 flex-1 gap-1">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span id={ids.name} className="font-heading text-2xl font-semibold">
              {config.label}
            </span>
            <span id={ids.count} className="text-sm text-gold">
              {t.cardCount(config.cardCount)}
            </span>
          </span>
          <span id={ids.purpose} className="text-sm text-text-muted">
            {config.purpose}
          </span>
          {deep ? (
            <span id={ids.note} className="text-xs text-crystal">
              {t.deepNote}
            </span>
          ) : null}
        </span>
      </label>
      <details className="text-sm">
        <summary className="cursor-pointer justify-self-start text-crystal underline-offset-4 hover:text-text hover:underline">
          {t.positionsToggle}
          <span className="sr-only">{t.positionsOf(config.label)}</span>
        </summary>
        <ol className="mt-2 grid list-decimal gap-1.5 ps-5 text-text-muted">
          {config.positions.map((position) => (
            <li key={position.key}>
              <span className="text-text">{position.label}</span>: {position.hint}
            </li>
          ))}
        </ol>
      </details>
    </li>
  );
}
