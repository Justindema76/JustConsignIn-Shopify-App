// Runs before the server starts: points Prisma at the app's own schema in
// Supabase, then creates or updates its tables.
import { execSync } from 'node:child_process';
import { appDatabaseUrl } from '../app/db-url.server.js';

const env = { ...process.env, APP_DATABASE_URL: appDatabaseUrl() };
// Migrations need a direct (session) connection, not the transaction pooler.
const direct = new URL(env.APP_DATABASE_URL);
if (direct.port === '6543') {
  direct.port = '5432';
  direct.searchParams.delete('pgbouncer');
  direct.searchParams.delete('connection_limit');
}
env.APP_DIRECT_URL = direct.toString();
execSync('prisma generate', { stdio: 'inherit', env });
execSync('prisma migrate deploy', { stdio: 'inherit', env });
