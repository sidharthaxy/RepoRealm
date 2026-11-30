-- CreateTable
CREATE TABLE "Issue" (
    "repoId" INTEGER NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "labels" TEXT[],
    "roomHint" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "updatedAt" BIGINT NOT NULL,
    "version" TEXT NOT NULL,
    "closedBy" TEXT,
    "closedAt" BIGINT,
    "claimantId" TEXT,
    "claimedAt" TIMESTAMP(3),

    CONSTRAINT "Issue_pkey" PRIMARY KEY ("repoId","number")
);

-- CreateTable
CREATE TABLE "PullRequest" (
    "repoId" INTEGER NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "toDefault" BOOLEAN NOT NULL,
    "headSha" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "updatedAt" BIGINT NOT NULL,
    "version" TEXT NOT NULL,
    "lastRunAt" BIGINT,
    "lastRunId" TEXT,
    "failing" JSONB,
    "fallbackChecks" INTEGER,
    "hp" INTEGER NOT NULL,
    "maxHp" INTEGER NOT NULL,
    "status" TEXT NOT NULL,

    CONSTRAINT "PullRequest_pkey" PRIMARY KEY ("repoId","number")
);

-- CreateTable
CREATE TABLE "XpEvent" (
    "id" TEXT NOT NULL,
    "realmId" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "XpEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Trophy" (
    "id" TEXT NOT NULL,
    "realmId" TEXT NOT NULL,
    "guildSlug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Trophy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatMessage" (
    "id" TEXT NOT NULL,
    "realmId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "senderName" TEXT NOT NULL,
    "senderId" TEXT,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NoticePost" (
    "id" TEXT NOT NULL,
    "realmId" TEXT NOT NULL,
    "guildSlug" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NoticePost_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "XpEvent_realmId_playerId_idx" ON "XpEvent"("realmId", "playerId");

-- CreateIndex
CREATE UNIQUE INDEX "XpEvent_realmId_eventKey_key" ON "XpEvent"("realmId", "eventKey");

-- CreateIndex
CREATE INDEX "Trophy_realmId_guildSlug_idx" ON "Trophy"("realmId", "guildSlug");

-- CreateIndex
CREATE INDEX "ChatMessage_realmId_channel_createdAt_idx" ON "ChatMessage"("realmId", "channel", "createdAt");

-- CreateIndex
CREATE INDEX "NoticePost_realmId_createdAt_idx" ON "NoticePost"("realmId", "createdAt");

-- AddForeignKey
ALTER TABLE "Issue" ADD CONSTRAINT "Issue_repoId_fkey" FOREIGN KEY ("repoId") REFERENCES "Repo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PullRequest" ADD CONSTRAINT "PullRequest_repoId_fkey" FOREIGN KEY ("repoId") REFERENCES "Repo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "XpEvent" ADD CONSTRAINT "XpEvent_realmId_fkey" FOREIGN KEY ("realmId") REFERENCES "Realm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trophy" ADD CONSTRAINT "Trophy_realmId_fkey" FOREIGN KEY ("realmId") REFERENCES "Realm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_realmId_fkey" FOREIGN KEY ("realmId") REFERENCES "Realm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NoticePost" ADD CONSTRAINT "NoticePost_realmId_fkey" FOREIGN KEY ("realmId") REFERENCES "Realm"("id") ON DELETE CASCADE ON UPDATE CASCADE;
