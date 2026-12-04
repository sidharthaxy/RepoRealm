-- AlterTable
ALTER TABLE "Player" ADD COLUMN     "googleSub" TEXT,
ALTER COLUMN "githubId" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Player_googleSub_key" ON "Player"("googleSub");

