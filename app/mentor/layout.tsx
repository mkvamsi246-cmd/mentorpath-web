"use client";

import { useEffect, useState, useRef, useCallback, Suspense } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useAuth } from "../../lib/auth-context";
import { signOut } from "firebase/auth";
import { auth, db } from "../../lib/firebase";
import { collection, query, where, getDocs, onSnapshot } from "firebase/firestore";

function MentorLayoutInner({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [alertCount, setAlertCount] = useState(0);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const burgerRef = useRef<HTMLButtonElement>(null);

  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    requestAnimationFrame(() => burgerRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!loading && (!user || user.role !== "mentor")) {
      router.replace("/login/");
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (!drawerOpen) return;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeDrawer();
    };
    const onPopState = () => setDrawerOpen(false);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("popstate", onPopState);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("popstate", onPopState);
    };
  }, [drawerOpen, closeDrawer]);

  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, "learners"), where("status", "==", "awaiting-mentor"));
    getDocs(q).then(snap => setAlertCount(snap.docs.filter(d => !d.data().mentorId).length)).catch(() => {});
    const unsubNotifs = onSnapshot(
      query(collection(db, "notifications"), where("userId", "==", user.uid)),
      (snap) => setUnreadNotifCount(snap.docs.filter(d => d.data().read !== true).length),
      () => {}
    );
    return () => unsubNotifs();
  }, [user]);

  if (loading || !user || user.role !== "mentor") {
    return (
      <div style={{ minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--g50)" }}>
        <p style={{ fontSize: 15, color: "var(--g400)" }}>Loading…</p>
      </div>
    );
  }

  const initials = (user.displayName ?? "M")
    .split(" ").map((w: string) => w[0]).join("").substring(0, 2).toUpperCase();

  async function handleSignOut() {
    await signOut(auth);
    router.push("/login/");
  }

  const NAV = [
    { section: "MAIN", items: [
      { label: "Dashboard", href: "/mentor/dashboard/", icon: "ti-layout-dashboard" },
      { label: "My Learners", href: "/mentor/dashboard/?tab=mylearners", icon: "ti-users" },
      { label: "Interviews", href: "/mentor/dashboard/?tab=interviews", icon: "ti-video" },
      { label: "Notifications", href: "/mentor/dashboard/?tab=notifications", icon: "ti-bell-ringing", badge: unreadNotifCount },
      { label: "New Submissions", href: "/mentor/dashboard/?tab=alerts", icon: "ti-bell", badge: alertCount },
    ]},
    { section: "RESOURCES", items: [
      { label: "Browse Vault", href: "/mentor/dashboard/?tab=vault", icon: "ti-database" },
    ]},
  ];

  return (
    <div className="app-shell">
      {/* Mobile top app bar */}
      <header className="app-mobile-topbar">
        <button
          ref={burgerRef}
          type="button"
          className="app-burger"
          onClick={() => setDrawerOpen((o) => !o)}
          aria-expanded={drawerOpen}
          aria-controls="mentor-sidebar"
          aria-label="Open navigation menu"
        >
          <i className="ti ti-menu-2" style={{ fontSize: 20 }} />
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <div style={{ width: 28, height: 28, background: "var(--gold)", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Playfair Display',serif", fontSize: 15, fontWeight: 700, color: "var(--navy)", flexShrink: 0 }}>M</div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 15, fontWeight: 700, color: "#fff", lineHeight: 1.1 }}>MentorPath</div>
            <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "1px", textTransform: "uppercase", color: "var(--gold)" }}>Mentor Portal</div>
          </div>
        </div>
        <button
          type="button"
          className="app-mobile-signout"
          onClick={handleSignOut}
          aria-label="Sign out"
          title="Sign out"
        >
          <i className="ti ti-logout" style={{ fontSize: 19 }} />
        </button>
      </header>

      {drawerOpen && <div className="app-overlay" onClick={closeDrawer} aria-hidden="true" />}

      {/* Sidebar */}
      <aside id="mentor-sidebar" className={`app-sidebar app-sidebar-mentor${drawerOpen ? " open" : ""}`}>
        {/* Glow */}
        <div style={{ position: "absolute", bottom: -50, right: -40, width: 150, height: 150, background: "radial-gradient(circle,rgba(244,185,66,.09),transparent 65%)", pointerEvents: "none" }} />

        {/* Brand */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "17px 15px 13px", borderBottom: "1px solid rgba(255,255,255,.07)" }}>
          <div style={{ width: 31, height: 31, background: "var(--gold)", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Playfair Display',serif", fontSize: 15, fontWeight: 700, color: "var(--navy)", flexShrink: 0 }}>M</div>
          <div>
            <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 16, fontWeight: 700, color: "#fff" }}>MentorPath</div>
            <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: "1.3px", textTransform: "uppercase", color: "var(--gold)", marginTop: 1 }}>Mentor Portal</div>
          </div>
        </div>

        {/* Nav */}
        <nav style={{ flex: 1, padding: "11px 9px 0", overflowY: "auto", position: "relative", zIndex: 1 }}>
          {NAV.map(({ section, items }) => (
            <div key={section}>
              <p style={{ fontSize: 12, fontWeight: 700, letterSpacing: "1.5px", textTransform: "uppercase", color: "rgba(255,255,255,.27)", padding: "0 8px", marginBottom: 3, marginTop: 13 }}>{section}</p>
              {items.map(({ label, href, icon, badge }) => {
                const hrefTab = new URLSearchParams(href.split("?")[1] ?? "").get("tab");
                const currentTab = searchParams.get("tab");
                const onMentorDashboard = pathname.startsWith("/mentor/dashboard");
                const active = onMentorDashboard && (hrefTab === null ? currentTab === null : currentTab === hrefTab);
                return (
                  <Link
                    key={href}
                    href={href}
                    prefetch={false}
                    onClick={(e) => {
                      setDrawerOpen(false);
                      if (onMentorDashboard) {
                        e.preventDefault();
                        window.history.pushState(null, "", href);
                      }
                    }}
                    style={{
                      display: "flex", alignItems: "center", gap: 8, padding: "7.5px 9px", borderRadius: 6, marginBottom: 1,
                      cursor: "pointer", fontSize: 14, fontWeight: active ? 700 : 500, transition: "all .15s",
                      background: active ? "var(--gold)" : "transparent",
                      color: active ? "var(--navy)" : "rgba(255,255,255,.58)",
                      textDecoration: "none", position: "relative",
                    }}
                  >
                    <i className={`ti ${icon}`} style={{ fontSize: 15 }} />
                    {label}
                    {badge != null && badge > 0 && (
                      <span style={{ position: "absolute", right: 8, minWidth: 17, height: 17, background: active ? "var(--navy)" : "var(--red)", borderRadius: 9, fontSize: 12, fontWeight: 700, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", padding: "0 4px" }}>
                        {badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Footer */}
        <div className="app-sidebar-footer" style={{ padding: "12px 14px", borderTop: "1px solid rgba(255,255,255,.07)", position: "relative", zIndex: 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ width: 30, height: 30, borderRadius: "50%", background: "var(--gold)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10.5, fontWeight: 700, color: "var(--navy)", flexShrink: 0 }}>{initials}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{user.displayName ?? "Mentor"}</div>
              <div style={{ fontSize: 12, color: "rgba(255,255,255,.38)" }}>Mentor</div>
            </div>
            <div style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--green)", boxShadow: "0 0 0 2px rgba(22,163,74,.25)", flexShrink: 0 }} />
          </div>
          <button type="button" className="app-drawer-signout" onClick={handleSignOut} title="Sign out">
            <i className="ti ti-logout" style={{ fontSize: 16 }} />
            Sign out
          </button>
        </div>
      </aside>

      {/* Content */}
      <div className="app-content app-content-mentor">{children}</div>
    </div>
  );
}

export default function MentorLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div style={{ minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--g50)" }}><p style={{ fontSize: 15, color: "var(--g400)" }}>Loading…</p></div>}>
      <MentorLayoutInner>{children}</MentorLayoutInner>
    </Suspense>
  );
}
