import { execFileSync } from "node:child_process";
import { supabaseAdmin } from "../../src/lib/supabase-admin.server";

const container = process.env["VIDEO_LOCAL_ARCHIVE_CONTAINER"];
const queueUrl = new URL(process.env["VIDEO_SUPABASE_URL"] ?? "");
const sourceUrl = new URL(process.env["SUPABASE_URL"] ?? "");
if (!container || !/^supabase_db_[a-z0-9-]+$/.test(container) ||
    queueUrl.hostname !== "127.0.0.1" || sourceUrl.protocol !== "https:") {
  throw new Error("Configure a localhost video queue, its Docker database container and the HTTPS website archive.");
}

const columns = "id,url,title,description,source,author,published_at,category,collection,sentiment,severity,location_name,location_country,latitude,longitude,analysis_method,analysis_confidence,analysis_rationale";
const now = Date.now();
const { data, error } = await supabaseAdmin.from("news_archive").select(columns)
  .eq("collection", "live")
  .gte("published_at", new Date(now - 86_400_000).toISOString())
  .lte("published_at", new Date(now).toISOString())
  .order("published_at", { ascending: false })
  .order("id", { ascending: false })
  .limit(60);
if (error) throw new Error(`Could not read the website archive (${error.code}).`);
if (!data?.length) throw new Error("The website archive has no live stories from the last 24 hours.");

// The website is read-only here. The fixed upsert targets only the local Docker database.
const json = JSON.stringify(data).replaceAll("'", "''");
const assignments = columns.split(",").filter((name) => name !== "id")
  .map((name) => `${name} = excluded.${name}`).join(", ");
execFileSync("docker", ["--host", `unix://${process.env["HOME"]}/.docker/run/docker.sock`,
  "exec", "-i", container, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1"], {
  input: `set standard_conforming_strings = on;
    insert into public.news_archive (${columns})
      select ${columns} from jsonb_populate_recordset(null::public.news_archive, '${json}'::jsonb)
      on conflict (id) do update set ${assignments};`,
  stdio: ["pipe", "ignore", "ignore"],
  timeout: 15_000,
});
console.log(`Refreshed ${data.length} live archive rows in the local video queue.`);
