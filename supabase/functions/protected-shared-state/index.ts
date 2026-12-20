const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const encoder = new TextEncoder();
const sessionLifetimeMs = 4 * 60 * 60 * 1000;
const maxFailures = 5;
const lockoutMs = 15 * 60 * 1000;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function getSecret(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing required secret: ${name}`);
  return value;
}

async function getSigningKey(): Promise<CryptoKey> {
  const secret = getSecret("APP_EDIT_SESSION_SECRET");
  if (secret.length < 32) throw new Error("APP_EDIT_SESSION_SECRET must be at least 32 characters.");
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function createSessionToken(): Promise<{ token: string; expiresAt: number }> {
  const expiresAt = Date.now() + sessionLifetimeMs;
  const payload = encoder.encode(JSON.stringify({ expiresAt, nonce: crypto.randomUUID() }));
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", await getSigningKey(), payload));
  return { token: `${encodeBase64Url(payload)}.${encodeBase64Url(signature)}`, expiresAt };
}

async function isValidSessionToken(token: unknown): Promise<boolean> {
  if (typeof token !== "string") return false;
  const [encodedPayload, encodedSignature, extra] = token.split(".");
  if (!encodedPayload || !encodedSignature || extra !== undefined) return false;
  try {
    const payload = decodeBase64Url(encodedPayload);
    const session = JSON.parse(new TextDecoder().decode(payload));
    if (!Number.isFinite(session.expiresAt) || session.expiresAt <= Date.now()) return false;
    return await crypto.subtle.verify(
      "HMAC",
      await getSigningKey(),
      decodeBase64Url(encodedSignature),
      payload,
    );
  } catch {
    return false;
  }
}

function getAdminConfig() {
  return {
    url: getSecret("SUPABASE_URL").replace(/\/+$/, ""),
    key: getSecret("SUPABASE_SERVICE_ROLE_KEY"),
  };
}

async function adminRequest(path: string, init: RequestInit = {}): Promise<Response> {
  const { url, key } = getAdminConfig();
  return fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
}

async function getClientIpHash(request: Request): Promise<string> {
  const ip = request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-real-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    "unknown";
  const signature = new Uint8Array(
    await crypto.subtle.sign("HMAC", await getSigningKey(), encoder.encode(ip)),
  );
  return Array.from(signature, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function getAttempt(ipHash: string): Promise<{ failures: number; blocked_until: string | null } | null> {
  const response = await adminRequest(
    `shared_edit_auth_attempts?ip_hash=eq.${ipHash}&select=failures,blocked_until&limit=1`,
  );
  if (!response.ok) throw new Error("Could not check the authentication rate limit.");
  const rows = await response.json();
  return rows[0] || null;
}

async function updateAttempt(ipHash: string, failures: number, blockedUntil: string | null): Promise<void> {
  const response = await adminRequest("shared_edit_auth_attempts?on_conflict=ip_hash", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      ip_hash: ipHash,
      failures,
      blocked_until: blockedUntil,
      updated_at: new Date().toISOString(),
    }),
  });
  if (!response.ok) throw new Error("Could not update the authentication rate limit.");
}

async function clearAttempt(ipHash: string): Promise<void> {
  const response = await adminRequest(`shared_edit_auth_attempts?ip_hash=eq.${ipHash}`, {
    method: "DELETE",
    headers: { Prefer: "return=minimal" },
  });
  if (!response.ok) throw new Error("Could not clear the authentication rate limit.");
}

async function handleAuthentication(request: Request, password: unknown): Promise<Response> {
  const ipHash = await getClientIpHash(request);
  const attempt = await getAttempt(ipHash);
  if (attempt?.blocked_until && Date.parse(attempt.blocked_until) > Date.now()) {
    return jsonResponse({ error: "尝试次数过多，请 15 分钟后再试。" }, 429);
  }

  const supplied = encoder.encode(typeof password === "string" ? password : "");
  const expected = encoder.encode(getSecret("APP_EDIT_PASSWORD"));
  const suppliedHash = new Uint8Array(await crypto.subtle.digest("SHA-256", supplied));
  const expectedHash = new Uint8Array(await crypto.subtle.digest("SHA-256", expected));
  let difference = supplied.length ^ expected.length;
  for (let i = 0; i < suppliedHash.length; i++) difference |= suppliedHash[i] ^ expectedHash[i];
  const validPassword = difference === 0;

  if (!validPassword) {
    const failures = (attempt?.failures || 0) + 1;
    const blockedUntil = failures >= maxFailures
      ? new Date(Date.now() + lockoutMs).toISOString()
      : null;
    await updateAttempt(ipHash, failures >= maxFailures ? 0 : failures, blockedUntil);
    return jsonResponse(
      { error: failures >= maxFailures ? "尝试次数过多，请 15 分钟后再试。" : "密码错误。" },
      failures >= maxFailures ? 429 : 401,
    );
  }

  await clearAttempt(ipHash);
  return jsonResponse(await createSessionToken());
}

async function handleWrite(token: unknown, payload: unknown): Promise<Response> {
  if (!await isValidSessionToken(token)) {
    return jsonResponse({ error: "编辑会话已过期，请重新输入密码。" }, 401);
  }
  if (
    !payload || typeof payload !== "object" ||
    !Array.isArray((payload as Record<string, unknown>).hostsData) ||
    !(payload as Record<string, unknown>).hostsData.length ||
    !Array.isArray((payload as Record<string, unknown>).awardsData) ||
    !(payload as Record<string, unknown>).awardsData.length
  ) {
    return jsonResponse({ error: "台本数据格式无效。" }, 400);
  }

  const response = await adminRequest("shared_app_state?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: "main",
      payload,
      updated_at: new Date().toISOString(),
    }),
  });
  if (!response.ok) {
    console.error("Protected state write failed with status", response.status);
    return jsonResponse({ error: "主台本保存失败，请稍后重试。" }, 502);
  }
  return jsonResponse({ ok: true });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "不支持的请求方式。" }, 405);

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 1_000_000) return jsonResponse({ error: "请求内容过大。" }, 413);

  try {
    const body = await request.json();
    if (body.action === "authenticate") {
      return await handleAuthentication(request, body.password);
    }
    if (body.action === "write") {
      return await handleWrite(body.token, body.payload);
    }
    return jsonResponse({ error: "无效的请求操作。" }, 400);
  } catch (error) {
    console.error("Protected state function failed:", error);
    return jsonResponse({ error: "服务暂不可用，请检查 Supabase 函数配置。" }, 500);
  }
});
