import type { CreateEmailOptions, Resend } from "resend";
import { logger } from "@/lib/logger";

type EmailSender = Pick<Resend, "emails">;

/**
 * Sends a notification email without failing the surrounding request.
 *
 * The Resend SDK reports API failures (invalid key, quota, invalid address…)
 * through `{ error }` instead of throwing, so both paths must be checked.
 * Returns whether the email was accepted by Resend.
 */
export async function sendNotificationEmail(
  sender: EmailSender,
  payload: CreateEmailOptions,
  context: Record<string, unknown> & { notification: string }
): Promise<boolean> {
  const recipientCount = Array.isArray(payload.to) ? payload.to.length : 1;
  try {
    const { data, error } = await sender.emails.send(payload);
    if (error) {
      logger.error("email.send_failed", { ...context, recipientCount, error });
      return false;
    }
    logger.info("email.sent", { ...context, recipientCount, emailId: data?.id });
    return true;
  } catch (error) {
    logger.error("email.send_failed", { ...context, recipientCount, error });
    return false;
  }
}
