-- CreateEnum
CREATE TYPE "ReadingStatus" AS ENUM ('PENDING', 'INTERPRETING', 'COMPLETED', 'FAILED', 'BLOCKED_SAFETY');

-- CreateEnum
CREATE TYPE "AiRequestType" AS ENUM ('initial_interpretation', 'follow_up');

-- CreateEnum
CREATE TYPE "AiRequestStatus" AS ENUM ('SUCCEEDED', 'FAILED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_active_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "preferences" JSONB NOT NULL DEFAULT '{}',
    "user_summary" TEXT,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tarot_cards" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "name_vi" TEXT NOT NULL,
    "arcana" TEXT NOT NULL,
    "suit" TEXT,
    "number" INTEGER NOT NULL,
    "image_url" TEXT NOT NULL,
    "thumb_url" TEXT NOT NULL,
    "keywords" JSONB NOT NULL,
    "meanings" JSONB NOT NULL,
    "description" TEXT NOT NULL,
    "source_reference" JSONB NOT NULL,
    "content_version" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "tarot_cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "readings" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "question" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "spread_type" TEXT NOT NULL,
    "spread_version" INTEGER NOT NULL,
    "content_version" TEXT NOT NULL,
    "status" "ReadingStatus" NOT NULL DEFAULT 'PENDING',
    "is_daily" BOOLEAN NOT NULL DEFAULT false,
    "daily_date" DATE,
    "interpretation" JSONB,
    "prompt_version" TEXT,
    "model" TEXT,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "cached_tokens" INTEGER,
    "failure_count" INTEGER NOT NULL DEFAULT 0,
    "last_error_code" TEXT,
    "interpret_started_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "readings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reading_cards" (
    "id" UUID NOT NULL,
    "reading_id" UUID NOT NULL,
    "card_id" TEXT NOT NULL,
    "position" TEXT NOT NULL,
    "orientation" TEXT NOT NULL,
    "display_order" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "reading_cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversation_messages" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "reading_id" UUID,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "idempotency_key" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversation_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_requests" (
    "id" UUID NOT NULL,
    "reading_id" UUID,
    "user_id" UUID,
    "request_type" "AiRequestType" NOT NULL,
    "idempotency_key" TEXT,
    "attempt" INTEGER NOT NULL,
    "prompt_version" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cached_tokens" INTEGER NOT NULL DEFAULT 0,
    "latency_ms" INTEGER NOT NULL,
    "status" "AiRequestStatus" NOT NULL,
    "error_code" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_limit_hits" (
    "key" TEXT NOT NULL,
    "window_start" TIMESTAMPTZ(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "rate_limit_hits_pkey" PRIMARY KEY ("key","window_start")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_sessions_token_hash_key" ON "user_sessions"("token_hash");

-- CreateIndex
CREATE INDEX "user_sessions_user_id_idx" ON "user_sessions"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "tarot_cards_slug_key" ON "tarot_cards"("slug");

-- CreateIndex
CREATE INDEX "readings_user_id_created_at_idx" ON "readings"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "readings_user_id_topic_created_at_idx" ON "readings"("user_id", "topic", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "readings_user_id_daily_date_key" ON "readings"("user_id", "daily_date");

-- CreateIndex
CREATE INDEX "reading_cards_reading_id_idx" ON "reading_cards"("reading_id");

-- CreateIndex
CREATE UNIQUE INDEX "reading_cards_reading_id_display_order_key" ON "reading_cards"("reading_id", "display_order");

-- CreateIndex
CREATE UNIQUE INDEX "reading_cards_reading_id_card_id_key" ON "reading_cards"("reading_id", "card_id");

-- CreateIndex
CREATE INDEX "conversation_messages_user_id_created_at_idx" ON "conversation_messages"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "conversation_messages_reading_id_created_at_idx" ON "conversation_messages"("reading_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "conversation_messages_reading_id_idempotency_key_role_key" ON "conversation_messages"("reading_id", "idempotency_key", "role");

-- CreateIndex
CREATE INDEX "ai_requests_user_id_created_at_idx" ON "ai_requests"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_requests_created_at_idx" ON "ai_requests"("created_at");

-- CreateIndex
CREATE INDEX "ai_requests_reading_id_idx" ON "ai_requests"("reading_id");

-- CreateIndex
CREATE INDEX "rate_limit_hits_window_start_idx" ON "rate_limit_hits"("window_start");

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "readings" ADD CONSTRAINT "readings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reading_cards" ADD CONSTRAINT "reading_cards_reading_id_fkey" FOREIGN KEY ("reading_id") REFERENCES "readings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reading_cards" ADD CONSTRAINT "reading_cards_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "tarot_cards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_messages" ADD CONSTRAINT "conversation_messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_messages" ADD CONSTRAINT "conversation_messages_reading_id_fkey" FOREIGN KEY ("reading_id") REFERENCES "readings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_requests" ADD CONSTRAINT "ai_requests_reading_id_fkey" FOREIGN KEY ("reading_id") REFERENCES "readings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_requests" ADD CONSTRAINT "ai_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Bổ sung ngoài Prisma (specs/DESIGN.md §2)
-- ---------------------------------------------------------------------------
ALTER TABLE "reading_cards" ADD CONSTRAINT "reading_cards_orientation_check" CHECK ("orientation" IN ('upright', 'reversed'));
ALTER TABLE "readings" ADD CONSTRAINT "readings_spread_type_check" CHECK ("spread_type" IN ('one_card', 'three_cards'));
ALTER TABLE "readings" ADD CONSTRAINT "readings_topic_check" CHECK ("topic" IN ('love', 'career', 'finance', 'family', 'general'));
ALTER TABLE "conversation_messages" ADD CONSTRAINT "conversation_messages_role_check" CHECK ("role" IN ('user', 'assistant'));
ALTER TABLE "tarot_cards" ADD CONSTRAINT "tarot_cards_arcana_check" CHECK ("arcana" IN ('major', 'minor'));

-- Chặn Supabase Data API (PostgREST) đọc/ghi qua anon key: bật RLS, không tạo policy (R5, NFR-SEC-006).
-- Prisma kết nối bằng role chủ bảng nên không bị ảnh hưởng.
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tarot_cards" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "readings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "reading_cards" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "conversation_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ai_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "rate_limit_hits" ENABLE ROW LEVEL SECURITY;
