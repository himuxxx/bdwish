const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || process.env.STORAGE_REST_API_URL || process.env.STORAGE_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || process.env.STORAGE_REST_API_TOKEN || process.env.STORAGE_TOKEN;

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

function validSlug(slug) {
  return typeof slug === "string" && /^[a-z0-9][a-z0-9-]{2,39}$/.test(slug);
}

async function redis(command, key, value) {
  const path = value === undefined
    ? `/${command}/${encodeURIComponent(key)}`
    : `/${command}/${encodeURIComponent(key)}`;
  const response = await fetch(`${REDIS_URL}${path}`, {
    method: value === undefined ? "GET" : "POST",
    headers: { Authorization: `Bearer ${REDIS_TOKEN}` },
    body: value === undefined ? undefined : value
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(json.error || `Redis ${response.status}`);
  }
  return json.result;
}

module.exports = async function handler(req, res) {
  if (!REDIS_URL || !REDIS_TOKEN) {
    return sendJson(res, 500, { error: "Storage is not connected" });
  }

  const url = new URL(req.url, "https://localhost");
  const slug = url.searchParams.get("slug");
  if (!validSlug(slug)) {
    return sendJson(res, 400, { error: "Invalid slug" });
  }

  const key = `wish:${slug}`;

  try {
    if (req.method === "GET") {
      const saved = await redis("get", key);
      if (!saved) return sendJson(res, 404, { error: "Wish not found" });
      const data = JSON.parse(saved);
      if (data.expiresAt && Date.now() > data.expiresAt) {
        const photos = Array.isArray(data.photos) ? data.photos.filter((p) => typeof p === "string" && p.startsWith("http")) : [];
        if (photos.length) {
          try {
            const { del } = await import("@vercel/blob");
            await del(photos);
          } catch (e) {}
        }
        await redis("del", key);
        return sendJson(res, 404, { error: "Wish not found" });
      }
      return sendJson(res, 200, { slug, data });
    }

    if (req.method === "POST") {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 4_000_000) return sendJson(res, 413, { error: "Wish is too large" });
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      const data = body.data || body;
      if (!data || typeof data !== "object" || !data.name) {
        return sendJson(res, 400, { error: "Missing wish data" });
      }
      data.expiresAt = Date.now() + 3 * 24 * 60 * 60 * 1000;
      await redis("set", key, JSON.stringify(data));
      return sendJson(res, 200, { ok: true, slug });
    }

    res.setHeader("Allow", "GET, POST");
    return sendJson(res, 405, { error: "Method not allowed" });
  } catch (error) {
    return sendJson(res, 500, { error: "Storage error" });
  }
};
