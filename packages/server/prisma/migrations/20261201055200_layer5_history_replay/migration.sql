-- AlterTable
ALTER TABLE "Repo" ADD COLUMN     "headSha" TEXT;

-- CreateTable
CREATE TABLE "CryptSnapshot" (
    "repoId" INTEGER NOT NULL,
    "commitSha" TEXT NOT NULL,
    "enemies" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CryptSnapshot_pkey" PRIMARY KEY ("repoId","commitSha")
);

-- AddForeignKey
ALTER TABLE "CryptSnapshot" ADD CONSTRAINT "CryptSnapshot_repoId_fkey" FOREIGN KEY ("repoId") REFERENCES "Repo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
