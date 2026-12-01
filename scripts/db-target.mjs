// Prints the connection string that migrations should use: the database the running site reads.
//
// The site connects with DATABASE_URL (or POSTGRES_PRISMA_URL / POSTGRES_URL). Migrations prefer a direct,
// non-pooled URL (DATABASE_URL_UNPOOLED etc.), but only when it points at the SAME database. If it points
// somewhere else (e.g. DATABASE_URL was pasted by hand and the Neon integration added its own UNPOOLED URL),
// migrating it would leave the site's database out of date, so the direct form of DATABASE_URL is used instead.
//
// stdout: the URL to migrate. stderr: a password-free description for the build log.

const e = process.env;
const app = e.DATABASE_URL || e.POSTGRES_PRISMA_URL || e.POSTGRES_URL || "";
const direct = e.DATABASE_URL_UNPOOLED || e.POSTGRES_URL_NON_POOLING || e.DIRECT_URL || "";

function parse(u) {
  try {
    const url = new URL(u);
    return url;
  } catch {
    return null;
  }
}

/** Neon pooled hosts look like ep-name-123-pooler.region.aws.neon.tech; the direct host drops "-pooler". */
function directHost(host) {
  const [first, ...rest] = host.split(".");
  return [first.replace(/-pooler$/, ""), ...rest].join(".");
}

function identity(url) {
  return `${directHost(url.hostname)}:${url.port || "5432"}/${decodeURIComponent(url.pathname.replace(/^\//, "")) || "postgres"}`;
}

const label = (url) => `${directHost(url.hostname)}/${url.pathname.replace(/^\//, "") || "postgres"}`;

const appUrl = parse(app);
if (!appUrl) {
  process.stderr.write("No valid DATABASE_URL\n");
  process.exit(2);
}

const directUrl = direct ? parse(direct) : null;
if (directUrl && identity(directUrl) === identity(appUrl)) {
  process.stderr.write(`Migrating ${label(appUrl)} (direct connection)\n`);
  process.stdout.write(direct);
} else {
  if (directUrl) {
    process.stderr.write(
      `⚠ DATABASE_URL_UNPOOLED points at ${label(directUrl)}, but the site uses ${label(appUrl)}. ` +
        `Migrating the site's database. To tidy up, make both variables point at the same Neon database (Vercel → Settings → Environment Variables).\n`,
    );
  } else {
    process.stderr.write(`Migrating ${label(appUrl)}\n`);
  }
  const fixed = new URL(app);
  fixed.hostname = directHost(fixed.hostname); // migrations need a direct (non-pooled) connection on Neon
  fixed.searchParams.delete("pgbouncer");
  process.stdout.write(fixed.toString());
}
