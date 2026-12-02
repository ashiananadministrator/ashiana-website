import { redirect } from "next/navigation";
import { withRlsContext } from "@/lib/db/prisma";
import { readServerSession, RESIDENT_PORTAL_ROLES } from "@/lib/security/with-auth";
import { ResidentPortalClient } from "@/components/ResidentPortalClient";

export default async function ResidentPortalPage() {
  const session = await readServerSession();
  if (!session || !RESIDENT_PORTAL_ROLES.includes(session.role)) {
    redirect("/login?next=/resident");
  }

  const user = await withRlsContext(
    { userId: session.userId, role: session.role, flatId: session.flatId },
    async (tx) => {
      return tx.user.findUnique({
        where: { id: session.userId },
        include: { flat: true },
      });
    }
  );

  if (!user) redirect("/login");

  const flatLabel = user.flat
    ? `Bldg ${user.flat.buildingNo} (${user.flat.wing}) • Flat ${user.flat.flatNumber}`
    : null;

  return <ResidentPortalClient role={user.role} fullName={user.fullName} flatLabel={flatLabel} />;
}
