-- CreateTable
CREATE TABLE "PhotoCredit" (
    "shop" TEXT NOT NULL,
    "left" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PhotoCredit_pkey" PRIMARY KEY ("shop")
);

-- CreateTable
CREATE TABLE "PhotoPack" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "checks" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'sending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhotoPack_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PhotoPack_shop_createdAt_idx" ON "PhotoPack"("shop", "createdAt");
