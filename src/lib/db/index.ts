import { PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

/** pg does not understand Prisma's `?schema=` parameter, so split it out. */
export function parseDatabaseUrl(raw: string): { connectionString: string; schema: string } {
  const url = new URL(raw);
  const schema = url.searchParams.get("schema") ?? "public";
  url.searchParams.delete("schema");
  return { connectionString: url.toString(), schema };
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function create(): PrismaClient {
  const { connectionString, schema } = parseDatabaseUrl(
    process.env.DATABASE_URL ?? "postgresql://postgres@127.0.0.1:5433/refundops?schema=public",
  );
  const adapter = new PrismaPg({ connectionString }, { schema });
  return new PrismaClient({ adapter });
}

export const db: PrismaClient = globalForPrisma.prisma ?? create();
if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;

export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
export type Db = PrismaClient | Tx;
