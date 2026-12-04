-- CreateTable
CREATE TABLE "CrierEvent" (
    "id" TEXT NOT NULL,
    "repoId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "at" BIGINT NOT NULL,

    CONSTRAINT "CrierEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CrierEvent_repoId_at_idx" ON "CrierEvent"("repoId", "at");

-- CreateIndex
CREATE INDEX "CrierEvent_at_idx" ON "CrierEvent"("at");

-- AddForeignKey
ALTER TABLE "CrierEvent" ADD CONSTRAINT "CrierEvent_repoId_fkey" FOREIGN KEY ("repoId") REFERENCES "Repo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
