/**
 * NEON DUO ARCADE — SECURE ONE-TIME CODE & TRIAL BACKEND
 * Host free on Cloudflare Workers + KV Namespace ("ARCADE_KV")
 * 
 * Environment Variables (Set in Cloudflare Dashboard -> Settings -> Variables):
 * - ADMIN_SECRET: "your-private-admin-password" (keep secret!)
 */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*", // Change "*" to your Netlify domain once live!
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    const clientIP = request.headers.get("CF-Connecting-IP") || "unknown";

    // 1. CHECK / INCREMENT FREE TRIAL BY IP + DEVICE FINGERPRINT
    if (url.pathname === "/api/play" && request.method === "POST") {
      const { deviceId } = await request.json();
      const key = `trial:${clientIP}:${deviceId || "anon"}`;
      const record = JSON.parse((await env.ARCADE_KV.get(key)) || '{"plays":0,"unlocked":false}');

      if (record.unlocked) {
        return json({ allowed: true, unlocked: true, remaining: 999 }, corsHeaders);
      }

      if (record.plays >= 5) {
        return json({ allowed: false, unlocked: false, remaining: 0 }, corsHeaders);
      }

      record.plays += 1;
      await env.ARCADE_KV.put(key, JSON.stringify(record));
      return json({ allowed: true, unlocked: false, remaining: 5 - record.plays }, corsHeaders);
    }

    // 2. REDEEM A ONE-TIME USE CODE (BURNS IMMEDIATELY UPON USE)
    if (url.pathname === "/api/redeem" && request.method === "POST") {
      const { code, deviceId } = await request.json();
      const cleanCode = (code || "").trim().toUpperCase();

      if (!cleanCode) {
        return json({ success: false, message: "Enter a valid code." }, corsHeaders, 400);
      }

      const codeKey = `code:${cleanCode}`;
      const codeStatus = await env.ARCADE_KV.get(codeKey);

      if (!codeStatus || codeStatus !== "VALID") {
        return json({ success: false, message: "Invalid or already used code!" }, corsHeaders, 403);
      }

      // Burn the code forever so nobody else can reuse it
      await env.ARCADE_KV.put(codeKey, `USED_BY_${clientIP}_${Date.now()}`);

      // Mark this IP/Device as permanently unlocked
      const trialKey = `trial:${clientIP}:${deviceId || "anon"}`;
      await env.ARCADE_KV.put(trialKey, JSON.stringify({ plays: 5, unlocked: true }));

      return json({ success: true, message: "Unlocked permanently!" }, corsHeaders);
    }

    // 3. ADMIN ENDPOINT: GENERATE NEW ONE-TIME CODES FOR YOUR BUYERS
    // Call: POST /api/admin/generate with Header "Authorization: Bearer YOUR_ADMIN_SECRET"
    if (url.pathname === "/api/admin/generate" && request.method === "POST") {
      const auth = request.headers.get("Authorization");
      if (auth !== `Bearer ${env.ADMIN_SECRET}`) {
        return json({ error: "Unauthorized" }, corsHeaders, 401);
      }

      const { count = 10 } = await request.json().catch(() => ({}));
      const generated = [];

      for (let i = 0; i < Math.min(count, 50); i++) {
        const randomPart = crypto.randomUUID().split("-")[0].toUpperCase();
        const newCode = `ND-${randomPart}`;
        await env.ARCADE_KV.put(`code:${newCode}`, "VALID");
        generated.push(newCode);
      }

      return json({ codes: generated }, corsHeaders);
    }

    return json({ status: "Neon Duo Secure API Running" }, corsHeaders);
  },
};

function json(data, headers, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}
