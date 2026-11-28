import { createClient } from "@supabase/supabase-js";
import { fileURLToPath } from "node:url";

try {
  process.loadEnvFile(fileURLToPath(new URL("../.env", import.meta.url)));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

export function queueConfig() {
  const { VIDEO_SUPABASE_URL: url, VIDEO_SUPABASE_PUBLISHABLE_KEY: key } = process.env;
  if (!url || !key) throw new Error("Set VIDEO_SUPABASE_URL and VIDEO_SUPABASE_PUBLISHABLE_KEY.");
  if (key.startsWith("sb_secret_")) throw new Error("Use the Supabase publishable key.");
  if (key.split(".").length === 3) {
    const claims = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString());
    if (claims.role !== "anon") throw new Error("Use the Supabase anon key or publishable key.");
  }
  const endpoint = new URL(url);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname);
  if (endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && local)) {
    throw new Error("Use HTTPS for a non-local queue.");
  }
  return { url, key, local };
}

export async function connectQueue(identity) {
  const { url, key } = queueConfig();
  const prefix = `VIDEO_${identity.toUpperCase()}`;
  const email = process.env[`${prefix}_EMAIL`];
  const password = process.env[`${prefix}_PASSWORD`];
  if (identity !== "anonymous" && (!email || !password)) {
    throw new Error(`Set ${prefix}_EMAIL and ${prefix}_PASSWORD.`);
  }
  const client = createClient(url, key, {
    auth: { persistSession: false },
    global: {
      fetch: (input, init) => {
        const timeout = AbortSignal.timeout(10_000);
        return fetch(input, {
          ...init,
          signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
        });
      },
    },
  });
  if (identity !== "anonymous") {
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw new Error(`${identity} sign-in failed: ${error.message}`);
  }

  async function call(name, args) {
    const { data, error } = await client.rpc(name, args);
    if (error) throw Object.assign(new Error(`${name}: ${error.message}`), { code: error.code });
    return data;
  }
  return {
    call,
    rpc: (operation, args = {}) => call("manage_video_job", { operation, ...args }),
    close: () => client.auth.stopAutoRefresh(),
  };
}
