import { redirect } from "next/navigation";
import { withRlsContext } from "@/lib/db/prisma";
import { readServerSession } from "@/lib/security/with-auth";
import { GuardTerminalClient } from "@/components/GuardTerminalClient";

export default async function GuardPage() {
  const session = await readServerSession();
  if (!session || (session.role !== "GATE_GUARD" && session.role !== "ADMIN")) {
    redirect("/login?next=/guard");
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

  return <GuardTerminalClient role={user.role} fullName={user.fullName} />;
}
