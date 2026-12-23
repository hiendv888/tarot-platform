// Implements: FR-USER-001, FR-USER-003, FR-USER-005, FR-USER-006, FR-USER-008
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createSession, MAX_ACTIVE_SESSIONS, resolveSession, revokeSession } from "@/modules/user/session-service";
import { generateToken, hashToken } from "@/modules/user/session-token";
import { closeDb, resetDb, testDb } from "@/tests/helpers/db";

const db = testDb();
const secret = "integration-session-secret-0123456789abcdef";
const T0 = new Date("2026-12-23T10:00:00.000Z");
const at = (offsetSec: number) => new Date(T0.getTime() + offsetSec * 1000);
const DAY = 24 * 3600;

beforeEach(async () => {
  await resetDb(db);
});
afterAll(async () => {
  await closeDb();
});

describe("session service", () => {
  it("creates a user + session storing only the HMAC of the token", async () => {
    const s = await createSession(db, { secret, now: T0 });
    expect(s.userCreated).toBe(true);
    expect(s.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await db.user.count()).toBe(1);
    const rows = await db.userSession.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).toBe(hashToken(s.token, secret));
    expect(rows[0].tokenHash).not.toBe(s.token);
    expect(rows[0].userId).toBe(s.userId);
    expect(rows[0].expiresAt.toISOString()).toBe(at(365 * DAY).toISOString());
    expect(rows[0].revokedAt).toBeNull();
  });

  it("resolves a valid token to its user", async () => {
    const s = await createSession(db, { secret, now: T0 });
    const resolved = await resolveSession(db, s.token, { secret, now: at(60) });
    expect(resolved).toEqual({ sessionId: s.sessionId, user: { id: s.userId } });
  });

  it("returns null for missing, malformed, unknown or wrong-secret tokens", async () => {
    const s = await createSession(db, { secret, now: T0 });
    expect(await resolveSession(db, undefined, { secret, now: at(1) })).toBeNull();
    expect(await resolveSession(db, "", { secret, now: at(1) })).toBeNull();
    expect(await resolveSession(db, "not-a-token", { secret, now: at(1) })).toBeNull();
    expect(await resolveSession(db, generateToken(), { secret, now: at(1) })).toBeNull();
    expect(await resolveSession(db, s.token, { secret: `${secret}-rotated`, now: at(1) })).toBeNull();
  });

  it("returns null for a revoked session", async () => {
    const s = await createSession(db, { secret, now: T0 });
    expect(await revokeSession(db, s.sessionId, { now: at(5) })).toBe(true);
    expect(await resolveSession(db, s.token, { secret, now: at(10) })).toBeNull();
    // Thu hồi lần hai là no-op, không ghi đè revoked_at.
    expect(await revokeSession(db, s.sessionId, { now: at(20) })).toBe(false);
    const row = await db.userSession.findUniqueOrThrow({ where: { id: s.sessionId } });
    expect(row.revokedAt?.toISOString()).toBe(at(5).toISOString());
  });

  it("returns null for an expired session", async () => {
    const s = await createSession(db, { secret, now: T0 });
    expect(await resolveSession(db, s.token, { secret, now: at(365 * DAY - 1) })).not.toBeNull();
    expect(await resolveSession(db, s.token, { secret, now: at(365 * DAY) })).toBeNull();
  });

  it("revokes the oldest session when a 6th is created for the same user", async () => {
    const first = await createSession(db, { secret, now: T0 });
    const sessions = [first];
    for (let i = 1; i < MAX_ACTIVE_SESSIONS; i++) {
      sessions.push(await createSession(db, { secret, userId: first.userId, now: at(i * 60) }));
    }
    expect(sessions.every((s) => !s.userCreated || s === first)).toBe(true);
    const active = () => db.userSession.count({ where: { userId: first.userId, revokedAt: null } });
    expect(await active()).toBe(5);

    const sixth = await createSession(db, { secret, userId: first.userId, now: at(600) });
    expect(sixth.userCreated).toBe(false);
    expect(await active()).toBe(5);
    expect(await resolveSession(db, first.token, { secret, now: at(601) })).toBeNull();
    expect(await resolveSession(db, sessions[1].token, { secret, now: at(601) })).not.toBeNull();
    expect(await resolveSession(db, sixth.token, { secret, now: at(601) })).not.toBeNull();
    expect(await db.user.count()).toBe(1);
  });

  it("does not count expired or revoked sessions towards the limit of 5", async () => {
    const first = await createSession(db, { secret, now: T0 });
    await revokeSession(db, first.sessionId, { now: at(1) });
    const kept = [];
    for (let i = 1; i <= MAX_ACTIVE_SESSIONS; i++) {
      kept.push(await createSession(db, { secret, userId: first.userId, now: at(i * 60) }));
    }
    for (const s of kept) expect(await resolveSession(db, s.token, { secret, now: at(3600) })).not.toBeNull();
  });

  it("updates last_active_at at most once per hour", async () => {
    const s = await createSession(db, { secret, now: T0 });
    await db.user.update({ where: { id: s.userId }, data: { lastActiveAt: T0 } });
    const lastActive = async () => (await db.user.findUniqueOrThrow({ where: { id: s.userId } })).lastActiveAt.toISOString();

    await resolveSession(db, s.token, { secret, now: at(10 * 60) });
    expect(await lastActive()).toBe(T0.toISOString());

    await resolveSession(db, s.token, { secret, now: at(2 * 3600) });
    expect(await lastActive()).toBe(at(2 * 3600).toISOString());

    await resolveSession(db, s.token, { secret, now: at(2 * 3600 + 59 * 60) });
    expect(await lastActive()).toBe(at(2 * 3600).toISOString());
  });
});
