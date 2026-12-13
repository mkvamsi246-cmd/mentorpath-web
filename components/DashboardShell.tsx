"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth, UserRole, dashboardPath } from "../lib/auth-context";

interface Props {
  requiredRole: UserRole;
  children: (displayName: string) => React.ReactNode;
}

export default function DashboardShell({ requiredRole, children }: Props) {
  const { user, loading, signOut } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace("/login");
      return;
    }
    if (user.role !== requiredRole) {
      router.replace(dashboardPath(user.role));
    }
  }, [loading, user, requiredRole, router]);

  if (loading || !user || user.role !== requiredRole) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <p className="text-[#0A2540] text-sm">Loading…</p>
      </div>
    );
  }

  async function handleSignOut() {
    await signOut();
    router.push("/login");
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      {/* Top nav */}
      <header className="bg-[#0A2540] text-white px-6 py-0 flex items-center justify-between h-16 shadow-lg">
        <div className="flex items-center gap-1.5">
          <span className="text-xl font-black tracking-tight">Mentor</span>
          <span className="text-xl font-black text-[#F4B942] tracking-tight">Path</span>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-sm text-blue-200 hidden sm:block">{user.email}</span>
          <button
            onClick={handleSignOut}
            className="text-xs bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg px-3 py-1.5 transition-colors"
          >
            Sign out
          </button>
        </div>
      </header>

      {/* Page content */}
      <main className="flex-1 p-6 md:p-10 max-w-6xl mx-auto w-full">
        {children(user.displayName ?? user.email ?? "User")}
      </main>
    </div>
  );
}
