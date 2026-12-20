// Cloudflare Pages Function: POST /api/transcribe
// Transcribes short learner speech clips via Workers AI (@cf/openai/whisper-large-v3-turbo).
// Privacy: audio is processed in memory and discarded immediately — never stored, never logged.

export const MODEL = "@cf/openai/whisper-large-v3-turbo";
export const MAX_BYTES = 2 * 1024 * 1024; // 2 MB
export const RATE_LIMIT_MAX = 30;         // requests per IP per window
export const RATE_LIMIT_WINDOW_MS = 60_000;

export const ALLOWED_TYPES = new Set([
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/aac",
  "audio/webm",
  "audio/ogg",
  "audio/wav",
  "audio/x-wav",
  "audio/mpeg",
  "video/mp4",
  "video/webm",
]);

const rateMap = new Map();

export function resetRateLimit() {
  rateMap.clear();
}

function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

function baseMime(type) {
  return String(type || "").split(";")[0].trim().toLowerCase();
}

function getClientIp(request) {
  const cf = request.headers.get("CF-Connecting-IP");
  if (cf) return cf.trim();
  const xff = request.headers.get("X-Forwarded-For");
  if (xff) return xff.split(",")[0].trim();
  return "unknown";
}

function checkRateLimit(ip, now = Date.now()) {
  if (rateMap.size > 500) {
    for (const [k, v] of rateMap) {
      if (v.resetAt <= now) rateMap.delete(k);
    }
  }
  const cur = rateMap.get(ip);
  if (!cur || cur.resetAt <= now) {
    rateMap.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true, retryAfter: 0 };
  }
  if (cur.count >= RATE_LIMIT_MAX) {
    return { allowed: false, retryAfter: Math.max(1, Math.ceil((cur.resetAt - now) / 1000)) };
  }
  cur.count++;
  return { allowed: true, retryAfter: 0 };
}

function uint8ToBase64(bytes) {
  const CHUNK = 8192;
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const sub = bytes.subarray(i, Math.min(i + CHUNK, bytes.length));
    binary += String.fromCharCode.apply(null, sub);
  }
  return btoa(binary);
}

function cleanPrompt(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 240);
}

const MAX_BODY_BYTES = MAX_BYTES + 65536;

async function readCappedFormData(request) {
  if (!request.body || typeof request.body.getReader !== "function") {
    try { return { ok: true, form: await request.formData() }; }
    catch (e) { return { ok: false, status: 400, error: "invalid_form_data" }; }
  }
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        try { await reader.cancel(); } catch (e) { /* ignore */ }
        return { ok: false, status: 413, error: "payload_too_large" };
      }
      chunks.push(value);
    }
  } catch (e) {
    return { ok: false, status: 400, error: "invalid_form_data" };
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    combined.set(c, offset);
    offset += c.byteLength;
  }
  const headers = new Headers();
  const ct = request.headers.get("Content-Type");
  if (ct) headers.set("Content-Type", ct);
  try {
    const form = await new Response(combined, { headers }).formData();
    return { ok: true, form };
  } catch (e) {
    return { ok: false, status: 400, error: "invalid_form_data" };
  }
}

export async function onRequestPost(context) {
  const { request, env } = context || {};
  if (!request) return json({ error: "bad_request" }, 400);

  const rl = checkRateLimit(getClientIp(request));
  if (!rl.allowed) {
    return json({ error: "rate_limited" }, 429, { "Retry-After": String(rl.retryAfter) });
  }

  if (!env || !env.AI || typeof env.AI.run !== "function") {
    return json({ error: "ai_unavailable" }, 503);
  }

  const ct = String(request.headers.get("Content-Type") || "").toLowerCase();
  if (!ct.includes("multipart/form-data")) {
    return json({ error: "unsupported_media_type" }, 415);
  }

  const cl = Number(request.headers.get("Content-Length") || 0);
  if (cl > MAX_BODY_BYTES) {
    return json({ error: "payload_too_large" }, 413);
  }

  const parsed = await readCappedFormData(request);
  if (!parsed.ok) {
    return json({ error: parsed.error }, parsed.status);
  }
  const form = parsed.form;

  const audio = form.get("audio");
  if (!audio || typeof audio === "string" || typeof audio.arrayBuffer !== "function") {
    return json({ error: "missing_audio" }, 400);
  }

  const mime = baseMime(audio.type);
  if (!mime || !ALLOWED_TYPES.has(mime)) {
    return json({ error: "unsupported_audio_type" }, 415);
  }

  const size = typeof audio.size === "number" ? audio.size : 0;
  if (size > MAX_BYTES) {
    return json({ error: "payload_too_large" }, 413);
  }

  const buf = await audio.arrayBuffer();
  if (!buf || buf.byteLength === 0) {
    return json({ error: "empty_audio" }, 400);
  }
  if (buf.byteLength > MAX_BYTES) {
    return json({ error: "payload_too_large" }, 413);
  }

  const prompt = cleanPrompt(form.get("prompt") || form.get("target") || "");
  const payload = {
    audio: uint8ToBase64(new Uint8Array(buf)),
    task: "transcribe",
    language: "en",
  };
  if (prompt) payload.initial_prompt = prompt;

  try {
    const result = await env.AI.run(MODEL, payload);
    const text = result && typeof result.text === "string" ? result.text.trim() : "";
    return json({ text }, 200);
  } catch (e) {
    const msg = String((e && e.message) || "").toLowerCase();
    const isQuota = msg.includes("429") || msg.includes("quota") || msg.includes("limit") || msg.includes("neuron");
    return json({ error: isQuota ? "quota_exceeded" : "transcription_failed" }, isQuota ? 429 : 502);
  }
}

export function onRequestHead() {
  return new Response(null, {
    status: 204,
    headers: { "Cache-Control": "no-store" },
  });
}

export function onRequest(context) {
  const method = context && context.request && context.request.method;
  if (method === "POST") {
    return onRequestPost(context);
  }
  if (method === "HEAD") {
    return onRequestHead();
  }
  return json({ error: "method_not_allowed" }, 405, { Allow: "POST, HEAD" });
}
