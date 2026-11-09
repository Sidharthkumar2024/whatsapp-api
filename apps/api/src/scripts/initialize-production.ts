import { readFileSync } from "node:fs";
import bcrypt from "bcryptjs";
import { prisma } from "@nexaflow/db";
import { z } from "zod";
import { publishCustomerLaunchPlans } from "../services/customerLaunchPlans.service";

const starterPlan = {
  name: "STARTER",
  displayName: "Free Forever",
  description: "Start with a free workspace for your contacts and team inbox. No card is required at signup.",
  priceInPaisa: 0,
  billingCycle: "monthly",
  messageQuota: 1_000_000,
  contactLimit: 100,
  agentLimit: 1,
  aiCreditsPerMonth: 50,
  campaignLimit: 1,
  connectedNumberLimit: 1,
} as const;

const ownerInput = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(16).refine((password) => Buffer.byteLength(password) <= 72),
});

async function initialize() {
  if (process.env.NODE_ENV !== "production" || process.env.NEXAFLOW_SCHEMA_MODE !== "external") {
    throw new Error("Use this command in the production deployment container after migrations.");
  }
  const mode = process.argv[2];
  if (mode !== "--ensure" && mode !== "--create-owner" && mode !== "--publish-customer-plans") {
    throw new Error("Unknown initialization mode.");
  }

  let credentials: { email: string; passwordHash: string } | undefined;
  if (mode === "--create-owner") {
    const lines = readFileSync(0, "utf8").split("\n");
    const [email, password, trailing] = lines;
    const input = ownerInput.safeParse({ email, password });
    if (!input.success || lines.length !== 3 || trailing !== "") {
      throw new Error("Provide an email and a password of at least 16 characters and at most 72 bytes.");
    }
    credentials = { email: input.data.email, passwordHash: await bcrypt.hash(input.data.password, 12) };
  }

  const status = await prisma.$transaction(async (tx) => {
    const activeAdmin = await tx.user.findFirst({
      where: {
        role: "SUPER_ADMIN", status: "ACTIVE", emailVerified: { not: null },
        AND: [
          { OR: [{ platformRole: "OWNER" }, { platformRole: null }] },
          { OR: [{ tenantId: null }, { tenant: { status: "ACTIVE" } }] },
        ],
      },
      select: { id: true },
    });
    if (!activeAdmin) {
      const existingAdmin = await tx.user.findFirst({ where: { role: "SUPER_ADMIN" }, select: { id: true } });
      if (existingAdmin) return "recovery_required" as const;
      if (!credentials) return "owner_required" as const;

      const taken = await tx.user.findFirst({
        where: { email: { equals: credentials.email, mode: "insensitive" } },
        select: { id: true },
      });
      if (taken) return "email_taken" as const;

      const platform = await tx.tenant.upsert({
        where: { domain: "platform.nexaflow.local" },
        update: {},
        create: { name: "NexaFlow Platform", domain: "platform.nexaflow.local", type: "DIRECT", status: "ACTIVE" },
      });
      if (platform.type !== "DIRECT" || platform.status !== "ACTIVE") return "recovery_required" as const;

      await tx.user.create({ data: {
        email: credentials.email,
        password: credentials.passwordHash,
        name: "Platform Owner",
        role: "SUPER_ADMIN",
        platformRole: "OWNER",
        status: "ACTIVE",
        emailVerified: new Date(),
        tenantId: platform.id,
      } });
    }

    if (mode === "--publish-customer-plans" && activeAdmin) {
      await publishCustomerLaunchPlans(tx, activeAdmin.id);
      return "catalog_ready" as const;
    }

    const freePlan = await tx.plan.findFirst({ where: { name: "STARTER", priceInPaisa: 0 }, select: { id: true } });
    if (!freePlan) await tx.plan.create({ data: starterPlan });
    return activeAdmin ? "ready" as const : "created" as const;
  }, { isolationLevel: "Serializable" });

  if (status === "owner_required") {
    process.exitCode = 3;
  } else if (status === "recovery_required") {
    throw new Error("Platform administrator recovery is required for this database.");
  } else if (status === "email_taken") {
    throw new Error("That email address is already used. Choose another owner address.");
  } else if (status === "catalog_ready") {
    console.log("Production customer plan catalog ready.");
  } else {
    console.log(status === "created" ? "Production owner and Free plan ready." : "Production admin and Free plan ready.");
  }
}

initialize()
  .catch((error: unknown) => {
    const message = error instanceof Error && error.constructor === Error
      ? error.message
      : "Database initialization failed. Check the migration and database status before retrying.";
    console.error(message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
