import { NextResponse } from "next/server";
import { PrivateFileResource } from "@prisma/client";
import { z } from "zod";
import { withRlsContext } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/security/audit";
import {
  createSignedFileUrl,
  sanitizeUploadedFile,
  storePrivateFileBuffer,
} from "@/lib/security/files";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { generateUuidV7 } from "@/lib/security/uuid";
import { COMMITTEE_ROLES, RESIDENT_PORTAL_ROLES, withAuth } from "@/lib/security/with-auth";

const resourceTypeSchema = z.enum(["NOTICE", "BYLAW", "TICKET", "FEEDBACK", "RECEIPT"]);

export const POST = withAuth(
  async ({ req, session, meta }) => {
    const formData = await req.formData();
    const fileEntry = formData.get("file");
    const resourceRaw = String(formData.get("resourceType") ?? "TICKET");

    const parsedType = resourceTypeSchema.safeParse(resourceRaw);
    if (!parsedType.success) {
      return NextResponse.json({ error: "Invalid file resource type." }, { status: 400 });
    }

    const resourceType = parsedType.data as PrivateFileResource;
    const isCommittee = COMMITTEE_ROLES.includes(session.role);

    if ((resourceType === "NOTICE" || resourceType === "BYLAW" || resourceType === "RECEIPT") && !isCommittee) {
      return NextResponse.json(
        { error: "Only committee members may upload notices, bylaws, or receipts." },
        { status: 403 }
      );
    }

    if (!(fileEntry instanceof File)) {
      return NextResponse.json({ error: "No file uploaded." }, { status: 400 });
    }

    const rawBuffer = Buffer.from(await fileEntry.arrayBuffer());
    const allowPdf = isCommittee || resourceType === "RECEIPT";

    let cleanFile;
    try {
      cleanFile = await sanitizeUploadedFile(rawBuffer, { allowPdf });
    } catch (err) {
      const code = err instanceof Error ? err.message : "UPLOAD_REJECTED";
      return NextResponse.json(
        { error: `File rejected (${code}). Only verified JPEG, PNG${allowPdf ? ", or PDF" : ""} files are accepted.` },
        { status: 400 }
      );
    }

    const { storageKey } = await storePrivateFileBuffer(cleanFile.buffer, cleanFile.extension);
    const fileId = generateUuidV7();
    const safeName = sanitizePlainText(fileEntry.name).slice(0, 120) || `upload.${cleanFile.extension}`;

    await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        await tx.privateFile.create({
          data: {
            id: fileId,
            ownerUserId: session.userId,
            flatId: resourceType === "NOTICE" || resourceType === "BYLAW" ? null : session.flatId,
            storageKey,
            originalName: safeName,
            mimeType: cleanFile.mimeType,
            sizeBytes: cleanFile.sizeBytes,
            sha256Hex: cleanFile.sha256Hex,
            resourceType,
          },
        });
      }
    );

    await writeAuditLog({
      actorId: session.userId,
      role: session.role,
      action: "FILE_UPLOADED",
      targetResource: `private_file:${fileId}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { mimeType: cleanFile.mimeType, sizeBytes: cleanFile.sizeBytes, resourceType },
    });

    const signedUrl = createSignedFileUrl(fileId, session.userId, 60);

    return NextResponse.json(
      {
        fileId,
        mimeType: cleanFile.mimeType,
        sizeBytes: cleanFile.sizeBytes,
        signedUrl,
        expiresInSeconds: 60,
      },
      { status: 201 }
    );
  },
  {
    allowedRoles: RESIDENT_PORTAL_ROLES,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
  }
);
