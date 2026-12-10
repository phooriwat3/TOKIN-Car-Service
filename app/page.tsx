"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "@/components/app-provider";
import { landingPathForRole } from "@/lib/role-routes";
import { privilegedRoles } from "@/lib/route-access";

export default function Home() {
  const { authenticated, configured, loading, role } = useApp();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    router.replace(
      authenticated && privilegedRoles.includes(role)
        ? landingPathForRole[role]
        : configured ? "/request" : landingPathForRole.admin,
    );
  }, [authenticated, configured, loading, role, router]);

  return <main className="grid min-h-screen place-items-center bg-canvas text-sm text-slate-600">Opening workspace...</main>;
}
