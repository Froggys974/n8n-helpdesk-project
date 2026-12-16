// tables et champs Baserow puis token d'accès
import { randomBytes } from "node:crypto";
import { api, apiOrNull, readEnv, show, stop, writeEnv } from "./lib.ts";

const CATEGORIES = ["hardware", "access", "software", "network", "onboarding", "other"];
const DATE = { date_format: "ISO", date_include_time: true, date_time_format: "24" };
const COLORS = ["blue", "green", "orange", "red", "dark-blue", "dark-green"];

const text = (name: string) => ({ name, type: "text" });
const longText = (name: string) => ({ name, type: "long_text" });
const number = (name: string) => ({ name, type: "number", number_decimal_places: 0, number_negative: false });
const yesNo = (name: string) => ({ name, type: "boolean" });
const date = (name: string) => ({ name, type: "date", ...DATE });
const createdAt = (name: string) => ({ name, type: "created_on", ...DATE });
const updatedAt = (name: string) => ({ name, type: "last_modified", ...DATE });
const options = (values: string[]) => values.map((value, i) => ({ value, color: COLORS[i % COLORS.length] }));
const choice = (name: string, values: string[]) => ({ name, type: "single_select", select_options: options(values) });
const choices = (name: string, values: string[]) => ({ name, type: "multiple_select", select_options: options(values) });
const link = (name: string, table: string) => ({ name, type: "link_row", linkTo: table });

const TABLES: Record<string, { primary: string; fields: any[] }> = {
  Collaborators: {
    primary: "email",
    fields: [
      text("first_name"),
      text("last_name"),
      choice("team", ["finance", "production", "sales", "logistics", "hr", "it"]),
      choice("role", ["manager", "employee", "executive"]),
      choice("site", ["headquarters", "plant", "remote"]),
    ],
  },
  Technicians: {
    primary: "email",
    fields: [text("first_name"), text("last_name"), choices("skills", CATEGORIES), number("open_tickets"), yesNo("available")],
  },
  KnowledgeBase: {
    primary: "title",
    fields: [choices("category", CATEGORIES), text("keywords"), longText("content"), updatedAt("updated_at")],
  },
  Tickets: {
    primary: "reference",
    fields: [
      text("subject"),
      longText("description"),
      choice("category", CATEGORIES),
      choice("priority", ["P1", "P2", "P3", "P4"]),
      choice("status", ["new", "pending", "in_progress", "late", "closed"]),
      choice("declared_urgency", ["low", "medium", "high", "critical"]),
      choices("tags", ["manual_review"]),
      link("collaborators", "Collaborators"),
      link("technicians", "Technicians"),
      date("due_at"),
      createdAt("created_at"),
      // 0 si ticket fermé
      { name: "is_open", type: "formula", formula: "if(totext(field('status')) = 'closed', 0, 1)" },
    ],
  },
  Replies: {
    primary: "content",
    fields: [link("ticket", "Tickets"), choice("status", ["draft", "approved", "rejected"]), createdAt("created_at"), text("validated_by")],
  },
  AuditLog: {
    primary: "action",
    fields: [createdAt("timestamp"), link("ticket", "Tickets"), text("outcome"), longText("details"), text("workflow"), text("execution_id")],
  },
  WeeklyReports: {
    primary: "week",
    fields: [
      date("period_start"),
      date("period_end"),
      number("total_tickets"),
      longText("key_figures"),
      longText("report"),
      yesNo("ai_generated"),
      updatedAt("updated_at"),
      text("execution_id"),
    ],
  },
};

// compte admin généré si absent du .env
const env = readEnv();
const email = env.BASEROW_EMAIL || "admin@northwind.local";
const password = env.BASEROW_PASSWORD || randomBytes(12).toString("hex");
if (!env.BASEROW_EMAIL) {
  writeEnv("BASEROW_EMAIL", email);
}
if (!env.BASEROW_PASSWORD) {
  writeEnv("BASEROW_PASSWORD", password);
}

// Baserow neuf donc création du compte
let login = await apiOrNull("POST", "/api/user/token-auth/", "", { email, password });
if (!login) {
  login = await apiOrNull("POST", "/api/user/", "", { name: "admin", email, password, authenticate: true });
  if (!login) {
    stop("connexion à Baserow impossible avec " + email);
  }
  show("Compte créé", email);
}
const jwt = "JWT " + (login.access_token || login.token);

let workspace = (await api("GET", "/api/workspaces/", jwt)).find((w: any) => w.name === "Northwind");
if (!workspace) {
  workspace = await api("POST", "/api/workspaces/", jwt, { name: "Northwind" });
}

const apps = await api("GET", `/api/applications/workspace/${workspace.id}/`, jwt);
let database = apps.find((a: any) => a.type === "database" && a.name === "HelpDesk");
if (!database) {
  database = await api("POST", `/api/applications/workspace/${workspace.id}/`, jwt, { name: "HelpDesk", type: "database" });
}

const existingTables = await api("GET", `/api/database/tables/database/${database.id}/`, jwt);
const tableIds: Record<string, number> = {};
let created = 0;
for (const [name, table] of Object.entries(TABLES)) {
  let found = existingTables.find((t: any) => t.name === name);
  if (!found) {
    found = await api("POST", `/api/database/tables/database/${database.id}/`, jwt, { name, data: [[table.primary]], first_row_header: true });
    created++;
  }
  tableIds[name] = found.id;
}

// champs après les tables pour pouvoir créer les liens
for (const [name, table] of Object.entries(TABLES)) {
  const existingFields = await api("GET", `/api/database/fields/table/${tableIds[name]}/`, jwt);

  // réponses longues
  const primary = existingFields.find((f: any) => f.primary);
  if (name === "Replies" && primary.type !== "long_text") {
    await api("PATCH", `/api/database/fields/${primary.id}/`, jwt, { type: "long_text" });
  }

  for (const field of table.fields) {
    if (existingFields.some((f: any) => f.name === field.name)) {
      continue;
    }
    const body = field.type === "link_row"
      ? { name: field.name, type: "link_row", link_row_table_id: tableIds[field.linkTo], has_related_field: true }
      : field;
    await api("POST", `/api/database/fields/table/${tableIds[name]}/`, jwt, body);
    created++;
  }
}
show("Tables", created ? `${created} tables ou champs créés` : "déjà à jour");

// nouveau token seulement si l'actuel ne marche pas
const tokenOk = env.BASEROW_TOKEN && (await apiOrNull("GET", "/api/database/tokens/check/", "Token " + env.BASEROW_TOKEN));
if (!tokenOk) {
  const token = await api("POST", "/api/database/tokens/", jwt, { name: "helpdesk", workspace: workspace.id });
  writeEnv("BASEROW_TOKEN", token.key);
}
show("Token", tokenOk ? "valide" : "créé dans le .env");
