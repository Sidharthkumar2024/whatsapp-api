CREATE TABLE "SubscriptionLifecycleEmail" (
    "id" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "planName" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "availableAt" TIMESTAMP(3) NOT NULL,
    "claimedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "outcome" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "SubscriptionLifecycleEmail_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SubscriptionLifecycleEmail_completedAt_availableAt_id_idx"
    ON "SubscriptionLifecycleEmail"("completedAt", "availableAt", "id");
CREATE INDEX "SubscriptionLifecycleEmail_subscriptionId_idx"
    ON "SubscriptionLifecycleEmail"("subscriptionId");
CREATE INDEX "Subscription_status_currentPeriodEnd_id_idx"
    ON "Subscription"("status", "currentPeriodEnd", "id");

ALTER TABLE "SubscriptionLifecycleEmail" ADD CONSTRAINT "SubscriptionLifecycleEmail_subscriptionId_fkey"
    FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;
