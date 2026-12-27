/* 4: a private PostgreSQL with the live tables' rules for orders and stock. Never the real database. */
import {execFileSync, execFile} from "node:child_process"; import fs from "node:fs"; import path from "node:path"; import {ROOT} from "../env.mjs";
export const STAFF = "00000000-0000-0000-0000-000000000001", file = f => fs.readFileSync(path.join(ROOT, "supabase", f), "utf8");
const PSQL = "/usr/lib/postgresql/16/bin/psql", args = db => ["-u", "postgres", PSQL, "-d", db, "--no-psqlrc", "-v", "ON_ERROR_STOP=1", "-A", "-t", "-q"];
export function privateDb(NAME) {
  const run = (sql, db = NAME) => execFileSync("sudo", args(db), {input: "\\set VERBOSITY verbose\n" + sql, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"]}).trim();
  const later = sql => new Promise(done => { const c = execFile("sudo", args(NAME), {encoding: "utf8"}, (e, out, err) => done(e ? "refused: " + (err.match(/ERROR:\s+(.*)/) || [])[1] : "ok")); c.stdin.end(sql); });
  const drop = () => run(`drop database if exists ${NAME} with (force);`, "postgres");
  const create = units => { drop(); run(`create database ${NAME};`, "postgres");
    run(`do $$ begin create role anon nologin; exception when duplicate_object then null; end $$; do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
      create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; grant usage on schema auth, public to anon, authenticated; insert into auth.users values('${STAFF}');`);
    const setup = file("connectify-setup.sql");
    run(setup.slice(setup.indexOf("-- ---------- who is staff"), setup.indexOf("-- ---------- what customers look at")) + file("05-order-address.sql").split("-- builds and sends")[0]);
    run(`grant select,insert,update,delete on all tables in schema public to anon, authenticated; insert into public.staff(user_id) values('${STAFF}'); insert into public.store_state(key,data) values('units',$j$${JSON.stringify(units)}$j$::jsonb);`); };
  return {run, later, create, drop, customer: sql => "set role anon;" + sql, staff: sql => `set role authenticated; set request.jwt.claim.sub='${STAFF}';` + sql};
}
