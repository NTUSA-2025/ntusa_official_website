import prisma from "@/lib/prisma";
import { getAuthRequestMeta } from "@/lib/auth-request-context";
import { logger } from "@/lib/logger";
import { evaluateLoginAlerts } from "@/lib/login-alerts";

export type LoginAuditInput = {
  result: "SUCCESS" | "DENIED";
  email: string | null | undefined;
  role?: string | null;
  department?: string | null;
  reason?: string;
};

const PRUNE_INTERVAL_MS = 60 * 60 * 1000;
let lastPrunedAt = 0;

function retentionDays(): number {
  const days = Number(process.env.LOGIN_AUDIT_RETENTION_DAYS ?? "180");
  return Number.isFinite(days) && days > 0 ? days : 180;
}

async function pruneExpired(now: Date) {
  if (now.getTime() - lastPrunedAt < PRUNE_INTERVAL_MS) return;
  lastPrunedAt = now.getTime();
  const cutoff = new Date(now.getTime() - retentionDays() * 86_400_000);
  try {
    const [events, alerts] = await Promise.all([
      prisma.loginAuditEvent.deleteMany({ where: { createdAt: { lt: cutoff } } }),
      prisma.loginAlertState.deleteMany({ where: { lastSentAt: { lt: cutoff } } }),
    ]);
    if (events.count || alerts.count) {
      logger.info("auth.login_audit_pruned", { deletedEvents: events.count, deletedAlertStates: alerts.count, retentionDays: retentionDays() });
    }
  } catch (error) {
    logger.error("auth.login_audit_prune_failed", { error });
  }
}

/** Test hook: lets each test exercise pruning independently. */
export function resetLoginAuditPruneClock() {
  lastPrunedAt = 0;
}

/**
 * Records a back-office login outcome, then evaluates alert rules.
 * Never throws: an audit or alert failure must not block sign-in.
 */
export async function recordLoginEvent(input: LoginAuditInput): Promise<void> {
  const meta = getAuthRequestMeta();
  const email = input.email?.toLowerCase().trim() || null;
  const fields = {
    result: input.result,
    email,
    emailDomain: email?.split("@")[1] ?? null,
    role: input.role ?? null,
    department: input.department ?? null,
    reason: input.reason ?? null,
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? null,
    requestId: meta.requestId ?? null,
    ip: meta.ip ?? null,
    userAgent: meta.userAgent ?? null,
  };

  const logFields = {
    requestId: fields.requestId ?? undefined,
    actor: email,
    role: fields.role,
    department: fields.department,
    reason: fields.reason ?? undefined,
    ip: fields.ip,
    userAgent: fields.userAgent,
  };
  if (input.result === "SUCCESS") logger.info("auth.login_succeeded", logFields);
  else logger.warn("auth.login_denied", logFields);

  try {
    const event = await prisma.loginAuditEvent.create({ data: fields });
    await evaluateLoginAlerts(event);
  } catch (error) {
    logger.error("auth.login_audit_write_failed", { requestId: fields.requestId ?? undefined, actor: email, result: input.result, error });
  }

  await pruneExpired(new Date());
}
