import { LIFETIME_OFFER } from "../services/customerCycleCatalog";
import { Router, Response, NextFunction } from "express";
import { prismaRead } from "@nexaflow/db";
import { RequestWithAuth } from "../middleware/auth";
import { publicPlan } from "../services/planCatalog.service";
import { CUSTOMER_ANNUAL_CATALOG_REVISION, selectCurrentCustomerCatalogPlans } from "../services/customerCatalogRevision";

import { listPublicPartnerTierTerms } from "../services/partnerProgram.service";
import { blueTickName, blueTickOffer } from "../services/customerBlueTickPricing";

const router = Router();

router.get("/partner-tiers", async (_req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.set("Cache-Control", "public, max-age=60").json({ success: true, data: await listPublicPartnerTierTerms() });
  } catch (err) {
    next(err);
  }
});

const customerAddOns = [
  {
    key: "business-verification",
    name: "Business verification assistance",
    description: "Get help preparing and submitting your Meta Business verification. Meta decides the outcome.",
    priceEnv: "CUSTOMER_ADD_ON_BUSINESS_VERIFICATION_PAISA",
  },
  {
    key: "extra-whatsapp-number",
    name: "Extra WhatsApp number",
    description: "Request capacity for one more WhatsApp number on your account.",
    priceEnv: "CUSTOMER_ADD_ON_WHATSAPP_NUMBER_PAISA",
  },
  {
    key: "extra-agent-seat",
    name: "Extra Agent seat",
    description: "Request one more Agent seat on your account.",
    priceEnv: "CUSTOMER_ADD_ON_AGENT_SEAT_PAISA",
  },
];

router.get("/add-ons", (_req, res) => {
  const data = customerAddOns.flatMap(({ priceEnv, ...addOn }) => {
    const priceInPaisa = Number(process.env[priceEnv]);
    return Number.isSafeInteger(priceInPaisa) && priceInPaisa > 0 && priceInPaisa % 100 === 0
      ? [{ ...addOn, priceInPaisa }]
      : [];
  });
  res.json({ success: true, data: [
    ...data,
    {
      key: "blue-tick",
      name: blueTickName,
      description: "Get help preparing and submitting your WhatsApp badge request. Meta decides eligibility and approval.",
      priceInPaisa: blueTickOffer.amountInPaisa,
      priceIncludesTax: true,
    },
  ] });
});

// GET /api/v1/pricing/plans
// Public plan catalog for the marketing site. SuperAdmin edits the same Plan
// rows from /billing, so changes reflect on the homepage/pricing pages.
router.get(
  "/plans",
  async (_req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const plans = await prismaRead.plan.findMany({
        orderBy: [{ priceInPaisa: "asc" }, { name: "asc" }],
      });

      res.set("Cache-Control", "no-store")
        .set("X-NexaFlow-Catalog-Selector", CUSTOMER_ANNUAL_CATALOG_REVISION)
        .json({ success: true, data: selectCurrentCustomerCatalogPlans(plans).map(plan => ({
          ...publicPlan(plan),
          ...(plan.id === LIFETIME_OFFER.id ? { offerEndsAt: LIFETIME_OFFER.endsAt } : {}),
        })) });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
