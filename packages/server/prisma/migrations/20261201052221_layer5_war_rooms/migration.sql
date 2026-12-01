-- CreateTable
CREATE TABLE "Alliance" (
    "id" TEXT NOT NULL,
    "realmId" TEXT NOT NULL,
    "guildA" TEXT NOT NULL,
    "guildB" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "label" TEXT,
    "status" TEXT NOT NULL DEFAULT 'proposed',
    "proposedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "Alliance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Alliance_realmId_status_idx" ON "Alliance"("realmId", "status");

-- AddForeignKey
ALTER TABLE "Alliance" ADD CONSTRAINT "Alliance_realmId_fkey" FOREIGN KEY ("realmId") REFERENCES "Realm"("id") ON DELETE CASCADE ON UPDATE CASCADE;
