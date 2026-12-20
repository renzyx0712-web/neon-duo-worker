const ALLOWED_ORIGIN = "https://glowing-arithmetic-992df6.netlify.app";

function corsHeaders(request) {
  const origin = request.headers.get("Origin");
  const allowOrigin = origin === ALLOWED_ORIGIN ? ALLOWED_ORIGIN : "null";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Vary": "Origin"
  };
}

function jsonResponse(request, data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders(request)
    }
  });
}

function generateCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let part = "";
  for (let i = 0; i < 8; i++) {
    part += chars[Math.floor(Math.random() * chars.length)];
  }
  return `ND-${part}`;
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(request)
      });
    }

    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/") {
      return jsonResponse(request, { status: "Neon Duo Secure API Running" });
    }

    if (request.method === "POST" && url.pathname === "/api/play") {
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse(request, { error: "Invalid JSON" }, 400);
      }

      const deviceId = String(body?.deviceId || "").trim();
      if (!deviceId) {
        return jsonResponse(request, { error: "Missing deviceId" }, 400);
      }

      const unlocked = await env.ARCADE_KV.get(`unlocked:${deviceId}`);
      if (unlocked === "true") {
        return jsonResponse(request, { allowed: true, unlocked: true, remaining: 999 });
      }

      const countRaw = await env.ARCADE_KV.get(`plays:${deviceId}`);
      const plays = parseInt(countRaw || "0", 10);

      if (plays >= 5) {
        return jsonResponse(request, { allowed: false, unlocked: false, remaining: 0 });
      }

      const nextPlays = plays + 1;
      await env.ARCADE_KV.put(`plays:${deviceId}`, String(nextPlays));

      return jsonResponse(request, {
        allowed: true,
        unlocked: false,
        remaining: Math.max(0, 5 - nextPlays)
      });
    }

    if (request.method === "POST" && url.pathname === "/api/redeem") {
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse(request, { success: false, message: "Invalid JSON" }, 400);
      }

      const code = String(body?.code || "").trim().toUpperCase();
      const deviceId = String(body?.deviceId || "").trim();

      if (!code || !deviceId) {
        return jsonResponse(request, { success: false, message: "Code and device required." }, 400);
      }

      const key = `code:${code}`;
      const recordRaw = await env.ARCADE_KV.get(key);
      if (!recordRaw) {
        return jsonResponse(request, { success: false, message: "Invalid code." }, 404);
      }

      const record = JSON.parse(recordRaw);
      if (record.used) {
        return jsonResponse(request, { success: false, message: "Code already used." }, 409);
      }

      record.used = true;
      record.usedBy = deviceId;
      record.usedAt = new Date().toISOString();

      await env.ARCADE_KV.put(key, JSON.stringify(record));
      await env.ARCADE_KV.put(`unlocked:${deviceId}`, "true");

      return jsonResponse(request, { success: true, unlocked: true });
    }

    if (request.method === "POST" && url.pathname === "/api/admin/generate") {
      const auth = request.headers.get("Authorization") || "";
      const expected = `Bearer ${env.ADMIN_SECRET || ""}`;
      if (!env.ADMIN_SECRET || auth !== expected) {
        return jsonResponse(request, { error: "Unauthorized" }, 401);
      }

      let body = {};
      try {
        body = await request.json();
      } catch {
        body = {};
      }

      const count = Math.min(Math.max(parseInt(body?.count || "10", 10), 1), 100);
      const codes = [];

      for (let i = 0; i < count; i++) {
        const code = generateCode();
        codes.push(code);
        await env.ARCADE_KV.put(
          `code:${code}`,
          JSON.stringify({ used: false, createdAt: new Date().toISOString() })
        );
      }

      return jsonResponse(request, { codes });
    }

    return jsonResponse(request, { error: "Not found" }, 404);
  }
};
