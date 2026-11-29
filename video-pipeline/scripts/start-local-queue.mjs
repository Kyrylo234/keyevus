import { execFile } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

const exec = promisify(execFile);
const docker = (args) => exec("docker", args, { timeout: 30_000 });
const database = process.env.VIDEO_LOCAL_ARCHIVE_CONTAINER ?? "";
const project = /^supabase_db_([a-zA-Z0-9_-]+)$/.exec(database)?.[1];
const url = new URL(process.env.VIDEO_SUPABASE_URL ?? "http://localhost");
if (!project || url.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.username || url.password || !process.env.VIDEO_SUPABASE_URL) {
  throw new Error("Configure the existing local Supabase queue and its database container.");
}

async function untilReady(check, timeout, message) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await delay(1500);
  }
  throw new Error(message);
}

const dockerReady = () => docker(["version", "--format", "{{.Server.Version}}"]).then(() => true, () => false);
if (!await dockerReady()) {
  if (process.platform !== "darwin") throw new Error("Start the local Docker daemon before running the queue.");
  console.log("Starting Docker Desktop.");
  await exec("open", ["-g", "-a", "Docker"], { timeout: 10_000 });
  await untilReady(dockerReady, 120_000, "Docker Desktop did not become ready within two minutes.");
}

const containers = ["db", "rest", "auth", "kong"].map((service) => `supabase_${service}_${project}`);
let states;
try {
  const { stdout } = await docker(["inspect", "--format", "{{.State.Status}}", ...containers]);
  states = stdout.trim().split(/\s+/);
} catch {
  throw new Error(`The existing Supabase containers for ${project} are missing or inaccessible. Restore the configured local stack.`);
}
for (const [index, name] of containers.entries()) {
  if (states[index] === "paused") await docker(["unpause", name]);
  else if (states[index] === "exited" || states[index] === "created") await docker(["start", name]);
}
await untilReady(async () => {
  try {
    const response = await fetch(new URL("/auth/v1/health", url), {
      headers: { apikey: process.env.VIDEO_SUPABASE_PUBLISHABLE_KEY ?? "" },
      signal: AbortSignal.timeout(3000),
    });
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}, 90_000, "The local Supabase queue health endpoint did not become ready within 90 seconds.");
console.log("Local video queue is ready.");
