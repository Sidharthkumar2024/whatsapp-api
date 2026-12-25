-- Plans larger than a partner tier's account price can carry their own yearly partner price.
ALTER TABLE "Plan" ADD COLUMN "partnerYearlyPricePaise" INTEGER;
