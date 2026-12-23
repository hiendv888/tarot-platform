// Implements: FR-HIST-001, FR-HIST-007
// Query của GET /api/v1/readings. Param lạ (kể cả `user_id`) bị strip — chủ sở hữu chỉ lấy từ session (R9).
import { z } from "zod";
import { TOPICS } from "@/modules/reading/schemas";
import { decodeCursor, LIST_LIMIT_MAX } from "./reading-repository";

export const LIST_LIMIT_DEFAULT = 20;

export const listReadingsQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(LIST_LIMIT_MAX).default(LIST_LIMIT_DEFAULT),
    cursor: z
      .string()
      .max(200)
      .refine((c) => decodeCursor(c) !== null, { message: "invalid cursor" })
      .optional(),
    topic: z.enum(TOPICS).optional(),
    /** `desc` = mới nhất trước (mặc định), `asc` = cũ nhất trước (FR-HIST-007). */
    order: z.enum(["desc", "asc"]).default("desc"),
  })
  .strip();

export type ListReadingsQuery = z.infer<typeof listReadingsQuerySchema>;
