import { PrismaClient } from "@prisma/client";
import { appDatabaseUrl } from "./db-url.server.js";

function createClient() {
  return new PrismaClient({ datasourceUrl: appDatabaseUrl() });
}

if (process.env.NODE_ENV !== "production") {
  if (!global.prismaGlobal) {
    global.prismaGlobal = createClient();
  }
}

const prisma = global.prismaGlobal ?? createClient();

export default prisma;
