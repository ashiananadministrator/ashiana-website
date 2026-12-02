import { redirect } from "next/navigation";
import { withRlsContext } from "@/lib/db/prisma";
import { readServerSession, RESIDENT_PORTAL_ROLES } from "@/lib/security/with-auth";
import { FeedbackPortalClient } from "@/components/FeedbackPortalClient";

export default async function FeedbackPage() {
  const session = await readServerSession();
  if (!session || !RESIDENT_PORTAL_ROLES.includes(session.role)) {
    redirect("/login?next=/feedback");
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

  return <FeedbackPortalClient role={user.role} fullName={user.fullName} flatLabel={flatLabel} />;
}
