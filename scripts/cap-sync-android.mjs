import { spawnSync } from "node:child_process";
import { readFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";

function loadEnvLocal() {
  const p = ".env.local";
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i === -1) continue;
    const key = t.slice(0, i).trim();
    let val = t.slice(i + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) process.env[key] = val;
  }
}

loadEnvLocal();

function listFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listFiles(full));
    else out.push(full);
  }
  return out;
}

/** Cursor mantiene handles de carpeta; el rename del directorio falla con EPERM. */
function moveTreeFiles(fromDir, toDir) {
  for (const file of listFiles(fromDir)) {
    const rel = path.relative(fromDir, file);
    const dest = path.join(toDir, rel);
    mkdirSync(path.dirname(dest), { recursive: true });
    renameSync(file, dest);
  }
}

const remote = process.env.CAPACITOR_REMOTE === "1";
const serverUrl =
  process.env.CAPACITOR_SERVER_URL?.trim() ||
  process.env.CAPACITOR_DEV_URL?.trim();

if (remote && !serverUrl) {
  console.error(`
[cap:sync:remote] Necesitas CAPACITOR_SERVER_URL o CAPACITOR_DEV_URL en .env.local.
`);
  process.exit(1);
}

if (!remote) {
  const mw = "src/middleware.ts";
  const mwBak = "src/middleware.cap-bak.ts";
  const apiDir = "src/app/api";
  const apiBakLegacy = "src/app/api.cap-bak";
  const apiBak = "src/_cap_tmp_api_bak";

  // Autorreparar restos de una ejecución previa interrumpida.
  if (!existsSync(mw) && existsSync(mwBak)) renameSync(mwBak, mw);
  if (!existsSync(apiDir) && existsSync(apiBakLegacy)) renameSync(apiBakLegacy, apiDir);
  if (!existsSync(apiDir) && existsSync(apiBak)) renameSync(apiBak, apiDir);

  const hadMiddleware = existsSync(mw);
  const hadApiRoutes = existsSync(apiDir);
  let apiParkedFiles = false;
  if (hadMiddleware) renameSync(mw, mwBak);
  if (hadApiRoutes) {
    try {
      renameSync(apiDir, apiBak);
    } catch (err) {
      const code = err && typeof err === "object" ? err.code : "";
      if (code !== "EPERM" && code !== "EACCES" && code !== "EBUSY") throw err;
      moveTreeFiles(apiDir, apiBak);
      apiParkedFiles = true;
    }
  }
  // Evita types residuales de `next dev` que apuntan a src/app/api.
  try {
    if (existsSync(".next")) rmSync(".next", { recursive: true, force: true });
  } catch {
    /* noop */
  }
  let buildStatus = 0;
  try {
    const nb = spawnSync("npx", ["next", "build", "--webpack"], {
      stdio: "inherit",
      shell: true,
      env: { ...process.env, CAPACITOR_STATIC: "1" },
    });
    buildStatus = nb.status ?? 1;
  } finally {
    if (existsSync(apiBakLegacy)) renameSync(apiBakLegacy, apiDir);
    if (apiParkedFiles && existsSync(apiBak)) {
      moveTreeFiles(apiBak, apiDir);
      rmSync(apiBak, { recursive: true, force: true });
    } else if (hadApiRoutes && existsSync(apiBak)) {
      renameSync(apiBak, apiDir);
    }
    if (hadMiddleware && existsSync(mwBak)) renameSync(mwBak, mw);
  }
  if (buildStatus !== 0) process.exit(buildStatus);
}

const syncEnv = { ...process.env };
if (remote) {
  delete syncEnv.CAPACITOR_STATIC;
} else {
  syncEnv.CAPACITOR_STATIC = "1";
}

const r = spawnSync("npx", ["cap", "sync", "android"], {
  stdio: "inherit",
  shell: true,
  env: syncEnv,
});
process.exit(r.status ?? 1);
