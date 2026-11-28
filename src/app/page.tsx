import { cookies } from "next/headers";
import { ensureSignedIn } from "@/lib/publik";
import { OpenSpyWorkspace } from "@/components/OpenSpyWorkspace";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const cookieStore = await cookies();
  const { status } = await ensureSignedIn(cookieStore, {
    allowProvision: false,
  });

  return <OpenSpyWorkspace initialGateStatus={status} />;
}
