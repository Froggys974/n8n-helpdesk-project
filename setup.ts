// npm run all  installe et démarre tout  relançable
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, readEnv, show, stop } from "./seed/lib.ts";

// sortie cachée sauf en cas d'erreur
function sh(command: string, args: string[]): string {
  try {
    return execFileSync(command, args, { cwd: ROOT, encoding: "utf8", stdio: "pipe" });
  } catch (err: any) {
    console.error(err.stdout ?? "", err.stderr ?? "");
    stop(`${command} ${args.join(" ")}`);
  }
}

function script(file: string): void {
  execFileSync(process.execPath, [join(ROOT, file)], { cwd: ROOT, stdio: "inherit" });
}

function step(number: number, title: string): void {
  console.log(`\n${number}/5  ${title}`);
}

step(1, "Configuration");
if (!existsSync(join(ROOT, ".env"))) {
  copyFileSync(join(ROOT, ".env.example"), join(ROOT, ".env"));
  show(".env", "créé depuis .env.example");
} else {
  show(".env", "déjà là");
}
const keyFile = join(ROOT, "n8n_encryption_key.txt");
if (!existsSync(keyFile) || !readFileSync(keyFile, "utf8").trim()) {
  writeFileSync(keyFile, randomBytes(32).toString("hex"));
  show("Clé n8n", "créée");
} else {
  show("Clé n8n", "déjà là");
}

step(2, "Conteneurs  quelques minutes au premier lancement");
sh("docker", ["compose", "up", "-d", "--wait"]);
show("Docker", "n8n Baserow Mailpit démarrés");

step(3, "Baserow");
script("seed/schema.ts");
script("seed/seed.ts");

step(4, "Import dans n8n");
try {
  script("seed/prepare_n8n.ts");
  sh("docker", ["exec", "n8n", "n8n", "import:credentials", "--input=/home/node/.n8n/import/credentials.json"]);
  sh("docker", ["exec", "n8n", "n8n", "import:workflow", "--separate", "--input=/home/node/.n8n/import/workflows"]);
  show("Import", "fait");
} finally {
  // credentials en clair
  rmSync(join(ROOT, "n8n", "import"), { recursive: true, force: true });
}

step(5, "Activation des workflows");
// l'import désactive les workflows
const ids = sh("docker", ["exec", "n8n", "n8n", "list:workflow", "--onlyId"]).split(/\r?\n/).filter((id) => /^[A-Za-z0-9]+$/.test(id));
for (const id of ids) {
  sh("docker", ["exec", "n8n", "n8n", "publish:workflow", `--id=${id}`]);
}
sh("docker", ["restart", "n8n"]);
show("Workflows", `${ids.length} actifs`);

// adresses
const env = readEnv();
const n8n = `http://localhost:${env.N8N_EXTERNAL_PORT || 5678}`;
const webhookId = (file: string, type: string) => {
  const workflow = JSON.parse(readFileSync(join(ROOT, "workflows", file), "utf8"));
  return workflow.nodes.find((node: any) => node.type === type).webhookId;
};
console.log("\nPrêt\n");
show("n8n", n8n);
show("Formulaire", `${n8n}/form/${webhookId("W1-ticket-intake-triage.json", "n8n-nodes-base.formTrigger")}`);
show("Chat", `${n8n}/webhook/${webhookId("W5-knowledge-assistant.json", "@n8n/n8n-nodes-langchain.chatTrigger")}/chat`);
show("Baserow", `http://localhost:${env.BASEROW_EXTERNAL_PORT || 3000}`);
show("Mailpit", `http://localhost:${env.MAILPIT_EXTERNAL_PORT || 8025}`);
console.log();
