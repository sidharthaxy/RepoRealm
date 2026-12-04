-- AlterTable
ALTER TABLE "OrgMember" ADD COLUMN     "admin" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Repo" ADD COLUMN     "keeperId" TEXT,
ADD COLUMN     "keeperSetBy" TEXT;

-- AddForeignKey
ALTER TABLE "Repo" ADD CONSTRAINT "Repo_keeperId_fkey" FOREIGN KEY ("keeperId") REFERENCES "Player"("id") ON DELETE SET NULL ON UPDATE CASCADE;
