// données de démo depuis seed/data  option --dry-run pour ne rien écrire
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, api, readEnv, show, stop } from "./lib.ts";

const dryRun = process.argv.includes("--dry-run");
const token = readEnv().BASEROW_TOKEN || stop("BASEROW_TOKEN manquant, lancer npm run schema");
const auth = "Token " + token;

// pages de 200 lignes
async function readRows(tableId: number): Promise<any[]> {
  const rows: any[] = [];
  for (let page = 1; ; page++) {
    const data = await api("GET", `/api/database/rows/table/${tableId}/?user_field_names=true&size=200&page=${page}`, auth);
    rows.push(...data.results);
    if (!data.next) {
      return rows;
    }
  }
}

// ajoute ou met à jour selon le champ key
async function upsert(tableName: string, key: string, items: any[]): Promise<void> {
  const tables = await api("GET", "/api/database/tables/all-tables/", auth);
  const table = tables.find((t: any) => t.name === tableName) || stop(`table ${tableName} introuvable, lancer npm run schema`);
  const rows = await readRows(table.id);
  let created = 0;
  let updated = 0;

  // lignes vides d'une table neuve
  for (const row of rows.filter((r) => !r[key])) {
    if (!dryRun) {
      await api("DELETE", `/api/database/rows/table/${table.id}/${row.id}/`, auth);
    }
  }

  for (const item of items) {
    const existing = rows.find((r) => r[key] === item[key]);
    if (existing) {
      if (!dryRun) {
        await api("PATCH", `/api/database/rows/table/${table.id}/${existing.id}/?user_field_names=true`, auth, item);
      }
      updated++;
    } else {
      if (!dryRun) {
        await api("POST", `/api/database/rows/table/${table.id}/?user_field_names=true`, auth, item);
      }
      created++;
    }
  }
  show(tableName, `${created} créés  ${updated} mis à jour`);
}

const readData = (file: string) => JSON.parse(readFileSync(join(ROOT, "seed", "data", file), "utf8"));

await upsert("Collaborators", "email", readData("collaborators.json"));
await upsert("Technicians", "email", readData("technicians.json"));
await upsert("KnowledgeBase", "title", readData("knowledge_base.json"));

if (dryRun) {
  show("Essai à blanc", "rien n'est écrit");
}
