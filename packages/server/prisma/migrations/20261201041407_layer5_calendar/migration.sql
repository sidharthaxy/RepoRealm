-- AlterTable
ALTER TABLE "Issue" ADD COLUMN     "assignees" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "milestoneDueOn" BIGINT,
ADD COLUMN     "milestoneTitle" TEXT;

-- CreateTable
CREATE TABLE "CalendarEvent" (
    "id" TEXT NOT NULL,
    "realmId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "guildSlug" TEXT,
    "ownerId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "start" BIGINT NOT NULL,
    "end" BIGINT,
    "allDay" BOOLEAN NOT NULL,
    "link" TEXT,
    "remindMinutes" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CalendarEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CalendarEvent_realmId_ownerId_start_idx" ON "CalendarEvent"("realmId", "ownerId", "start");

-- CreateIndex
CREATE INDEX "CalendarEvent_realmId_guildSlug_start_idx" ON "CalendarEvent"("realmId", "guildSlug", "start");

-- AddForeignKey
ALTER TABLE "CalendarEvent" ADD CONSTRAINT "CalendarEvent_realmId_fkey" FOREIGN KEY ("realmId") REFERENCES "Realm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarEvent" ADD CONSTRAINT "CalendarEvent_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;
