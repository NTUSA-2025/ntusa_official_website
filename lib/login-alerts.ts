import { Prisma, type LoginAuditEvent } from "@prisma/client";
import prisma from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { escapeSlackText, sendSlackAlert } from "@/lib/slack-alert";

const PRIVILEGED_ROLES = new Set(["admin", "reviewer"]);
// Departments with access to non-public administration (student-rights case management).
const PRIVILEGED_DEPARTMENTS = new Set(["資訊部", "學權部"]);

function positiveNumber(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function loginAlertConfig() {
  return {
    denialThreshold: positiveNumber("LOGIN_ALERT_DENIAL_THRESHOLD", 5),
    denialWindowMinutes: positiveNumber("LOGIN_ALERT_DENIAL_WINDOW_MINUTES", 15),
    cooldownMinutes: positiveNumber("LOGIN_ALERT_COOLDOWN_MINUTES", 60),
    historyDays: positiveNumber("LOGIN_ALERT_HISTORY_DAYS", 90),
  };
}

export function isPrivilegedLogin(event: Pick<LoginAuditEvent, "role" | "department">): boolean {
  return PRIVILEGED_ROLES.has(event.role ?? "") || PRIVILEGED_DEPARTMENTS.has(event.department ?? "");
}

/** Reduces a User-Agent to browser/OS family so routine version updates do not count as a new device. */
export function deviceKey(userAgent: string | null | undefined): string | null {
  if (!userAgent) return null;
  return userAgent.toLowerCase().replace(/\d[\d._]*/g, "").replace(/\s+/g, " ").trim() || null;
}

/**
 * Atomically claims the right to send an alert for `key`. Returns false while
 * the key is cooling down, including when another instance claimed it first.
 */
async function claimAlert(key: string, cooldownMinutes: number): Promise<boolean> {
  const now = new Date();
  const cutoff = new Date(now.getTime() - cooldownMinutes * 60_000);
  const updated = await prisma.loginAlertState.updateMany({
    where: { key, lastSentAt: { lt: cutoff } },
    data: { lastSentAt: now, sentCount: { increment: 1 } },
  });
  if (updated.count > 0) return true;
  try {
    await prisma.loginAlertState.create({ data: { key, lastSentAt: now } });
    return true;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false;
    throw error;
  }
}

function describe(event: LoginAuditEvent): string[] {
  const value = (text: string | null | undefined) => escapeSlackText(text || "未知");
  return [
    `環境：${value(event.environment)}`,
    `帳號：${value(event.email)}`,
    `角色／部門：${value(event.role)}／${value(event.department)}`,
    `IP：${value(event.ip)}`,
    `裝置：${value(event.userAgent?.slice(0, 160))}`,
    `時間：${event.createdAt.toISOString()}`,
    `Request ID：${value(event.requestId)}`,
  ];
}

async function alert(kind: string, key: string, text: string, event: LoginAuditEvent, cooldownMinutes: number) {
  const context = { alert: kind, alertKey: key, loginAuditId: event.id, requestId: event.requestId ?? undefined };
  if (!(await claimAlert(key, cooldownMinutes))) {
    logger.info("auth.login_alert_suppressed", context);
    return;
  }
  logger.warn("auth.login_alert", { ...context, actor: event.email, ip: event.ip });
  await sendSlackAlert(text, context);
}

async function checkPrivilegedNewLocation(event: LoginAuditEvent, config: ReturnType<typeof loginAlertConfig>) {
  if (!event.email || !isPrivilegedLogin(event)) return;

  const since = new Date(event.createdAt.getTime() - config.historyDays * 86_400_000);
  const previous = await prisma.loginAuditEvent.findMany({
    where: { result: "SUCCESS", email: event.email, createdAt: { gte: since }, id: { not: event.id } },
    select: { ip: true, userAgent: true },
    orderBy: { createdAt: "desc" },
    take: 500,
  });

  // Without any history there is nothing to compare against; the first login becomes the baseline.
  if (previous.length === 0) {
    logger.info("auth.login_baseline", { actor: event.email, loginAuditId: event.id });
    return;
  }

  const device = deviceKey(event.userAgent);
  const newIp = Boolean(event.ip) && !previous.some((row) => row.ip === event.ip);
  const newDevice = Boolean(device) && !previous.some((row) => deviceKey(row.userAgent) === device);
  if (!newIp && !newDevice) return;

  const reasons = [newIp && "新的 IP", newDevice && "新的裝置"].filter(Boolean).join("、");
  const text = [`:warning: *高權限帳號從${reasons}登入會網後台*`, ...describe(event), "若非本人操作，請立即停用帳號並撤銷 Google 工作階段。"].join("\n");
  await alert("privileged_new_location", `new-location:${event.email}:${event.ip ?? "-"}:${device ?? "-"}`, text, event, config.cooldownMinutes);
}

async function checkRepeatedDenials(event: LoginAuditEvent, config: ReturnType<typeof loginAlertConfig>) {
  const subject = event.ip ? { ip: event.ip } : event.email ? { email: event.email } : null;
  if (!subject) return;

  const since = new Date(event.createdAt.getTime() - config.denialWindowMinutes * 60_000);
  const count = await prisma.loginAuditEvent.count({
    where: { result: "DENIED", createdAt: { gte: since }, ...subject },
  });
  if (count < config.denialThreshold) return;

  const subjectLabel = event.ip ? `IP ${escapeSlackText(event.ip)}` : `帳號 ${escapeSlackText(event.email ?? "")}`;
  const text = [
    `:rotating_light: *會網後台短時間內多次拒絕登入*`,
    `${subjectLabel} 在 ${config.denialWindowMinutes} 分鐘內被拒絕 ${count} 次（門檻 ${config.denialThreshold}）。`,
    "最近一次：",
    ...describe(event),
    "此為告警，系統不會自動封鎖。",
  ].join("\n");
  const key = event.ip ? `denials:ip:${event.ip}` : `denials:email:${event.email}`;
  await alert("repeated_denials", key, text, event, config.cooldownMinutes);
}

/** Evaluates alert rules for a freshly recorded login event. Never throws. */
export async function evaluateLoginAlerts(event: LoginAuditEvent): Promise<void> {
  const config = loginAlertConfig();
  try {
    if (event.result === "SUCCESS") await checkPrivilegedNewLocation(event, config);
    else await checkRepeatedDenials(event, config);
  } catch (error) {
    logger.error("auth.login_alert_failed", { loginAuditId: event.id, requestId: event.requestId ?? undefined, error });
  }
}
