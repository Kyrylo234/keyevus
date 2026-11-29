import { isMediaVisual } from "./visuals.mjs";
import { imageAttribution } from "./visuals.mjs";

const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const html = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => entities[character]);

function link(url, label) {
  try {
    if (!["http:", "https:"].includes(new URL(url).protocol)) return html(label);
    return `<a href="${html(url)}" target="_blank" rel="noopener noreferrer">${html(label)}</a>`;
  } catch {
    return html(label);
  }
}

function date(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC")
    : "—";
}

const css = `
:root{color-scheme:dark;font:16px/1.55 system-ui,sans-serif;background:#0d1218;color:#eef1f4}
body{max-width:1140px;margin:auto;padding:clamp(16px,5vw,64px)}
header{margin-bottom:28px} h1{font-size:clamp(30px,5vw,52px);line-height:1.08;margin:.2em 0}
h2,h3{line-height:1.2} h2{margin:0 0 16px} h3{margin:1.4em 0 .35em}
p{margin:.5em 0} a{color:#9cd3ff} small,.muted{color:#a9bac9} small{text-transform:uppercase;letter-spacing:.14em}
main{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);gap:24px}
section{background:#151e28;border:1px solid #2e4051;border-radius:12px;padding:22px;margin-bottom:18px}
video{display:block;width:100%;max-height:70vh;background:#080d12;border-radius:6px}
dl{display:grid;grid-template-columns:auto 1fr;gap:8px 16px}dd{margin:0}dt{color:#a9bac9}
.actions{display:flex;flex-wrap:wrap;gap:10px}button{font:inherit;font-weight:650;padding:8px 16px;border:0;border-radius:6px;cursor:pointer;background:#a1ddbf;color:#0d2920}
button[value=reject]{background:#e5a0a0;color:#451716} textarea{box-sizing:border-box;width:100%;min-height:230px;background:#0d1218;color:inherit;border:1px solid #52677a;border-radius:6px;padding:12px;font:14px/1.5 monospace}
label{display:block;margin:12px 0} summary{cursor:pointer;font-weight:650}.notice{border-left:3px solid #e5a0a0;padding-left:12px}
@media(max-width:760px){main{grid-template-columns:1fr}}
`;

export function reviewPage(job, output, { token, revisionKey, message, instagram } = {}) {
  const plan = job.plan ?? {};
  const id = html(job.id);
  const status = html(job.status.replaceAll("_", " "));
  const attribution = imageAttribution(plan);
  const scenes = Array.isArray(plan.scenes) ? plan.scenes.filter((scene) => scene && typeof scene === "object") : [];
  const body = scenes.map((scene) => `<article>
    <h3>${html(scene.headline || scene.kind)}</h3>
    <p>${html(scene.narration)}</p>
    ${(Array.isArray(scene.sources) ? scene.sources : []).filter(Boolean).map((source) => `<p>${link(source.url, source.publisher)} <span class="muted">· ${html(date(source.publishedAt))}</span><br>${html(source.evidence)}</p>`).join("")}
    ${(Array.isArray(scene.visuals) ? scene.visuals : []).filter(isMediaVisual).map((visual) => `<p>${html(visual.label)} · ${link(visual.sourceUrl, visual.credit)} <span class="muted">· ${html(visual.license)}</span></p>`).join("")}
  </article>`).join("");
  const tokenField = `<input type="hidden" name="token" value="${html(token)}">`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>keyevus review</title><style>${css}</style></head><body>
<header><small>keyevus video review</small><h1>${html(plan.title || "Video job")}</h1><p class="muted">${status} · ${id}</p></header>
${message ? `<p class="notice" role="alert">${html(message)}</p>` : ""}
<main><div>
  <section><h2>Preview</h2>${output?.video ? `<video controls playsinline preload="metadata" src="${id}/video"></video>` : "<p>The MP4 is unavailable on this Mac.</p>"}</section>
  <section><h2>Job details</h2><dl><dt>Created</dt><dd>${html(date(job.created_at))}</dd>
    <dt>Render time</dt><dd>${Number.isFinite(output?.details?.elapsedSeconds) ? `${output.details.elapsedSeconds.toFixed(1)} sec` : "—"}</dd>
    <dt>Attempts</dt><dd>${html(job.attempts)}</dd>
    <dt>Reviewed</dt><dd>${html(date(job.reviewed_at))}</dd></dl>
    ${job.error ? `<p class="notice">${html(job.error)}</p>` : ""}
    ${job.status === "ready_for_review" ? `<form method="post" action="${id}" class="actions">${tokenField}
      ${output?.video ? '<button name="action" value="approve">Approve</button>' : ""}
      <button name="action" value="reject">Reject</button></form>` : ""}
  </section>
</div><div>
  ${instagram || (output?.video && job.source_verified_at && plan.testOnly !== true &&
      ["ready_for_review", "approved"].includes(job.status)) ? `<section><h2>Instagram @keyevus</h2>
    ${instagram ? `<p>${html(instagram)}</p>` : `<form method="post" action="${id}">${tokenField}
      <label for="caption">Instagram caption</label>
      <textarea id="caption" name="caption" maxlength="2200" required>${html((scenes.find((scene) => scene.kind === "story")?.headline || plan.title || "").slice(0, 2200))}</textarea>
      ${attribution ? `<p>These image credits are included in the posted caption.</p><pre>${html(attribution)}</pre>` : ""}
      <p class="muted">This queues this exact cut for automatic publication as a Reel.</p>
      <button name="action" value="instagram">${job.status === "approved" ? "Queue Instagram Reel" : "Approve &amp; queue Instagram Reel"}</button>
    </form>`}</section>` : ""}
  <section><h2>Script and credits</h2>${body}</section>
  <section><details><summary>Queue a revision</summary>
    <p>Edit the narration, captions’ source text, voice choice, speed, or visual cuts in the plan.</p>
    <form method="post" action="${id}">${tokenField}
      <input type="hidden" name="revisionKey" value="${html(revisionKey)}">
      <label for="plan">Revision plan JSON</label><textarea id="plan" name="plan" required>${html(JSON.stringify(plan, null, 2))}</textarea>
      ${plan.testOnly === true ? "" : '<label><input type="checkbox" name="verified" required> I reviewed the sources for this revision.</label>'}
      <button name="action" value="revise">Queue revision</button>
    </form>
  </details></section>
</div></main></body></html>`;
}
