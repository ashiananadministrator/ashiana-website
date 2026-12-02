import { Prisma, PrismaClient, type UserRole } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  ashianaPrisma?: PrismaClient;
};

export const prisma: PrismaClient =
  globalForPrisma.ashianaPrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.ashianaPrisma = prisma;
}

export interface RlsSessionContext {
  userId?: string | null;
  role: UserRole | "SYSTEM_INTERNAL" | "ANONYMOUS";
  flatId?: string | null;
}

/**
 * Executes database operations inside a transaction with PostgreSQL RLS session variables
 * set locally via parameterized `set_config(..., true)`.
 */
export async function withRlsContext<T>(
  ctx: RlsSessionContext,
  fn: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_user_id', ${ctx.userId ?? ""}, true)`;
    await tx.$executeRaw`SELECT set_config('app.current_user_role', ${ctx.role}, true)`;
    await tx.$executeRaw`SELECT set_config('app.current_flat_id', ${ctx.flatId ?? ""}, true)`;
    return fn(tx);
  });
}
