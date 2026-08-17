# Deploying to Vercel + Supabase

This app deploys as **one Vercel project**:

- the React client is built to static files and served from the CDN,
- the Express API runs as a **single serverless function** at `/api/*`,
- PostgreSQL is hosted on **Supabase**.

Because both are served from the same domain, the client talks to `/api/...` on its own origin.
There is no second project, no CORS setup, and no API URL to configure.

```
https://your-app.vercel.app/            → client/build (static SPA)
https://your-app.vercel.app/api/issues  → api/index.ts → server/src/app.ts (Express)
                                                              ↓
                                                    Supabase PostgreSQL
```

---

## 1. Prepare the Supabase database

### 1a. Get your connection string

In the Supabase dashboard open your project and click **Connect** at the top.

You need the **Transaction pooler** URI. It looks like:

```
postgresql://postgres.<project-ref>:[YOUR-PASSWORD]@aws-1-<region>.pooler.supabase.com:6543/postgres
```

Copy it **verbatim** — the `aws-N-<region>` part differs per project and cannot be guessed.

> **Use the transaction pooler (port 6543), not the direct connection.**
> The direct `db.<project-ref>.supabase.co` host is IPv6-only on the free tier and serverless
> functions open and drop connections constantly, which is exactly what the pooler is for.

> **URL-encode special characters in the password.** The connection string is parsed with a
> regex, so a raw `@`, `:`, `/`, `?` or `#` in your password will silently corrupt it. Encode
> them (`@` → `%40`, `:` → `%3A`, `/` → `%2F`, `?` → `%3F`, `#` → `%23`), or just use a password
> without those characters.

### 1b. Create the schema

Open **SQL Editor** in the Supabase dashboard, paste the entire contents of
[`server/db/schema.sql`](server/db/schema.sql), and run it.

