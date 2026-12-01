import { logger } from "@/lib/logger";

const SLACK_TIMEOUT_MS = 3000;

/** Escapes Slack mrkdwn control characters so user-supplied values cannot inject links or mentions. */
export function escapeSlackText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Posts a security alert to the dedicated server-side Slack incoming webhook
 * (LOGIN_ALERT_SLACK_WEBHOOK_URL). This is intentionally separate from the
 * GitHub Actions SLACK_WORKFLOW_URL. Never throws; failures are logged.
 */
export async function sendSlackAlert(text: string, context: Record<string, unknown> & { alert: string }): Promise<boolean> {
  const url = process.env.LOGIN_ALERT_SLACK_WEBHOOK_URL;
  if (!url) {
    logger.warn("slack.not_configured", context);
    return false;
  }

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(SLACK_TIMEOUT_MS),
    });
    if (!response.ok) {
      logger.error("slack.send_failed", { ...context, status: response.status });
      return false;
    }
    logger.info("slack.sent", context);
    return true;
  } catch (error) {
    logger.error("slack.send_failed", { ...context, error });
    return false;
  }
}
