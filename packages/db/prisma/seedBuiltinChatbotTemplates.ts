import { readFile } from "node:fs/promises";
import type { PrismaClient } from "@prisma/client";

const migrations = [
  "20261113210000_builtin_chatbot_templates",
  "20261113220000_expand_chatbot_starter_catalog",
  "20261113230000_industry_chatbot_starters",
] as const;

export async function seedBuiltinChatbotTemplates(prisma: PrismaClient): Promise<number> {
  const statements = await Promise.all(migrations.map(migration =>
    readFile(new URL(`./production-migrations/${migration}/migration.sql`, import.meta.url), "utf8"),
  ));
  return prisma.$transaction(async tx => {
    let added = 0;
    for (const sql of statements) {
      // These fixed migrations insert reference data and preserve existing slugs.
      added += await tx.$executeRawUnsafe(sql);
    }
    return added;
  });
}
