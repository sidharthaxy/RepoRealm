-- AlterTable
ALTER TABLE "Guild" ADD COLUMN     "leaderboard" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "LootGrant" (
    "repoId" INTEGER NOT NULL,
    "commitSha" TEXT NOT NULL,
    "playerId" TEXT,
    "room" TEXT NOT NULL,
    "chestId" TEXT NOT NULL,
    "buffUntil" TIMESTAMP(3) NOT NULL,
    "chestUntil" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LootGrant_pkey" PRIMARY KEY ("repoId","commitSha")
);

-- AddForeignKey
ALTER TABLE "LootGrant" ADD CONSTRAINT "LootGrant_repoId_fkey" FOREIGN KEY ("repoId") REFERENCES "Repo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
