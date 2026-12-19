// The app's tables live in their own Postgres schema ("shopify_app") inside
// the shared Supabase database, so they never touch the other app's tables.
// DATABASE_URL is the Supabase connection string set on the server.

// Supabase passwords can contain characters such as @ # / ? that break a
// plain URL parse. Split on the LAST "@" and encode the user and password.
function parseLoose(raw) {
  const text = String(raw).trim().replace(/^["']|["']$/g, '');
  const scheme = text.match(/^(postgres(?:ql)?):\/\//i);
  if (!scheme) {
    // Only the database password was saved: build the address for the
    // store's Supabase project around it.
    if (/\s/.test(text) || text.includes('://')) {
      throw new Error('DATABASE_URL must be a postgresql:// address or the Supabase database password');
    }
    const project = process.env.SUPABASE_PROJECT_REF || 'nowsajdmbpxvlvrhopjg';
    return new URL('postgresql://postgres.' + project + ':' + encodeURIComponent(text) + '@db.' + project + '.supabase.co:5432/postgres');
  }
  const rest = text.slice(scheme[0].length);
  const at = rest.lastIndexOf('@');
  if (at === -1) return new URL('postgresql://' + rest);
  const creds = rest.slice(0, at);
  const hostPart = rest.slice(at + 1);
  const colon = creds.indexOf(':');
  const user = colon === -1 ? creds : creds.slice(0, colon);
  const pass = colon === -1 ? '' : creds.slice(colon + 1);
  const enc = (v) => encodeURIComponent(safeDecode(v));
  return new URL('postgresql://' + enc(user) + (colon === -1 ? '' : ':' + enc(pass)) + '@' + hostPart);
}

function safeDecode(v) {
  try { return decodeURIComponent(v); } catch { return v; }
}

export function appDatabaseUrl(raw = process.env.DATABASE_URL) {
  if (!raw) throw new Error('DATABASE_URL is not set');
  const url = parseLoose(raw);
  // Supabase's direct address (db.<project>.supabase.co) only works over
  // IPv6, which Render can't reach. Use the project's session pooler
  // instead: same database, reachable over IPv4.
  const direct = url.hostname.match(/^db\.([a-z0-9]+)\.supabase\.co$/i);
  if (direct) {
    const project = direct[1];
    url.hostname = process.env.SUPABASE_POOLER_HOST || 'aws-0-ca-central-1.pooler.supabase.com';
    url.port = '5432';
    if (!decodeURIComponent(url.username).includes('.')) url.username = 'postgres.' + project;
  }
  url.searchParams.set('schema', 'shopify_app');
  // Supabase's pooler can take longer than Prisma's 5 second default.
  if (!url.searchParams.has('connect_timeout')) url.searchParams.set('connect_timeout', '30');
  if (!url.searchParams.has('sslmode')) url.searchParams.set('sslmode', 'require');
  // Supabase's transaction pooler (port 6543) needs pgbouncer mode.
  if (url.port === '6543') {
    url.searchParams.set('pgbouncer', 'true');
    if (!url.searchParams.has('connection_limit')) url.searchParams.set('connection_limit', '1');
  }
  return url.toString();
}
