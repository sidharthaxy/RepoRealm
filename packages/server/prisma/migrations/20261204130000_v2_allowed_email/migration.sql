-- AlterTable
ALTER TABLE "Player" ADD COLUMN     "email" TEXT;

-- CreateTable
CREATE TABLE "AllowedEmail" (
    "id" TEXT NOT NULL,
    "realmId" TEXT NOT NULL,
    "pattern" TEXT NOT NULL,
    "guildId" TEXT,
    "addedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usedBy" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "AllowedEmail_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AllowedEmail_pattern_idx" ON "AllowedEmail"("pattern");

-- CreateIndex
CREATE INDEX "AllowedEmail_realmId_idx" ON "AllowedEmail"("realmId");

-- AddForeignKey
ALTER TABLE "AllowedEmail" ADD CONSTRAINT "AllowedEmail_realmId_fkey" FOREIGN KEY ("realmId") REFERENCES "Realm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AllowedEmail" ADD CONSTRAINT "AllowedEmail_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE;

