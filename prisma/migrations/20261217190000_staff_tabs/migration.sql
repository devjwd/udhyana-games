ALTER TABLE "GameSession"
 ADD COLUMN "addons" JSONB NOT NULL DEFAULT '[]',
 ADD COLUMN "tabVersion" INTEGER NOT NULL DEFAULT 0,
 ADD COLUMN "gameTitle" TEXT,
 ADD COLUMN "pausedAt" TIMESTAMP(3),
 ADD COLUMN "pausedMs" INTEGER NOT NULL DEFAULT 0;
CREATE INDEX "Waitlist_station_order" ON "Waitlist" ("requested","status","createdAt","id");
