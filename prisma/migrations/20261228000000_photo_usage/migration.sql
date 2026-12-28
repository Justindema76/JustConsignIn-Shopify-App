-- CreateTable
CREATE TABLE "PhotoUsage" (
    "shop" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "used" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PhotoUsage_pkey" PRIMARY KEY ("shop","month")
);
