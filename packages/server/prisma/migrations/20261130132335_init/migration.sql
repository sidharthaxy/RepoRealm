-- CreateTable
CREATE TABLE "Player" (
    "id" TEXT NOT NULL,
    "githubId" INTEGER NOT NULL,
    "login" TEXT NOT NULL,
    "name" TEXT,
    "avatarUrl" TEXT,
    "className" TEXT,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Player_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Realm" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "githubAccountId" INTEGER NOT NULL,
    "login" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "installationId" INTEGER,
    "syncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Realm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrgMember" (
    "realmId" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,

    CONSTRAINT "OrgMember_pkey" PRIMARY KEY ("realmId","playerId")
);

-- CreateTable
CREATE TABLE "Guild" (
    "id" TEXT NOT NULL,
    "realmId" TEXT NOT NULL,
    "githubTeamId" INTEGER,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "privacy" TEXT NOT NULL,
    "foyer" TEXT NOT NULL DEFAULT 'open',
    "openLabels" TEXT[] DEFAULT ARRAY['good first issue', 'help wanted']::TEXT[],
    "slackUrl" TEXT,
    "color" TEXT NOT NULL,

    CONSTRAINT "Guild_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuildMember" (
    "guildId" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "role" TEXT NOT NULL,

    CONSTRAINT "GuildMember_pkey" PRIMARY KEY ("guildId","playerId")
);

-- CreateTable
CREATE TABLE "Repo" (
    "id" INTEGER NOT NULL,
    "realmId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "defaultBranch" TEXT NOT NULL,
    "private" BOOLEAN NOT NULL DEFAULT true,
    "tree" JSONB,
    "treeSha" TEXT,
    "treeAt" TIMESTAMP(3),

    CONSTRAINT "Repo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuildRepo" (
    "guildId" TEXT NOT NULL,
    "repoId" INTEGER NOT NULL,

    CONSTRAINT "GuildRepo_pkey" PRIMARY KEY ("guildId","repoId")
);

-- CreateTable
CREATE TABLE "RepoAccess" (
    "playerId" TEXT NOT NULL,
    "repoId" INTEGER NOT NULL,
    "level" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RepoAccess_pkey" PRIMARY KEY ("playerId","repoId")
);

-- CreateTable
CREATE TABLE "RepoToken" (
    "id" TEXT NOT NULL,
    "realmId" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "RepoToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TestFileState" (
    "repoId" INTEGER NOT NULL,
    "testFile" TEXT NOT NULL,
    "lastRunAt" BIGINT NOT NULL,
    "lastRunId" TEXT NOT NULL,

    CONSTRAINT "TestFileState_pkey" PRIMARY KEY ("repoId","testFile")
);

-- CreateTable
CREATE TABLE "Ghost" (
    "repoId" INTEGER NOT NULL,
    "testId" TEXT NOT NULL,
    "testFile" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "claimantId" TEXT,
    "claimedAt" TIMESTAMP(3),

    CONSTRAINT "Ghost_pkey" PRIMARY KEY ("repoId","testId")
);

-- CreateTable
CREATE TABLE "LintFile" (
    "repoId" INTEGER NOT NULL,
    "filePath" TEXT NOT NULL,
    "errorCount" INTEGER NOT NULL,
    "lastRunAt" BIGINT NOT NULL,
    "lastRunId" TEXT NOT NULL,

    CONSTRAINT "LintFile_pkey" PRIMARY KEY ("repoId","filePath")
);

-- CreateTable
CREATE TABLE "ProcessedDelivery" (
    "deliveryId" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProcessedDelivery_pkey" PRIMARY KEY ("deliveryId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Player_githubId_key" ON "Player"("githubId");

-- CreateIndex
CREATE UNIQUE INDEX "Realm_githubAccountId_key" ON "Realm"("githubAccountId");

-- CreateIndex
CREATE INDEX "OrgMember_playerId_idx" ON "OrgMember"("playerId");

-- CreateIndex
CREATE UNIQUE INDEX "Guild_realmId_slug_key" ON "Guild"("realmId", "slug");

-- CreateIndex
CREATE INDEX "GuildMember_playerId_idx" ON "GuildMember"("playerId");

-- CreateIndex
CREATE UNIQUE INDEX "Repo_realmId_name_key" ON "Repo"("realmId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "RepoToken_tokenHash_key" ON "RepoToken"("tokenHash");

-- CreateIndex
CREATE INDEX "RepoToken_playerId_idx" ON "RepoToken"("playerId");

-- AddForeignKey
ALTER TABLE "OrgMember" ADD CONSTRAINT "OrgMember_realmId_fkey" FOREIGN KEY ("realmId") REFERENCES "Realm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgMember" ADD CONSTRAINT "OrgMember_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Guild" ADD CONSTRAINT "Guild_realmId_fkey" FOREIGN KEY ("realmId") REFERENCES "Realm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuildMember" ADD CONSTRAINT "GuildMember_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuildMember" ADD CONSTRAINT "GuildMember_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Repo" ADD CONSTRAINT "Repo_realmId_fkey" FOREIGN KEY ("realmId") REFERENCES "Realm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuildRepo" ADD CONSTRAINT "GuildRepo_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuildRepo" ADD CONSTRAINT "GuildRepo_repoId_fkey" FOREIGN KEY ("repoId") REFERENCES "Repo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepoAccess" ADD CONSTRAINT "RepoAccess_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepoAccess" ADD CONSTRAINT "RepoAccess_repoId_fkey" FOREIGN KEY ("repoId") REFERENCES "Repo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepoToken" ADD CONSTRAINT "RepoToken_realmId_fkey" FOREIGN KEY ("realmId") REFERENCES "Realm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepoToken" ADD CONSTRAINT "RepoToken_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestFileState" ADD CONSTRAINT "TestFileState_repoId_fkey" FOREIGN KEY ("repoId") REFERENCES "Repo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ghost" ADD CONSTRAINT "Ghost_repoId_fkey" FOREIGN KEY ("repoId") REFERENCES "Repo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LintFile" ADD CONSTRAINT "LintFile_repoId_fkey" FOREIGN KEY ("repoId") REFERENCES "Repo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
