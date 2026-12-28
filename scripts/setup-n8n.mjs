// Starts n8n, stores the secrets as encrypted n8n credentials, imports the
// workflows and gives Convex the matching secrets. Safe to run again.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const ENV_FILE = "n8n/.env";
const NAMES = [
  "N8N_ENCRYPTION_KEY",
  "N8N_WEBHOOK_SECRET",
  "N8N_CALLBACK_SECRET",
];
const WORKFLOWS = {
  lendloopErrors03: "03-error-alerts.json",
  lendloopNotify01: "01-request-notification.json",
  lendloopOverdue2: "02-overdue-reminders.json",
};

if (!existsSync(ENV_FILE)) {
  const lines = NAMES.map(
    (name) => `${name}=${randomBytes(32).toString("hex")}`,
  );
  writeFileSync(ENV_FILE, lines.join("\n") + "\n", { mode: 0o600 });
  console.log(`Created ${ENV_FILE} with new random secrets`);
}
const env = Object.fromEntries(
  readFileSync(ENV_FILE, "utf8")
    .split("\n")
    .filter((line) => /^\w+=/.test(line))
    .map((line) => [
      line.slice(0, line.indexOf("=")),
      line.slice(line.indexOf("=") + 1),
    ]),
);
for (const name of NAMES)
  if (!env[name]) throw new Error(`${name} is missing in ${ENV_FILE}`);

const run = (command, args, input) =>
  execFileSync(command, args, {
    input,
    stdio: [input === undefined ? "ignore" : "pipe", "inherit", "inherit"],
  });
const compose = (args, input) =>
  run(
    "docker",
    [
      "compose",
      "-f",
      "n8n/docker-compose.yml",
      "--env-file",
      ENV_FILE,
      ...args,
    ],
    input,
  );

/** Sends a file over stdin, so secrets never appear in a process list. */
const importFile = (kind, content) =>
  compose(
    [
      "exec",
      "-T",
      "n8n",
      "sh",
      "-c",
      `umask 077; cat > /tmp/import.json; n8n import:${kind} --input=/tmp/import.json; code=$?; rm -f /tmp/import.json; exit $code`,
    ],
    content,
  );

async function waitUntilReady() {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch("http://localhost:5678/healthz/readiness")).ok) return;
    } catch {
      // still starting
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("n8n did not become ready");
}

compose(["up", "-d"]);
await waitUntilReady();

importFile(
  "credentials",
  JSON.stringify([
    {
      id: "lendloopWebhook",
      name: "LendLoop webhook secret (Convex to n8n)",
      type: "crypto",
      data: { hmacSecret: env.N8N_WEBHOOK_SECRET },
    },
    {
      id: "lendloopCallback",
      name: "LendLoop callback secret (n8n to Convex)",
      type: "crypto",
      data: { hmacSecret: env.N8N_CALLBACK_SECRET },
    },
    {
      id: "lendloopSmtp",
      name: "LendLoop SMTP",
      type: "smtp",
      data: {
        host: "mailpit",
        port: 1025,
        secure: false,
        disableStartTls: true,
        user: "",
        password: "",
      },
    },
  ]),
);
for (const [id, file] of Object.entries(WORKFLOWS)) {
  importFile("workflow", readFileSync(`n8n/workflows/${file}`, "utf8"));
  compose(["exec", "-T", "n8n", "n8n", "publish:workflow", `--id=${id}`]);
}
compose(["restart", "n8n"]); // published workflows are loaded at start
await waitUntilReady();

if (!process.argv.includes("--skip-convex")) {
  const set = (name, value) =>
    run("npx", ["convex", "env", "set", name], value);
  set("N8N_WEBHOOK_URL", "http://localhost:5678/webhook/lendloop-notification");
  set("N8N_WEBHOOK_SECRET", env.N8N_WEBHOOK_SECRET);
  set("N8N_CALLBACK_SECRET", env.N8N_CALLBACK_SECRET);
}
console.log("\nn8n:   http://localhost:5678\nEmail: http://localhost:8025");
