const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || process.env.STORAGE_REST_API_URL || process.env.STORAGE_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || process.env.STORAGE_REST_API_TOKEN || process.env.STORAGE_TOKEN;

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

async function redis(path) {
  const response = await fetch(`${REDIS_URL}${path}`, {
    headers: { Authorization: `Bearer ${REDIS_TOKEN}` }
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || `Redis ${response.status}`);
  return json.result;
}

module.exports = async function handler(req, res) {
  if (process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return sendJson(res, 401, { error: "Unauthorized" });
  }
  if (!REDIS_URL || !REDIS_TOKEN) return sendJson(res, 500, { error: "Storage is not connected" });

  try {
    const keys = (await redis(`/keys/${encodeURIComponent("wish:*")}`)) || [];
    let deleted = 0;
    for (const key of keys) {
      const saved = await redis(`/get/${encodeURIComponent(key)}`);
      if (!saved) continue;
      const data = JSON.parse(saved);
      if (data.expiresAt && Date.now() > data.expiresAt) {
        const photos = Array.isArray(data.photos) ? data.photos.filter((p) => typeof p === "string" && p.startsWith("http")) : [];
        if (photos.length) {
          try {
            const { del } = await import("@vercel/blob");
            await del(photos);
          } catch (e) {}
        }
        await redis(`/del/${encodeURIComponent(key)}`);
        deleted += 1;
      }
    }
    return sendJson(res, 200, { ok: true, deleted });
  } catch (error) {
    return sendJson(res, 500, { error: "Cleanup failed" });
  }
};
