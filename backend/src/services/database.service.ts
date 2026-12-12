import { prisma } from '../config/database.js';
import { describeDatabaseError } from '../utils/databaseError.js';

/** Runs a read-only `SELECT 1`. Never throws; failures are logged without sensitive details. */
export async function isDatabaseHealthy(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch (error) {
    console.error('Database health check failed:', describeDatabaseError(error));
    return false;
  }
}
