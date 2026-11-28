import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";

const url = process.env.SITREP_TEST_SUPABASE_URL;
const key = process.env.SITREP_TEST_SUPABASE_SECRET_KEY;
const projectId = process.env.SITREP_TEST_PROJECT_ID;

if (!url || !key || !projectId) {
  throw new Error("Set SITREP_TEST_SUPABASE_URL, SITREP_TEST_SUPABASE_SECRET_KEY, and SITREP_TEST_PROJECT_ID for a dedicated test project.");
}
const host = new URL(url).hostname;
if (host !== `${projectId}.supabase.co`) {
  throw new Error("SITREP_TEST_PROJECT_ID must match the dedicated test project URL.");
}
let appEnv = {};
try {
  appEnv = Object.fromEntries(readFileSync(".env", "utf8").split(/\r?\n/).filter((line) => /^(SUPABASE_URL|SUPABASE_SECRET_KEY|SUPABASE_SERVICE_ROLE_KEY)=/.test(line)).map((line) => {
    const equal = line.indexOf("=");
    return [line.slice(0, equal), line.slice(equal + 1).replace(/^['\"]|['\"]$/g, "")];
  }));
} catch { /* No app .env file in this checkout. */ }
if (url === (process.env.SUPABASE_URL || appEnv.SUPABASE_URL) || key === (process.env.SUPABASE_SECRET_KEY || appEnv.SUPABASE_SECRET_KEY) || key === (process.env.SUPABASE_SERVICE_ROLE_KEY || appEnv.SUPABASE_SERVICE_ROLE_KEY)) {
  throw new Error("Integration credentials must differ from the app's configured Supabase project.");
}

const client = createClient(url, key, {
  global: {
    fetch: (input, init) => {
      const headers = new Headers(input instanceof Request ? input.headers : undefined);
      new Headers(init?.headers).forEach((value, name) => headers.set(name, value));
      if (key.startsWith("sb_secret_") && headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization");
      headers.set("apikey", key);
      return fetch(input, { ...init, headers });
    },
  },
  auth: { persistSession: false, autoRefreshToken: false },
});

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function query(promise, label) {
  const result = await promise;
  if (result.error) throw new Error(`${label}: ${result.error.message}`);
  return result.data;
}

const cacheTable = "publisher_news_cache";
const budgetTable = "news_analysis_budget";
let originalCache;
let originalBudget;

try {
  // These reads also verify the migrations exposed the required tables/columns.
  originalCache = await query(client.from(cacheTable).select("id,snapshot,next_refresh_at,last_error").eq("id", "world").maybeSingle(), "publisher cache schema");
  originalBudget = await query(client.from(budgetTable).select("id,budget_day,used,next_at,paused_reason,last_updated_at").eq("id", "world").maybeSingle(), "analysis budget schema");
  await query(client.from("news_analysis_cache").select("article_id,content_hash,analysis,analyzed_at").limit(0), "analysis cache schema");
  await query(client.from("news_location_cache").select("*").limit(0), "location cache schema");
  await query(client.from("news_archive").select("id,url,title,description,source,published_at,category,collection,first_seen_at,last_seen_at,sentiment,severity,location_name,location_country,latitude,longitude,analysis_method,analysis_confidence,analysis_rationale,author").limit(0), "archive migration schema");

  await query(client.from(cacheTable).upsert({ id: "world", next_refresh_at: "2000-01-01T00:00:00Z", snapshot: null, last_error: null }), "reset feed lease");
  const refreshClaims = await Promise.all(Array.from({ length: 8 }, () => query(client.rpc("claim_publisher_news_refresh"), "claim feed refresh")));
  assert(refreshClaims.filter(Boolean).length === 1, "Exactly one of eight simultaneous feed refresh claims must win");
  assert(await query(client.rpc("claim_publisher_news_refresh"), "repeat feed claim") === false, "The two-minute feed lease must block another claim");
  console.log("PASS: feed refresh lease is atomic and blocks repeat claims");

  await query(client.from(budgetTable).upsert({ id: "world", budget_day: new Date().toISOString().slice(0, 10), used: 0, next_at: "2000-01-01T00:00:00Z", paused_reason: null, last_updated_at: null }), "reset analysis budget");
  const analysisClaims = await Promise.all(Array.from({ length: 8 }, () => query(client.rpc("claim_news_analysis_batch", { batch_count: 3 }), "claim analysis batch")));
  assert(analysisClaims.filter((value) => value === null).length === 1, "Exactly one of eight simultaneous analysis claims must win");
  const budget = await query(client.from(budgetTable).select("used").eq("id", "world").single(), "read analysis budget");
  assert(budget.used === 3, "A claimed batch must consume exactly three budget units");
  assert(await query(client.rpc("claim_news_analysis_batch", { batch_count: 16 }), "invalid analysis batch") === "Invalid batch", "Oversized batches must be rejected");
  console.log("PASS: analysis lease, budget accounting, and batch limit");

  await query(client.from(budgetTable).update({ next_at: "2000-01-01T00:00:00Z", used: 60 }).eq("id", "world"), "prepare exhausted budget");
  assert((await query(client.rpc("claim_news_analysis_batch", { batch_count: 1 }), "exhausted budget claim"))?.includes("Daily demo limit"), "Daily budget must block additional analysis");
  await query(client.from(budgetTable).update({ used: 0, paused_reason: "Integration test pause" }).eq("id", "world"), "prepare durable pause");
  assert(await query(client.rpc("claim_news_analysis_batch", { batch_count: 1 }), "paused analysis claim") === "Integration test pause", "A stored pause must block analysis");
  console.log("PASS: daily budget and durable pause");
} finally {
  if (originalCache === null) await query(client.from(cacheTable).delete().eq("id", "world"), "remove test feed row");
  else if (originalCache) await query(client.from(cacheTable).upsert(originalCache), "restore feed row");
  if (originalBudget === null) await query(client.from(budgetTable).delete().eq("id", "world"), "remove test budget row");
  else if (originalBudget) await query(client.from(budgetTable).upsert(originalBudget), "restore budget row");
}
