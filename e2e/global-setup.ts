import { PrismaClient } from "@prisma/client";

// Repeated local runs come from one IP and would trip the (correct) signup/login rate limits.
// Clear the counters so each run starts fresh. Never point E2E tests at a production database.
export default async function globalSetup() {
  const db = new PrismaClient();
  try {
    await db.rateLimit.deleteMany();
    // The two-step e2e test turns it on for this demo staff account; start each run with it off.
    await db.user.updateMany({ where: { email: "marketing@otakubazaar.test" }, data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodeHashes: [] } });
  } finally {
    await db.$disconnect();
  }
}
