-- CreateTable
CREATE TABLE "PhotoCost" (
    "id" SERIAL NOT NULL,
    "shop" TEXT NOT NULL,
    "cost" INTEGER NOT NULL,
    "searches" INTEGER NOT NULL,
    "photos" INTEGER NOT NULL,
    "finished" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhotoCost_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PhotoCost_createdAt_idx" ON "PhotoCost"("createdAt");

