// The app's tables live in their own Postgres schema ("shopify_app") inside
// the shared Supabase database, so they never touch the other app's tables.
// DATABASE_URL is the Supabase connection string set on the server.
export function appDatabaseUrl(raw = process.env.DATABASE_URL) {
  if (!raw) throw new Error('DATABASE_URL is not set');
  const url = new URL(raw);
  url.searchParams.set('schema', 'shopify_app');
  // Supabase's transaction pooler (port 6543) needs pgbouncer mode.
  if (url.port === '6543') {
    url.searchParams.set('pgbouncer', 'true');
    if (!url.searchParams.has('connection_limit')) url.searchParams.set('connection_limit', '1');
  }
  return url.toString();
}
