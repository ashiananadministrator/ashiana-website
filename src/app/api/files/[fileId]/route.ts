import { NextRequest, NextResponse } from "next/server";
import { withRlsContext } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/security/audit";
import { readPrivateFileBuffer, verifySignedFileToken } from "@/lib/security/files";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { isValidUuid } from "@/lib/security/uuid";
import { COMMITTEE_ROLES, RESIDENT_PORTAL_ROLES, withAuth } from "@/lib/security/with-auth";

export const GET = withAuth(
  async ({ req, session, meta }) => {
    const segments = req.nextUrl.pathname.split("/");
    const fileId = segments[segments.length - 1] ?? "";

    if (!isValidUuid(fileId)) {
      return NextResponse.json({ error: "Invalid file ID." }, { status: 400 });
    }

    const exp = req.nextUrl.searchParams.get("exp");
    const sig = req.nextUrl.searchParams.get("sig");

    if (!verifySignedFileToken(fileId, session.userId, exp, sig)) {
      return NextResponse.json({ error: "Signed file URL expired or invalid." }, { status: 403 });
    }

    const fileRecord = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.privateFile.findUnique({ where: { id: fileId } });
      }
    );

    if (!fileRecord) {
      return NextResponse.json({ error: "File not found." }, { status: 404 });
    }

    const isCommittee = COMMITTEE_ROLES.includes(session.role);
    const isSocietyDoc = fileRecord.resourceType === "NOTICE" || fileRecord.resourceType === "BYLAW";
    const isSameFlat = Boolean(fileRecord.flatId && session.flatId && fileRecord.flatId === session.flatId);
    const isOwner = fileRecord.ownerUserId === session.userId;

    if (!isCommittee && !isSocietyDoc && !isSameFlat && !isOwner) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    const fileBuffer = await readPrivateFileBuffer(fileRecord.storageKey);

    await writeAuditLog({
      actorId: session.userId,
      role: session.role,
      action: "FILE_DOWNLOADED",
      targetResource: `private_file:${fileId}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const safeDownloadName = fileRecord.originalName.replace(/[^a-zA-Z0-9._-]/g, "_");

    return new NextResponse(new Uint8Array(fileBuffer), {
      status: 200,
      headers: {
        "Content-Type": fileRecord.mimeType,
        "Content-Disposition": `attachment; filename="${safeDownloadName}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store, max-age=0",
      },
    });
  },
  {
    allowedRoles: RESIDENT_PORTAL_ROLES,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
  }
);
