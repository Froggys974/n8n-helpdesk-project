// workflows et credentials pour l'import n8n dans n8n/import  secrets en clair donc dossier supprimé après import
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, api, readEnv, show, stop } from "./lib.ts";

// ids Baserow des workflows exportés  à mettre à jour si export depuis un autre Baserow
const EXPORTED_IDS: Record<string, { table: number; fields: Record<string, number> }> = {
  Collaborators: { table: 201, fields: { email: 1987, first_name: 1993, last_name: 1994, team: 1995, role: 1996, site: 1997 } },
  Technicians: { table: 202, fields: { email: 1988, first_name: 1998, last_name: 1999, skills: 2000, open_tickets: 2001, available: 2002 } },
  KnowledgeBase: { table: 203, fields: { title: 1989, category: 2003, keywords: 2004, content: 2005, updated_at: 2006 } },
  Tickets: {
    table: 204,
    fields: {
      reference: 1990, subject: 2007, description: 2008, category: 2009, priority: 2010, status: 2011,
      declared_urgency: 2012, tags: 2013, collaborators: 2014, technicians: 2016, due_at: 2018, created_at: 2019, is_open: 2020,
    },
  },
  Replies: { table: 205, fields: { content: 1991, ticket: 2021, status: 2023, created_at: 2024, validated_by: 2025 } },
  AuditLog: { table: 206, fields: { action: 1992, timestamp: 2026, ticket: 2027, outcome: 2029, details: 2030, workflow: 2031, execution_id: 2032 } },
  WeeklyReports: {
    table: 398,
    fields: {
      week: 3943, period_start: 3944, period_end: 3945, total_tickets: 3946, key_figures: 3947,
      report: 3948, ai_generated: 3949, updated_at: 3950, execution_id: 3951,
    },
  },
};

const env = readEnv();
const token = env.BASEROW_TOKEN || stop("BASEROW_TOKEN manquant, lancer npm run schema");
const auth = "Token " + token;

// ancien id vers nouvel id par nom de table et de champ
const newIds: Record<number, number> = {};
const tables = await api("GET", "/api/database/tables/all-tables/", auth);
for (const [tableName, exported] of Object.entries(EXPORTED_IDS)) {
  const table = tables.find((t: any) => t.name === tableName) || stop(`table ${tableName} introuvable, lancer npm run schema`);
  newIds[exported.table] = table.id;
  const fields = await api("GET", `/api/database/fields/table/${table.id}/`, auth);
  for (const [fieldName, oldId] of Object.entries(exported.fields)) {
    const field = fields.find((f: any) => f.name === fieldName) || stop(`champ ${tableName}.${fieldName} introuvable, lancer npm run schema`);
    newIds[oldId] = field.id;
  }
}
const newId = (oldId: number | string) => newIds[Number(oldId)] ?? stop(`id Baserow inconnu dans un workflow ${oldId}`);

const workflowFiles = readdirSync(join(ROOT, "workflows")).filter((f) => f.endsWith(".json"));
mkdirSync(join(ROOT, "n8n", "import", "workflows"), { recursive: true });
for (const file of workflowFiles) {
  const workflow = JSON.parse(readFileSync(join(ROOT, "workflows", file), "utf8"));
  for (const node of workflow.nodes) {
    if (node.type !== "n8n-nodes-base.baserow") {
      continue;
    }
    const p = node.parameters;
    p.tableId = newId(p.tableId);
    for (const filter of p.additionalOptions?.filters?.fields ?? []) {
      filter.field = newId(filter.field);
    }
    for (const order of p.additionalOptions?.order?.fields ?? []) {
      order.field = newId(order.field);
    }
    for (const value of p.fieldsUi?.fieldValues ?? []) {
      value.fieldId = newId(value.fieldId);
    }
  }
  writeFileSync(join(ROOT, "n8n", "import", "workflows", file), JSON.stringify(workflow, null, 2));
}

// mêmes ids que dans les workflows  Baserow joint par le réseau Docker
const credentials: object[] = [
  { id: "CTWOD5mxh3lARntH", name: "Baserow Token account", type: "baserowTokenApi", data: { host: "http://baserow", token } },
  { id: "MailpitSmtp00001", name: "Mailpit SMTP", type: "smtp", data: { user: "", password: "", host: "mailpit", port: 1025, secure: false, disableStartTls: true } },
];
if (env.OPENROUTER_API_KEY) {
  credentials.push({ id: "ql0CQzQSeZFFOXXT", name: "OpenRouter account", type: "openRouterApi", data: { apiKey: env.OPENROUTER_API_KEY, url: "https://openrouter.ai/api/v1" } });
}
writeFileSync(join(ROOT, "n8n", "import", "credentials.json"), JSON.stringify(credentials, null, 2));

show("Workflows", `${workflowFiles.length} prêts`);
show("Credentials", `${credentials.length} prêts`);
if (!env.OPENROUTER_API_KEY) {
  show("OpenRouter", "clé vide dans le .env donc pas d'IA");
}
