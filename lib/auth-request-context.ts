import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Request metadata made available to NextAuth callbacks, which do not receive
 * the request object. Only these three fields are kept; cookies, tokens and
 * other headers never enter this context.
 */
export type AuthRequestMeta = {
  requestId?: string;
  ip?: string;
  userAgent?: string;
};

const storage = new AsyncLocalStorage<AuthRequestMeta>();

const MAX_USER_AGENT_LENGTH = 300;
const IP_PATTERN = /^[0-9a-fA-F:.]{2,45}$/;

function trustedProxyHops(): number {
  const hops = Number(process.env.AUTH_TRUSTED_PROXY_HOPS ?? "1");
  return Number.isInteger(hops) && hops >= 1 ? hops : 1;
}

/**
 * Picks the client IP appended by our own reverse proxy. Caddy and Vercel
 * append the connecting address as the rightmost X-Forwarded-For entry, so
 * entries further left are client-controlled and must not be trusted.
 */
export function clientIpFrom(headers: Headers): string | undefined {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const entries = forwarded.split(",").map((entry) => entry.trim()).filter(Boolean);
    const candidate = entries[entries.length - trustedProxyHops()];
    if (candidate && IP_PATTERN.test(candidate)) return candidate;
    return undefined;
  }
  const realIp = headers.get("x-real-ip")?.trim();
  return realIp && IP_PATTERN.test(realIp) ? realIp : undefined;
}

export function authRequestMetaFrom(request: Request): AuthRequestMeta {
  const { headers } = request;
  const userAgent = headers.get("user-agent")?.slice(0, MAX_USER_AGENT_LENGTH) || undefined;
  return {
    requestId: headers.get("x-vercel-id") ?? headers.get("x-request-id") ?? undefined,
    ip: clientIpFrom(headers),
    userAgent,
  };
}

export function runWithAuthRequest<T>(request: Request, fn: () => T): T {
  return storage.run(authRequestMetaFrom(request), fn);
}

export function getAuthRequestMeta(): AuthRequestMeta {
  return storage.getStore() ?? {};
}
