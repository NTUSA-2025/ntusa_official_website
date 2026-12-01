import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { isPublicCaseTableMissing, latestPublicProgress } from "@/lib/student-rights-cases";

export const dynamic = "force-dynamic";

// This endpoint deliberately returns only data approved for public disclosure.
export async function GET() {
  try {
    const cases = await prisma.publicCase.findMany({
      where: { isPublic: true },
      select: {
        number: true,
        openedAt: true,
        publicSummary: true,
        createdAt: true,
        updatedAt: true,
        timelineEvents: {
          where: { isPublic: true },
          select: { occurredAt: true, publicNote: true, createdAt: true, updatedAt: true },
          orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
        },
      },
      orderBy: { number: "desc" },
    });
    return NextResponse.json(cases.map((caseRecord) => ({
      ...caseRecord,
      currentSituation: latestPublicProgress(caseRecord.timelineEvents),
    })));
  } catch (error) {
    if (isPublicCaseTableMissing(error)) return NextResponse.json([]);
    logger.error("student_rights.public_cases_list_failed", { method: "GET", path: "/api/student-rights/cases", error });
    return NextResponse.json({ errorCode: "INTERNAL_ERROR" }, { status: 500 });
  }
}
