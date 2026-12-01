import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "../../../../lib/auth";
import prisma from "../../../../lib/prisma";
import { revalidatePath } from "next/cache";
import { logger, requestContext } from "@/lib/logger";

function canManageMinute(
  minute: { authorEmail: string | null },
  user: { email?: string | null; role?: string | null; department?: string | null }
) {
  if (!user.email) return false;
  const isAuthor = minute.authorEmail?.toLowerCase() === user.email.toLowerCase();
  const isReviewer = user.role === "admin" || user.role === "reviewer" || user.department === "公關部";
  return isAuthor || isReviewer;
}

function validateMinuteInput(body: unknown) {
  if (!body || typeof body !== "object") return null;
  const { title, date, url } = body as Record<string, unknown>;

  if (typeof title !== "string" || !title.trim()) return null;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date.trim())) return null;
  if (typeof url !== "string" || !url.trim()) return null;

  try {
    const parsedUrl = new URL(url.trim());
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") return null;
  } catch {
    return null;
  }

  return { title: title.trim(), date: date.trim(), url: url.trim() };
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const ctx = requestContext(request);
  let minuteId: string | undefined;
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return NextResponse.json({ errorCode: "UNAUTHORIZED" }, { status: 401 });
    }

    const { id } = await params;
    minuteId = id;
    const minute = await prisma.meetingMinute.findUnique({ where: { id } });
    if (!minute) {
      return NextResponse.json({ errorCode: "NOT_FOUND" }, { status: 404 });
    }

    if (!canManageMinute(minute, session.user)) {
      logger.warn("minutes.forbidden", { ...ctx, actor: session.user.email, role: session.user.role, minuteId: id });
      return NextResponse.json({ errorCode: "FORBIDDEN" }, { status: 403 });
    }

    const input = validateMinuteInput(await request.json());
    if (!input) {
      return NextResponse.json({ errorCode: "INVALID_INPUT" }, { status: 400 });
    }

    const updatedMinute = await prisma.meetingMinute.update({
      where: { id },
      data: input,
    });
    logger.info("minutes.updated", { ...ctx, actor: session.user.email, minuteId: id });

    revalidatePath("/data");
    revalidatePath("/minutes/upload");
    return NextResponse.json(updatedMinute);
  } catch (error) {
    logger.error("minutes.update_failed", { ...ctx, minuteId, error });
    return NextResponse.json({ errorCode: "INTERNAL_ERROR" }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const ctx = requestContext(request);
  let minuteId: string | undefined;
  try {
    const session = await getServerSession(authOptions);
    if (!session || !session.user || !session.user.email) {
      return NextResponse.json({ errorCode: "UNAUTHORIZED" }, { status: 401 });
    }

    const { id } = await params;
    minuteId = id;
    const minute = await prisma.meetingMinute.findUnique({ where: { id } });
    if (!minute) {
      return NextResponse.json({ errorCode: "NOT_FOUND" }, { status: 404 });
    }

    if (!canManageMinute(minute, session.user)) {
      logger.warn("minutes.forbidden", { ...ctx, actor: session.user.email, role: session.user.role, minuteId: id });
      return NextResponse.json({ errorCode: "FORBIDDEN" }, { status: 403 });
    }

    await prisma.meetingMinute.delete({ where: { id } });
    logger.info("minutes.deleted", {
      ...ctx,
      actor: session.user.email,
      minuteId: id,
      minuteTitle: minute.title,
      minuteDate: minute.date,
      minuteAuthor: minute.authorEmail,
    });
    revalidatePath("/data");
    revalidatePath("/minutes/upload");
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    logger.error("minutes.delete_failed", { ...ctx, minuteId, error });
    return NextResponse.json({ errorCode: "INTERNAL_ERROR" }, { status: 500 });
  }
}