That file was generated from the TypeORM entities themselves, so it matches them exactly. It
creates five tables: `user`, `project`, `issue`, `comment`, and the `issue_users_user` join
table (plus TypeORM's `typeorm_metadata` bookkeeping table).

> **The identifiers are quoted and case-sensitive.** TypeORM keeps property names verbatim, so
> any SQL you write by hand afterwards must quote them: `public."user"` (`user` is reserved in
> Postgres), `"createdAt"`, `"listPosition"`, `"descriptionText"`, `"avatarUrl"`.
> `select * from user` will fail; `select * from public."user"` works.

<details>
<summary>Alternative: let TypeORM create the schema instead of pasting SQL</summary>

From your machine:

```bash
cd server
npm install
DB_SYNCHRONIZE=true \
DATABASE_URL="postgresql://postgres.<ref>:<pwd>@aws-1-<region>.pooler.supabase.com:5432/postgres" \
npm run db:setup
```

Note the port: use the **Session pooler (5432)** for this, not the transaction pooler. Schema
creation is a long multi-statement DDL transaction, which is what session mode is for.

`DB_SYNCHRONIZE=true` is required — the script refuses to run without it, and the deployed app
never sets it. The running application must never synchronize its own schema.
</details>

---

## 2. Create the Vercel project

1. **Add New → Project**, and import `condoriano98/jira_clone`.
2. **Framework Preset:** `Other`.
3. **Root Directory:** leave it as `./` (the repository root). Do **not** set it to `client` or
   `server` — the build needs both, and the function must be at the root's `api/` directory.
4. Leave Build/Output/Install commands alone. They come from
   [`vercel.json`](vercel.json) and the UI fields would override it.

### Environment variables

Add these under **Settings → Environment Variables** for **Production** and **Preview**:

| Variable | Value |
|---|---|
| `DATABASE_URL` | the transaction-pooler URI from step 1a (port **6543**) |
| `JWT_SECRET` | any long random string — e.g. `openssl rand -hex 32` |

That is all that is required. Two optional ones:

| Variable | When you need it |
|---|---|
| `API_URL` | Only to point the client at a different API host. Defaults to `/api`. |
| `DB_POOL_MAX` | Connections per function instance. Defaults to `3`. |

> **Never set `NODE_ENV=test`.** That flag mounts `DELETE /test/reset-database`, which drops
> every table.

### Function region

Under **Settings → Functions**, set the region to the one closest to your Supabase project
(e.g. Supabase `ap-southeast-1` → Vercel `Singapore, sin1`).

This matters more than it looks. Creating a guest account performs roughly 20 inserts in
sequence, so every millisecond of round-trip latency is multiplied. A mismatched region is the
difference between a ~1s first load and a ~15s one.

Then **Deploy**.

---

## 3. Verify the deployment

Run these in order — each isolates one layer, so the first failure tells you where to look.

```bash
# 1. Routing + database connection + entity mapping, without writing anything.
curl -i https://your-app.vercel.app/api/currentUser
#    expect 401 {"error":{"code":"INVALID_TOKEN",...}}

# 2. Writes, and the guest-account seed.
curl -i -X POST https://your-app.vercel.app/api/authentication/guest
#    expect 200 {"authToken":"eyJ..."}
```

Then open `https://your-app.vercel.app/` in a browser. It should redirect to `/authenticate`,
create a guest account, and land on the board with 8 seeded issues. Hard-refresh a deep link
such as `/project/board` to confirm the SPA fallback works.

| Symptom | Cause |
|---|---|
| `503 DATABASE_UNAVAILABLE` | `DATABASE_URL` wrong, password not URL-encoded, or the schema was never created. Check the function logs for the underlying error. |
| `401` on step 1 but `500` on step 2 | Schema mismatch — re-run `server/db/schema.sql`. |
| Deep links 404 but `/` works | `outputDirectory` or the SPA rewrite in `vercel.json` was overridden in the project settings UI. |
| `POST` bodies arrive empty | Set `NODEJS_HELPERS=0` as an environment variable. Vercel's body helper can conflict with `express.json()`. |
| Build fails with `ERR_OSSL_EVP_UNSUPPORTED` | The `NODE_OPTIONS=--openssl-legacy-provider` in `vercel.json`'s build command was lost. See below. |

---

## Notes on how this is wired

**`api/index.ts` is the only file that may live under `api/`.** Vercel turns every file in that
directory into a separate function. Helpers belong in `server/src/`.

**`api/index.ts` must not import npm packages.** There is no `node_modules` at the repository
root, so a bare specifier like `import 'reflect-metadata'` fails to resolve. Only relative
imports into `../server` (which resolve against `server/node_modules`) and Node built-ins are
safe.

**The install command is load-bearing.** Vercel would otherwise only look at the root
`package.json` and never install `server/node_modules`, and the function would fail with
`Cannot find module 'express'`. It also sets `CYPRESS_INSTALL_BINARY=0`, because Cypress 3.8
otherwise downloads a ~180 MB binary on every build.

**webpack 4 needs `--openssl-legacy-provider`.** It hashes with MD4, which OpenSSL 3 (Node 17+)
removed. `output.hashFunction` does not fix this on its own: webpack 4's `ConcatenatedModule`
hardcodes MD4 and ignores that setting, so the flag in the build command is the only fix short
of disabling scope hoisting.

**`pg` and `typeorm` were upgraded, and both were required.** `pg@7.14` hangs forever on Node 22
instead of connecting, and `typeorm@0.2.20` reads `pg_constraint.consrc`, a column removed in
PostgreSQL 12 — Supabase runs PostgreSQL 17. They are now `pg@^8` and `typeorm@^0.2.45`, the
newest release of the same TypeORM minor line.

**The schema is not synchronized at runtime.** `synchronize` is off unless `DB_SYNCHRONIZE=true`,
which only the one-off `db:setup` script sets. Otherwise every cold start would run DDL.

---

## Known limitations

**Every visitor seeds a new project.** `POST /authentication/guest` creates 3 users, 1 project,
8 issues and 8 comments, and nothing ever cleans them up — this is upstream behaviour, kept
as-is. Expect the database to grow with traffic; Supabase's free tier gives you 500 MB. To reset,
re-run `server/db/schema.sql` after dropping the tables.

**Preview deployments share the production database.** Every branch deploy points at the same
`DATABASE_URL`. If that matters, create a second Supabase project and set a Preview-scoped
`DATABASE_URL`.

**There is still no real authentication.** Anyone who visits gets a guest account, as upstream
intended. Do not put real data in this.
