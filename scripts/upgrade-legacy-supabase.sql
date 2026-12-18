-- Existing pre-baseline Udhyana database only. Stop on any error.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '15s';
ALTER TABLE "Product" ADD COLUMN "pointsEligible" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "pointsCost" INTEGER;
ALTER TABLE "GameSession" ADD COLUMN "clientRef" TEXT;
ALTER TABLE "Order"
  ADD COLUMN "clientRef" TEXT,
  ADD COLUMN "subtotalAmount" DOUBLE PRECISION,
  ADD COLUMN "discountAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN "pointsRedeemed" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "pointsEarned" INTEGER NOT NULL DEFAULT 0;
CREATE TABLE "LoyaltyTransaction" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "orderId" TEXT,
    "adminId" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoyaltyTransaction_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "LoyaltyTransaction" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "LoyaltyTransaction" FROM anon, authenticated, PUBLIC;
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");
CREATE UNIQUE INDEX "GameSession_clientRef_key" ON "GameSession"("clientRef");
CREATE UNIQUE INDEX "Order_clientRef_key" ON "Order"("clientRef");
CREATE INDEX "LoyaltyTransaction_userId_idx" ON "LoyaltyTransaction"("userId");
CREATE INDEX "LoyaltyTransaction_createdAt_idx" ON "LoyaltyTransaction"("createdAt");
ALTER TABLE "LoyaltyTransaction" ADD CONSTRAINT "LoyaltyTransaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
COMMIT;
