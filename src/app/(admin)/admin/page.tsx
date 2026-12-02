import { redirect } from "next/navigation";
import { withRlsContext } from "@/lib/db/prisma";
import { COMMITTEE_ROLES, readServerSession } from "@/lib/security/with-auth";
import { AdminDashboardClient } from "@/components/AdminDashboardClient";

export default async function AdminPage() {
  const session = await readServerSession();
  if (!session || !COMMITTEE_ROLES.includes(session.role)) {
    redirect("/login?next=/admin");
  }
  if (!session.mfaVerified) {
    redirect("/login?mfa=required");
  }

  const user = await withRlsContext(
    { userId: session.userId, role: session.role, flatId: session.flatId },
    async (tx) => {
      return tx.user.findUnique({
        where: { id: session.userId },
        select: { role: true, fullName: true },
      });
    }
  );

  if (!user) redirect("/login");

  return <AdminDashboardClient role={user.role} fullName={user.fullName} />;
}
