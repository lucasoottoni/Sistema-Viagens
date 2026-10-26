import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const environment = {
  ...process.env,
  SUPABASE_TELEMETRY_DISABLED: "1",
};
const projectRoot = fileURLToPath(new URL("../../", import.meta.url));
const supabaseCli = resolve(
  projectRoot,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "supabase.cmd" : "supabase",
);

let output;
try {
  output = execFileSync(supabaseCli, ["status", "--output", "env"], {
    cwd: projectRoot,
    encoding: "utf8",
    env: environment,
    stdio: ["ignore", "pipe", "pipe"],
  });
} catch {
  throw new Error("Não consegui ler o estado local do Supabase. Inicie Docker e rode `npx supabase start` antes do teste.");
}

function readAssignment(name) {
  for (const line of output.split("\n")) {
    const match = line.match(new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=\\s*(.*)$`));
    if (!match) continue;

    const value = match[1].trim();
    if (value.startsWith('"') && value.endsWith('"')) return JSON.parse(value);
    if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1);
    return value;
  }
  return "";
}

const apiUrl = readAssignment("API_URL");
const anonKey = readAssignment("ANON_KEY");
const serviceRoleKey = readAssignment("SERVICE_ROLE_KEY");
if (!apiUrl || !anonKey || !serviceRoleKey) {
  throw new Error("A saída local do Supabase não contém a URL e as chaves temporárias necessárias para a matriz RLS.");
}

const parsedUrl = new URL(apiUrl);
if (parsedUrl.protocol !== "http:" || !new Set(["localhost", "127.0.0.1", "[::1]"]).has(parsedUrl.hostname)) {
  throw new Error("Por segurança, o teste aceita somente o Supabase local e não encaminha credenciais a hosts remotos.");
}

process.env.SUPABASE_URL = apiUrl;
process.env.SUPABASE_ANON_KEY = anonKey;
process.env.SUPABASE_SERVICE_ROLE_KEY = serviceRoleKey;
await import("./rls.mjs");
