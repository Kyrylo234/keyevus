import { readFile, realpath } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { connectQueue } from "../src/queue-client.mjs";
import { JOB_ID, readJobOutput } from "../src/review-files.mjs";
import { listInstagram, MAX_REEL_BYTES, REEL_BUCKET, prepareChatPublication, publishingRecord, queueInstagram, recordInstagram, reelBytes, stageInstagram } from "../src/publishing.mjs";

const [command, id, postId] = process.argv.slice(2);
const root = await realpath(fileURLToPath(new URL("../output/", import.meta.url)));

async function storage() {
  const url = new URL(process.env.SUPABASE_URL ?? "");
  if (url.protocol !== "https:" || !url.hostname.endsWith(".supabase.co")) {
    throw new Error("Configure the hosted Supabase project for Instagram media staging.");
  }
  return (await import("../../src/lib/supabase-admin.server.ts")).supabaseAdmin.storage;
}

async function upload(object, bytes) {
  const client = await storage();
  const { data: bucket } = await client.getBucket(REEL_BUCKET);
  if (!bucket || bucket.public) throw new Error("A private keyevus-approved-reels bucket is required.");
  const files = client.from(REEL_BUCKET);
  const { error } = await files.upload(object, bytes, {
    contentType: "video/mp4", cacheControl: "0", upsert: true,
  });
  if (error) throw new Error("The approved video could not be staged.");
  const { data } = await files.createSignedUrl(object, 86_400);
  if (!data?.signedUrl) throw new Error("Could not create the Metricool media link.");
  const response = await fetch(data.signedUrl, { headers: { Range: "bytes=0-31" }, signal: AbortSignal.timeout(15_000) });
  await response.body?.cancel();
  if (!response.ok || !response.headers.get("content-type")?.startsWith("video/mp4")) {
    throw new Error("The staged link did not serve an MP4.");
  }
  return data.signedUrl;
}

if (command === "setup" && !id) {
  const client = await storage();
  const { data } = await client.getBucket(REEL_BUCKET);
  if (data?.public) throw new Error("The existing Instagram bucket is public.");
  if (!data) {
    const { error } = await client.createBucket(REEL_BUCKET, {
      public: false, fileSizeLimit: MAX_REEL_BYTES, allowedMimeTypes: ["video/mp4"],
    });
    if (error) throw new Error(`Could not create the private Instagram bucket: ${error.message}`);
  }
  console.log("Private Instagram staging bucket is ready.");
} else if (command === "next" && !id) {
  console.log(JSON.stringify(await listInstagram(root)));
} else if (command === "accept-chat" && JOB_ID.test(id ?? "") && postId && process.argv.length === 5) {
  const owner = await connectQueue("owner");
  try {
    const job = await owner.rpc("inspect", { job_id: id });
    if (!["ready_for_review", "approved"].includes(job?.status) ||
        !job.source_verified_at || job.plan?.testOnly === true) {
      throw new Error("Chat approval requires a source-verified production cut available for review.");
    }
    if (await publishingRecord(root, id, "intent")) throw new Error("This cut already has a publishing request.");
    const draft = JSON.parse(await readFile(postId, "utf8"));
    const publication = prepareChatPublication(draft, job.plan);
    const bytes = await reelBytes(await readJobOutput(root, job));
    const approved = job.status === "approved" ? job : await owner.rpc("approve", { job_id: id });
    await queueInstagram(root, approved, bytes, null, publication);
    console.log(JSON.stringify({ id, destinations: publication.destinations }));
  } finally {
    await owner.close();
  }
} else if (command === "stage" && JOB_ID.test(id ?? "") && !postId) {
  const owner = await connectQueue("owner");
  try {
    const job = await owner.rpc("inspect", { job_id: id });
    if (job?.status !== "approved" || job.plan?.testOnly === true) {
      throw new Error("Publication requires an approved production job.");
    }
    const bytes = await reelBytes(await readJobOutput(root, job));
    console.log(JSON.stringify(await stageInstagram(root, job, bytes, upload)));
  } finally {
    await owner.close();
  }
} else if (command === "record" && JOB_ID.test(id ?? "") && postId) {
  await recordInstagram(root, id, postId);
} else {
  throw new Error("Usage: bun run publishing <setup|next|accept-chat job-id approved-draft.json|stage job-id|record job-id post-id>");
}
