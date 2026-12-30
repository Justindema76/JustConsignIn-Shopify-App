-- CreateTable
CREATE TABLE "SavedCheck" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "answer" JSONB NOT NULL,
    "state" TEXT NOT NULL,
    "details" TEXT NOT NULL DEFAULT '',
    "photos" JSONB NOT NULL DEFAULT '[]',
    "asking" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SavedCheck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SavedCheck_shop_updatedAt_idx" ON "SavedCheck"("shop", "updatedAt");
