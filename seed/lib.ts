import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ENV_FILE = join(ROOT, ".env");

export function readEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  if (!existsSync(ENV_FILE)) {
    return env;
  }
  for (const line of readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
    if (line.startsWith("#") || !line.includes("=")) {
      continue;
    }
    const i = line.indexOf("=");
    env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return env;
}

// remplace la ligne KEY si elle existe
export function writeEnv(key: string, value: string): void {
  const lines = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, "utf8").split(/\r?\n/) : [];
  const kept = lines.filter((line) => !line.startsWith(key + "="));
  while (kept.at(-1) === "") {
    kept.pop();
  }
  kept.push(key + "=" + value);
  writeFileSync(ENV_FILE, kept.join("\n") + "\n");
}

export function stop(message: string): never {
  console.error("\n  Erreur  " + message);
  process.exit(1);
}

// affiche une ligne alignée
export function show(label: string, value = ""): void {
  console.log("  " + label.padEnd(16) + value);
}

export const BASEROW_URL = readEnv().BASEROW_URL || "http://localhost:3000";

// 5 essais si Baserow redémarre
async function request(method: string, path: string, auth: string, body?: object) {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(BASEROW_URL + path, {
        method,
        headers: auth ? { "Content-Type": "application/json", Authorization: auth } : { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (![502, 503, 504].includes(res.status)) {
        const text = await res.text();
        return { ok: res.ok, status: res.status, data: text ? JSON.parse(text) : {} };
      }
    } catch {
      // pas encore de réponse
    }
    await new Promise((resolve) => setTimeout(resolve, attempt * 5000));
  }
  stop("Baserow ne répond pas sur " + BASEROW_URL);
}

export async function api(method: string, path: string, auth: string, body?: object): Promise<any> {
  const res = await request(method, path, auth, body);
  if (!res.ok) {
    stop(`Baserow ${method} ${path} erreur ${res.status} ${JSON.stringify(res.data)}`);
  }
  return res.data;
}

// null au lieu d'arrêter le script
export async function apiOrNull(method: string, path: string, auth: string, body?: object): Promise<any> {
  const res = await request(method, path, auth, body);
  return res.ok ? res.data : null;
}
