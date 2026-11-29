function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { error: "Method not allowed" });
  }

  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 2_000_000) return sendJson(res, 413, { error: "Photo is too large" });
      chunks.push(chunk);
    }

    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(body.dataUrl || "");
    if (!match) return sendJson(res, 400, { error: "Invalid photo" });

    const buffer = Buffer.from(match[2], "base64");
    if (buffer.length > 1_500_000) return sendJson(res, 413, { error: "Photo is too large" });

    const ext = match[1] === "image/png" ? "png" : match[1] === "image/webp" ? "webp" : "jpg";
    const name = `birthday/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
    const { put } = await import("@vercel/blob");
    const blob = await put(name, buffer, { access: "public", contentType: match[1] });
    return sendJson(res, 200, { ok: true, url: blob.url });
  } catch (error) {
    return sendJson(res, 500, { error: "Upload failed" });
  }
};
