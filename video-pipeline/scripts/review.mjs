import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, realpath } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { connectQueue } from "../src/queue-client.mjs";
import { prepareSubmission } from "../src/queue-submission.mjs";
import { JOB_ID, mediaRange, readJobOutput } from "../src/review-files.mjs";
import { instagramCaption, publishingStatus, queueInstagram, reelBytes } from "../src/publishing.mjs";
import { reviewPage } from "../src/review-page.mjs";

const [initialId] = process.argv.slice(2);
if (!JOB_ID.test(initialId ?? "") || process.argv.length !== 3) {
  throw new Error("Usage: bun run review <job-id>");
}
const host = "127.0.0.1";
const port = Number(process.env.VIDEO_REVIEW_PORT ?? 4184);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid VIDEO_REVIEW_PORT.");
const origin = `http://${host}:${port}`;
const outputPath = fileURLToPath(new URL("../output/", import.meta.url));
await mkdir(outputPath, { recursive: true });
const root = await realpath(outputPath);
const sessionPath = `/review/${randomUUID()}`;
const token = randomUUID();
const queue = await connectQueue("owner");

function redirect(response, id) {
  response.writeHead(303, { Location: `${sessionPath}/jobs/${id}` }).end();
}

async function formData(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 512 * 1024) throw new Error("Revision request exceeded the size limit.");
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}

async function show(response, job, output, status = 200, message) {
  const instagram = await publishingStatus(root, job.id);
  response.writeHead(status, { "Content-Type": "text/html; charset=utf-8" })
    .end(reviewPage(job, output, { token, revisionKey: randomUUID(), message, instagram }));
}

const server = createServer(async (request, response) => {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "same-origin");
  response.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; media-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  try {
    if (request.headers.host !== `${host}:${port}`) return response.writeHead(403).end();
    const pathname = new URL(request.url, origin).pathname;
    if (!pathname.startsWith(`${sessionPath}/`)) return response.writeHead(404).end();
    const [, jobs, id, mode, extra] = pathname.slice(sessionPath.length).split("/");
    if (jobs !== "jobs" || !JOB_ID.test(id ?? "") || extra !== undefined ||
        (mode !== undefined && mode !== "video")) return response.writeHead(404).end("Job not found.");
    if (request.method === "POST" &&
        (mode || request.headers.origin !== origin ||
          !request.headers["content-type"]?.startsWith("application/x-www-form-urlencoded"))) {
      return response.writeHead(403).end("Invalid review request.");
    }
    if (!["GET", "HEAD", "POST"].includes(request.method)) return response.writeHead(405).end();

    const job = await queue.rpc("inspect", { job_id: id });
    if (!job) return response.writeHead(404).end("Job not found.");
    const output = await readJobOutput(root, job);

    if (mode === "video") {
      if (!output?.video) return response.writeHead(404).end("MP4 unavailable.");
      const { file, size } = output.video;
      const range = mediaRange(request.headers.range, size);
      if (!range) return response.writeHead(416, { "Content-Range": `bytes */${size}` }).end();
      const { start, end, partial } = range;
      const headers = { "Content-Type": "video/mp4", "Accept-Ranges": "bytes", "Content-Length": end - start + 1 };
      if (partial) headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
      response.writeHead(partial ? 206 : 200, headers);
      if (request.method === "HEAD") return response.end();
      const stream = createReadStream(file, { start, end });
      response.on("close", () => stream.destroy());
      stream.on("error", (error) => response.destroy(error));
      return stream.pipe(response);
    }

    if (request.method !== "POST") return await show(response, job, output);
    const form = await formData(request);
    if (form.get("token") !== token) return response.writeHead(403).end("Invalid review form.");
    try {
      const action = form.get("action");
      if (action === "revise") {
        const key = form.get("revisionKey");
        if (!JOB_ID.test(key ?? "")) throw new Error("Invalid revision key.");
        const plan = JSON.parse(form.get("plan") ?? "");
        if (Boolean(plan.testOnly) !== Boolean(job.plan.testOnly)) {
          throw new Error("A revision must keep the original job's fixture or production mode.");
        }
        const submission = prepareSubmission(`revision-${id}-${key}`, plan, {
          allowTestFixture: plan.testOnly === true, sourcesVerified: form.get("verified") === "on",
        });
        const revision = submission.name
          ? await queue.call(submission.name, submission.args)
          : await queue.rpc(submission.operation, submission.args);
        return redirect(response, revision.id);
      }
      if (action === "instagram") {
        if (!job.source_verified_at || job.plan?.testOnly === true ||
            !["ready_for_review", "approved"].includes(job.status)) {
          throw new Error("Only a verified production video can be sent to Instagram.");
        }
        const caption = form.get("caption");
        instagramCaption(caption, job.plan);
        const bytes = await reelBytes(output);
        const approved = job.status === "approved" ? job : await queue.rpc("approve", { job_id: id });
        await queueInstagram(root, approved, bytes, caption);
        return redirect(response, id);
      }
      if (!["approve", "reject"].includes(action)) throw new Error("Unknown review action.");
      if (action === "approve" && !output?.video) throw new Error("The MP4 must be available for approval.");
      await queue.rpc(action, { job_id: id });
      return redirect(response, id);
    } catch (error) {
      return await show(response, job, output, 400, error.message);
    }
  } catch (error) {
    console.error(error.message);
    response.writeHead(500).end("Unable to load the video job. Check the local review console.");
  }
});
try {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, resolve);
  });
  console.log(`Open ${origin}${sessionPath}/jobs/${initialId}`);
  await new Promise((resolve) => {
    process.once("SIGINT", resolve);
    process.once("SIGTERM", resolve);
  });
} finally {
  server.close();
  await queue.close();
}
