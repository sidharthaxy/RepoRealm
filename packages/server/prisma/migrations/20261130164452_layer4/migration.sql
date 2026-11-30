-- CreateTable
CREATE TABLE "AgentCommitClaim" (
    "repoId" INTEGER NOT NULL,
    "commitSha" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentCommitClaim_pkey" PRIMARY KEY ("repoId","commitSha")
);

-- AddForeignKey
ALTER TABLE "AgentCommitClaim" ADD CONSTRAINT "AgentCommitClaim_repoId_fkey" FOREIGN KEY ("repoId") REFERENCES "Repo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
