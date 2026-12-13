"use client";

import { useEffect, useState, useRef, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import {
  collection, doc, getDocs, getDoc, setDoc, updateDoc, deleteDoc,
  orderBy, query, serverTimestamp
} from "firebase/firestore";
import { db, createAuthUserAsAdmin } from "../../../lib/firebase";
import { useToday } from "../../../lib/use-today";
import ResourceViewerModal from "../../../components/ResourceViewerModal";
import {
  MAX_PDF_UPLOAD_BYTES, MAX_TEXT_UPLOAD_BYTES, ResourcePreviewResult,
  formatFileBytes, loadResourcePreview, readFileAsDataUrl,
} from "../../../lib/vault-files";
import {
  COURSE_THEMES, COURSE_TRACKS, CourseInterest, CourseTrack, GENERAL_TRACK,
  getCourseTrack, normalizeCourseDoc, normalizeInterest, slugifyCourseId,
} from "../../../lib/courses";

/* ── Types ── */
interface Mentor { id: string; name: string; username: string; email: string; expertise: string; learnerCount: number; status: string; bio?: string; }
interface Learner { id: string; name: string; username: string; goal: string; mentorName: string | null; status: string; progress: number; }
interface Question { id: string; type: "mcq" | "written"; question?: string; text?: string; interest?: string; choices?: string[]; correctIndex?: number; order: number; }
function questionPrompt(q: Pick<Question, "question" | "text">): string {
  return q.question?.trim() || q.text?.trim() || "";
}
interface VaultItem { id: string; contentType: "video" | "link" | "pdf" | "article"; title: string; url?: string; meta?: string; articleContent?: string; hasUploadedFile?: boolean; fileName?: string; status: string; order: number; }
interface Stats { totalMentors: number; totalLearners: number; activePairs: number; pendingReview: number; mentorsDelta: string; learnersDelta: string; activePairsNote: string; pendingNote: string; }
interface Pair { id: string; learnerName: string; initials: string; avatarColor: string; goal: string; mentorName: string; progress: number; status: "Active" | "Pending"; order: number; }
interface ActivityItem { id: string; text: string; timeAgo: string; dotColor: string; order: number; }

const AVATAR_COLORS = ["#1E3A5F","#1B6B5E","#6B3FA0","#2E3E5C","#0e7490","#be185d"];
const ini = (n: string) => n.split(" ").map(x => x[0]).join("").substring(0, 2).toUpperCase();
const avColor = (i: number) => AVATAR_COLORS[i % AVATAR_COLORS.length];

function generateStrongPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#";
  const buf = new Uint32Array(12);
  crypto.getRandomValues(buf);
  let out = "";
  for (let i = 0; i < 12; i++) out += chars[buf[i] % chars.length];
  return out;
}

function authCreationErrorMessage(err: unknown): string {
  const code = typeof err === "object" && err !== null && "code" in err
    ? String((err as { code?: unknown }).code ?? "")
    : "";
  if (code === "auth/email-already-in-use") return "An account with this email already exists in Authentication.";
  if (code === "auth/invalid-email") return "Please enter a valid email address.";
  if (code === "auth/weak-password") return "Password must be at least 6 characters.";
  return err instanceof Error ? err.message : "Could not create login credentials.";
}

/* ── Shared UI ── */
function Badge({ active, label }: { active: boolean; label?: string }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 8px", borderRadius: 12, fontSize: 13, fontWeight: 700, background: active ? "var(--gp)" : "var(--g100)", color: active ? "var(--green)" : "var(--g400)" }}>
      <span style={{ width: 5, height: 5, borderRadius: "50%", background: "currentColor" }} />
      {label ?? (active ? "Active" : "Inactive")}
    </span>
  );
}

function Modal({ open, onClose, title, subtitle, children, footer }: { open: boolean; onClose: () => void; title: string; subtitle?: string; children: React.ReactNode; footer?: React.ReactNode }) {
  if (!open) return null;
  return (
    <div onClick={onClose} className="app-modal-backdrop">
      <div onClick={e => e.stopPropagation()} className="app-modal-panel">
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", padding: "20px 22px 0" }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 700, color: "var(--navy)" }}>{title}</div>
            {subtitle && <div style={{ fontSize: 14, color: "var(--g400)", marginTop: 2 }}>{subtitle}</div>}
          </div>
          <button onClick={onClose} style={{ width: 26, height: 26, border: "1.5px solid var(--g200)", borderRadius: 5, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "var(--g400)", background: "transparent" }}>
            <i className="ti ti-x" style={{ fontSize: 13 }} />
          </button>
        </div>
        <div style={{ padding: "18px 22px" }}>{children}</div>
        {footer && <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "14px 22px", borderTop: "1px solid var(--g100)" }}>{footer}</div>}
      </div>
    </div>
  );
}

function FG({ label, children }: { label: string; children: React.ReactNode }) {
  return <div style={{ marginBottom: 14 }}><label style={{ display: "block", fontSize: 14, fontWeight: 700, color: "var(--g700)", marginBottom: 5, letterSpacing: .2 }}>{label}</label>{children}</div>;
}

const inputStyle: React.CSSProperties = { width: "100%", padding: "8px 12px", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", fontFamily: "'DM Sans',sans-serif", fontSize: 16, color: "var(--g900)", background: "var(--w)", outline: "none" };
const btnP: React.CSSProperties = { display: "inline-flex", alignItems: "center", gap: 5, padding: "7px 14px", borderRadius: "var(--rs)", fontFamily: "'DM Sans',sans-serif", fontSize: 14, fontWeight: 600, cursor: "pointer", border: "none", background: "var(--navy)", color: "#fff" };
const btnO: React.CSSProperties = { ...btnP, background: "transparent", color: "var(--g500)", border: "1px solid var(--g200)" };
const btnSm: React.CSSProperties = { padding: "5px 10px", fontSize: 13, borderRadius: 5 };

function Btn({ onClick, style, children }: { onClick?: () => void; style?: React.CSSProperties; children: React.ReactNode }) {
  return <button onClick={onClick} style={{ ...btnP, ...style }}>{children}</button>;
}
function BtnO({ onClick, style, children }: { onClick?: () => void; style?: React.CSSProperties; children: React.ReactNode }) {
  return <button onClick={onClick} style={{ ...btnO, ...style }}>{children}</button>;
}

function Toast({ msg, visible }: { msg: string; visible: boolean }) {
  return (
    <div style={{ position: "fixed", bottom: 20, right: 20, background: "var(--navy)", color: "#fff", padding: "10px 18px", borderRadius: 7, fontSize: 15, fontWeight: 500, display: "flex", alignItems: "center", gap: 7, boxShadow: "var(--sh3)", transform: visible ? "none" : "translateY(70px)", opacity: visible ? 1 : 0, transition: "all .22s", zIndex: 2000, pointerEvents: "none" }}>
      <i className="ti ti-circle-check" style={{ color: "var(--gold)", fontSize: 15 }} />
      {msg}
    </div>
  );
}

/* ── Page ── */
function AdminDashboard() {
  const today = useToday();
  const searchParams = useSearchParams();
  const rawTab = searchParams.get("tab");
  const tab: "ov" | "men" | "lea" | "crs" | "ass" | "vlt" =
    rawTab === "men" || rawTab === "lea" || rawTab === "crs" || rawTab === "ass" || rawTab === "vlt" ? rawTab : "ov";
  const [toast, setToast] = useState({ msg: "", visible: false });
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  function showToast(msg: string) {
    clearTimeout(toastTimer.current);
    setToast({ msg, visible: true });
    toastTimer.current = setTimeout(() => setToast(t => ({ ...t, visible: false })), 2800);
  }

  const tabTitles = { ov: "Dashboard", men: "Mentors", lea: "Learners", crs: "Courses", ass: "Assessments", vlt: "Content Vault" };
  const tabSubs = { ov: "MentorPath Admin Portal", men: "Manage mentor accounts", lea: "Manage learner accounts", crs: "Add & manage learning tracks shown to new learners", ass: "Build & manage assessment questions", vlt: "Manage all learning resources" };

  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: "100dvh" }}>
      {/* Topbar */}
      <header className="page-topbar" style={{ padding: "8px 24px" }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 18, fontWeight: 700, color: "var(--g900)" }}>{tabTitles[tab]}</div>
          <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>{tabSubs[tab]}</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span className="date-pill" style={{ background: "var(--g100)", border: "1px solid var(--g200)", borderRadius: 20, padding: "4px 11px", fontSize: 13, fontWeight: 500, color: "var(--g500)", display: "flex", alignItems: "center", gap: 4, minWidth: 142, minHeight: 26 }}>
            <i className="ti ti-calendar" style={{ fontSize: 12 }} />
            {today}
          </span>
          <span style={{ background: "var(--gold-p)", border: "1px solid #f0c060", borderRadius: 20, padding: "4px 11px", fontSize: 13, fontWeight: 500, color: "#b45309", display: "flex", alignItems: "center", gap: 4 }}>
            <i className="ti ti-shield-check" style={{ fontSize: 12, color: "var(--gold)" }} /> Admin
          </span>
        </div>
      </header>

      {/* Tab bar (inline tabs) */}
      <div className="admin-tabs">
        {(["ov","men","lea","crs","ass","vlt"] as const).map(t => (
          <button key={t} onClick={() => window.history.pushState(null, "", t === "ov" ? "/admin/dashboard/" : `/admin/dashboard/?tab=${t}`)} style={{ padding: "7px 14px", borderRadius: "6px 6px 0 0", border: "1px solid transparent", borderBottom: "none", background: tab === t ? "var(--w)" : "transparent", color: tab === t ? "var(--navy)" : "var(--g500)", fontWeight: tab === t ? 700 : 500, fontFamily: "'DM Sans',sans-serif", fontSize: 15, cursor: "pointer", display: "flex", alignItems: "center", gap: 5 }}>
            <i className={`ti ${["ti-layout-dashboard","ti-users","ti-school","ti-books","ti-clipboard-list","ti-database"][["ov","men","lea","crs","ass","vlt"].indexOf(t)]}`} style={{ fontSize: 14 }} />
            {tabTitles[t]}
          </button>
        ))}
      </div>

      {/* Content */}
      <main style={{ flex: 1, padding: 22, overflowY: "auto" }}>
        {tab === "ov" && <OverviewTab />}
        {tab === "men" && <MentorsTab showToast={showToast} />}
        {tab === "lea" && <LearnersTab showToast={showToast} />}
        {tab === "crs" && <CoursesTab showToast={showToast} />}
        {tab === "ass" && <AssessmentsTab showToast={showToast} onGoCourses={() => window.history.pushState(null, "", "/admin/dashboard/?tab=crs")} />}
        {tab === "vlt" && <VaultTab showToast={showToast} />}
      </main>

      <Toast msg={toast.msg} visible={toast.visible} />
    </div>
  );
}

/* ══════════════════════════════════════════
   OVERVIEW TAB
══════════════════════════════════════════ */
function OverviewTab() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        const [sSnap, pSnap, aSnap] = await Promise.all([
          getDoc(doc(db, "config", "dashboardStats")),
          getDocs(query(collection(db, "pairs"), orderBy("order"))),
          getDocs(query(collection(db, "activityLog"), orderBy("order"))),
        ]);
        if (sSnap.exists()) setStats(sSnap.data() as Stats);
        setPairs(pSnap.docs.map(d => ({ id: d.id, ...d.data() } as Pair)));
        setActivity(aSnap.docs.map(d => ({ id: d.id, ...d.data() } as ActivityItem)));
      } catch (e) { console.error(e); }
      finally { setLoading(false); }
    }
    load();
  }, []);

  const statCards = [
    { label: "Total Mentors", val: stats?.totalMentors ?? 0, delta: stats?.mentorsDelta, icon: "ti-users" },
    { label: "Total Learners", val: stats?.totalLearners ?? 0, delta: stats?.learnersDelta, icon: "ti-school" },
    { label: "Active Pairs", val: stats?.activePairs ?? 0, delta: stats?.activePairsNote, icon: "ti-link" },
    { label: "Pending Review", val: stats?.pendingReview ?? 0, delta: stats?.pendingNote, icon: "ti-file-check" },
  ];

  return (
    <>
      {/* Stat cards */}
      <div className="stat-grid-4">
        {statCards.map(({ label, val, delta, icon }) => (
          <div key={label} style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", padding: 18, position: "relative", overflow: "hidden", boxShadow: "var(--sh1)" }}>
            <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 3, background: "var(--gold)" }} />
            <div style={{ width: 36, height: 36, background: "var(--gold-p)", borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 12 }}>
              <i className={`ti ${icon}`} style={{ fontSize: 18, color: "var(--gold)" }} />
            </div>
            {loading ? <div style={{ height: 32, width: 48, background: "var(--g100)", borderRadius: 4, marginBottom: 3 }} /> : <div style={{ fontSize: 26, fontWeight: 700, color: "var(--navy)", lineHeight: 1, marginBottom: 3 }}>{val}</div>}
            <div style={{ fontSize: 14, color: "var(--g400)" }}>{label}</div>
            {!loading && delta && <div style={{ fontSize: 13, fontWeight: 600, color: "var(--green)", marginTop: 5 }}>↑ {delta}</div>}
          </div>
        ))}
      </div>

      {/* Lower grid */}
      <div className="split-grid-2">
        {/* Learner Progress table */}
        <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden", minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", borderBottom: "1px solid var(--g100)" }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700, color: "var(--g900)" }}>Learner Progress</div>
              <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>Active roadmaps</div>
            </div>
          </div>
          <div className="table-wrap">
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 15 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid var(--g200)" }}>
                  {["Learner","Goal","Mentor","Progress","Status"].map(h => (
                    <th key={h} style={{ textAlign: "left", fontSize: 12, fontWeight: 700, letterSpacing: .7, textTransform: "uppercase", padding: "10px 18px", color: "var(--g400)", background: "var(--g50)" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading ? Array.from({length:4}).map((_,i) => (
                  <tr key={i} style={{ borderBottom: "1px solid var(--g100)" }}>
                    {Array.from({length:5}).map((__,j) => <td key={j} style={{ padding: "12px 18px" }}><div style={{ height: 14, background: "var(--g100)", borderRadius: 4 }} /></td>)}
                  </tr>
                )) : pairs.map(p => (
                  <tr key={p.id} style={{ borderBottom: "1px solid var(--g100)" }}>
                    <td style={{ padding: "12px 18px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                        <div style={{ width: 30, height: 30, borderRadius: "50%", background: p.avatarColor, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, color: "#fff", flexShrink: 0 }}>{p.initials}</div>
                        <span style={{ fontWeight: 600, color: "var(--g900)", fontSize: 15 }}>{p.learnerName}</span>
                      </div>
                    </td>
                    <td style={{ padding: "12px 18px", fontSize: 14, color: "var(--g500)" }}>{p.goal}</td>
                    <td style={{ padding: "12px 18px", fontSize: 14, color: p.mentorName === "Unassigned" ? "var(--g400)" : "var(--g700)" }}>{p.mentorName}</td>
                    <td style={{ padding: "12px 18px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <div style={{ flex: 1, height: 5, background: "var(--g200)", borderRadius: 3, overflow: "hidden" }}>
                          <div style={{ height: "100%", background: "var(--gold)", borderRadius: 3, width: `${p.progress}%` }} />
                        </div>
                        <span style={{ fontSize: 13, fontWeight: 700, color: "var(--g400)", minWidth: 26 }}>{p.progress}%</span>
                      </div>
                    </td>
                    <td style={{ padding: "12px 18px" }}>
                      <Badge active={p.status === "Active"} label={p.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Recent Activity */}
        <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
          <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--g100)" }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: "var(--g900)" }}>Recent Activity</div>
            <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>Last 7 days</div>
          </div>
          <div style={{ padding: "4px 18px 8px" }}>
            {loading ? Array.from({length:5}).map((_,i) => (
              <div key={i} style={{ display: "flex", gap: 10, padding: "10px 0", borderBottom: "1px solid var(--g100)" }}>
                <div style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--g200)", flexShrink: 0, marginTop: 5 }} />
                <div style={{ flex: 1 }}><div style={{ height: 12, background: "var(--g100)", borderRadius: 3, marginBottom: 5 }} /><div style={{ height: 10, width: 60, background: "var(--g100)", borderRadius: 3 }} /></div>
              </div>
            )) : activity.map(a => (
              <div key={a.id} style={{ display: "flex", gap: 10, padding: "10px 0", borderBottom: "1px solid var(--g100)" }}>
                <span style={{ width: 7, height: 7, borderRadius: "50%", background: a.dotColor, flexShrink: 0, marginTop: 5 }} />
                <div>
                  <div style={{ fontSize: 14, color: "var(--g700)", lineHeight: 1.5 }}>{a.text}</div>
                  <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>{a.timeAgo}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

/* ══════════════════════════════════════════
   MENTORS TAB
══════════════════════════════════════════ */
function MentorsTab({ showToast }: { showToast: (m: string) => void }) {
  const [mentors, setMentors] = useState<Mentor[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [showReset, setShowReset] = useState<{ name: string } | null>(null);
  const [showDac, setShowDac] = useState<{ id: string; name: string; active: boolean } | null>(null);
  const [showDel, setShowDel] = useState<{ id: string; name: string } | null>(null);
  const [newPass, setNewPass] = useState("");
  const [form, setForm] = useState({ firstName: "", lastName: "", email: "", username: "", password: "", expertise: "", bio: "" });
  const [showPw, setShowPw] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState("");

  const load = useCallback(async () => {
    try {
      const snap = await getDocs(collection(db, "mentors"));
      setMentors(snap.docs.map(d => {
        const x = d.data();
        const name = x.name ?? `${x.firstName ?? ""} ${x.lastName ?? ""}`.trim();
        return { id: d.id, ...x, name } as Mentor;
      }).sort((a, b) => a.name.localeCompare(b.name)));
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function saveMentor() {
    setCreateErr("");
    if (!form.firstName.trim() || !form.lastName.trim() || !form.email.trim() || !form.expertise) {
      setCreateErr("Please fill all required fields.");
      showToast("Please fill all required fields");
      return;
    }
    const rawPw = form.password.trim();
    if (rawPw && rawPw.length < 6) {
      setCreateErr("Password must be at least 6 characters.");
      return;
    }
    const password = rawPw || generateStrongPassword();
    const un = (form.username.trim() || (form.firstName.trim()[0] + form.lastName.trim())).toLowerCase().replace(/[^a-z0-9._-]/g, "");
    const email = form.email.trim();
    const fullName = `${form.firstName.trim()} ${form.lastName.trim()}`;

    setCreating(true);
    try {
      const uid = await createAuthUserAsAdmin(email, password, fullName);
      await Promise.all([
        setDoc(doc(db, "users", uid), {
          email,
          displayName: fullName,
          role: "mentor",
        }),
        setDoc(doc(db, "usernames", un), { email }),
        setDoc(doc(db, "mentors", uid), {
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          name: fullName,
          username: un,
          email,
          expertise: form.expertise,
          bio: form.bio.trim(),
          learnerCount: 0,
          status: "active",
          createdAt: serverTimestamp(),
        }),
      ]);
      setShowCreate(false);
      setForm({ firstName: "", lastName: "", email: "", username: "", password: "", expertise: "", bio: "" });
      setShowPw(false);
      load();
      showToast(`Mentor created — @${un}`);
    } catch (e) {
      console.error(e);
      setCreateErr(authCreationErrorMessage(e));
    } finally {
      setCreating(false);
    }
  }

  async function toggleStatus(id: string, current: string) {
    const next = current === "active" ? "inactive" : "active";
    await updateDoc(doc(db, "mentors", id), { status: next });
    load();
    showToast(`Account ${next === "active" ? "reactivated" : "deactivated"}`);
    setShowDac(null);
  }

  async function deleteMentorAccount(id: string) {
    const target = mentors.find(m => m.id === id);
    try {
      const tasks: Promise<unknown>[] = [
        deleteDoc(doc(db, "mentors", id)),
        deleteDoc(doc(db, "users", id)),
      ];
      if (target?.username) {
        tasks.push(deleteDoc(doc(db, "usernames", target.username.toLowerCase())));
      }
      await Promise.all(tasks);
      setShowDel(null);
      load();
      showToast("Mentor deleted from Cloud Firestore");
    } catch (e) {
      console.error(e);
      showToast("Could not delete mentor");
    }
  }

  function genPass() {
    const c = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#";
    let p = "";
    const buf = new Uint32Array(12);
    crypto.getRandomValues(buf);
    for (let i = 0; i < 12; i++) p += c[buf[i] % c.length];
    setNewPass(p);
  }

  const expertiseOptions = ["Product Management","Data Science","UX Design","Business Analysis","Software Engineering","Marketing"];

  return (
    <>
      <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", borderBottom: "1px solid var(--g100)", flexWrap: "wrap", gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: "var(--g900)" }}>Mentor Accounts</div>
            <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>Manage mentor accounts — deactivate or permanently delete</div>
          </div>
          <Btn onClick={() => setShowCreate(true)}><i className="ti ti-plus" />Add Mentor</Btn>
        </div>
        <div className="table-wrap">
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 15 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid var(--g200)" }}>
                {["Mentor","Username","Expertise","Learners","Status","Actions"].map(h => (
                  <th key={h} style={{ textAlign: "left", fontSize: 12, fontWeight: 700, letterSpacing: .7, textTransform: "uppercase", padding: "10px 18px", color: "var(--g400)", background: "var(--g50)" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} style={{ padding: "24px", textAlign: "center", color: "var(--g400)", fontSize: 15 }}>Loading…</td></tr>
              ) : mentors.length === 0 ? (
                <tr><td colSpan={6} style={{ padding: "40px", textAlign: "center", color: "var(--g400)", fontSize: 13 }}><i className="ti ti-users" style={{ fontSize: 28, display: "block", marginBottom: 8, color: "var(--g300)" }} />No mentors yet. Add one above.</td></tr>
              ) : mentors.map((m, i) => (
                <tr key={m.id} style={{ borderBottom: "1px solid var(--g100)", opacity: m.status === "inactive" ? 0.55 : 1 }}>
                  <td style={{ padding: "12px 18px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                      <div style={{ width: 30, height: 30, borderRadius: "50%", background: avColor(i), display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, color: "#fff", flexShrink: 0 }}>{ini(m.name)}</div>
                      <div><div style={{ fontWeight: 600, color: "var(--g900)" }}>{m.name}</div><div style={{ fontSize: 13, color: "var(--g400)" }}>{m.email}</div></div>
                    </div>
                  </td>
                  <td style={{ padding: "12px 18px" }}><code style={{ background: "var(--g100)", padding: "2px 7px", borderRadius: 4, fontSize: 13, color: "var(--navy)" }}>@{m.username}</code></td>
                  <td style={{ padding: "12px 18px", fontSize: 14, color: "var(--g500)" }}>{m.expertise}</td>
                  <td style={{ padding: "12px 18px", fontSize: 15, fontWeight: 700, color: "var(--navy)" }}>{m.learnerCount ?? 0}<span style={{ fontSize: 13, color: "var(--g400)", fontWeight: 400 }}> active</span></td>
                  <td style={{ padding: "12px 18px" }}><Badge active={m.status !== "inactive"} /></td>
                  <td style={{ padding: "12px 18px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                      <button onClick={() => { setNewPass(""); setShowReset({ name: m.name }); }} style={{ ...btnO, ...btnSm }}><i className="ti ti-key" />Reset</button>
                      <button onClick={() => setShowDac({ id: m.id, name: m.name, active: m.status !== "inactive" })} style={{ ...btnSm, display: "inline-flex", alignItems: "center", gap: 5, padding: "5px 10px", borderRadius: 5, fontFamily: "'DM Sans',sans-serif", fontSize: 13, fontWeight: 600, cursor: "pointer", border: m.status !== "inactive" ? "1px solid #fecaca" : "1px solid #bbf7d0", background: m.status !== "inactive" ? "transparent" : "var(--gp)", color: m.status !== "inactive" ? "var(--red)" : "var(--green)" }}>
                        <i className={`ti ${m.status !== "inactive" ? "ti-user-off" : "ti-user-check"}`} />
                        {m.status !== "inactive" ? "Deactivate" : "Reactivate"}
                      </button>
                      <button type="button" onClick={() => setShowDel({ id: m.id, name: m.name })} title="Delete mentor" aria-label={`Delete ${m.name}`} style={{ background: "transparent", border: "1px solid #fecaca", borderRadius: 5, color: "var(--red)", cursor: "pointer", padding: "5px 8px", fontSize: 13, display: "inline-flex", alignItems: "center", gap: 4 }}>
                        <i className="ti ti-trash" style={{ fontSize: 13 }} />Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Mentor Modal */}
      <Modal open={showCreate} onClose={() => { setShowCreate(false); setCreateErr(""); }} title="Add New Mentor" subtitle="Create login credentials"
        footer={<><BtnO onClick={() => { setShowCreate(false); setCreateErr(""); }}>Cancel</BtnO><Btn onClick={creating ? undefined : saveMentor} style={{ opacity: creating ? 0.65 : 1 }}><i className="ti ti-check" />{creating ? "Creating…" : "Create Mentor"}</Btn></>}>
        <div className="two-col-grid">
          <FG label="First Name *"><input style={inputStyle} value={form.firstName} onChange={e => setForm(f => ({...f, firstName: e.target.value}))} placeholder="First name" /></FG>
          <FG label="Last Name *"><input style={inputStyle} value={form.lastName} onChange={e => setForm(f => ({...f, lastName: e.target.value}))} placeholder="Last name" /></FG>
        </div>
        <FG label="Email *"><input style={inputStyle} type="email" value={form.email} onChange={e => setForm(f => ({...f, email: e.target.value}))} placeholder="mentor@email.com" /></FG>
        <div className="two-col-grid">
          <FG label="Username"><input style={inputStyle} value={form.username} onChange={e => setForm(f => ({...f, username: e.target.value}))} placeholder="Auto-generated" /><div style={{ fontSize: 13, color: "var(--g400)", marginTop: 4 }}>Leave blank to auto-generate</div></FG>
          <FG label="Expertise *">
            <select style={{ ...inputStyle, cursor: "pointer" }} value={form.expertise} onChange={e => setForm(f => ({...f, expertise: e.target.value}))}>
              <option value="">Select…</option>
              {expertiseOptions.map(o => <option key={o}>{o}</option>)}
            </select>
          </FG>
        </div>
        <FG label="Password">
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <div style={{ position: "relative", flex: 1 }}>
              <input
                style={{ ...inputStyle, paddingRight: 36 }}
                type={showPw ? "text" : "password"}
                value={form.password}
                onChange={e => { setForm(f => ({ ...f, password: e.target.value })); setCreateErr(""); }}
                placeholder="Min 6 chars (blank = auto)"
              />
              <button type="button" onClick={() => setShowPw(p => !p)} aria-label={showPw ? "Hide password" : "Show password"} style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: "var(--g400)", cursor: "pointer", padding: 4 }}>
                <i className={`ti ${showPw ? "ti-eye-off" : "ti-eye"}`} style={{ fontSize: 16 }} />
              </button>
            </div>
            <button type="button" onClick={() => { setForm(f => ({ ...f, password: generateStrongPassword() })); setShowPw(true); setCreateErr(""); }} style={{ ...btnO, ...btnSm, flexShrink: 0 }}>
              <i className="ti ti-refresh" />Generate
            </button>
          </div>
          <div style={{ fontSize: 12, color: "var(--g400)", marginTop: 4 }}>Used for first sign-in (leave blank to auto-generate)</div>
        </FG>
        <FG label="Bio (optional)"><textarea style={{ ...inputStyle, resize: "vertical", minHeight: 72 }} value={form.bio} onChange={e => setForm(f => ({...f, bio: e.target.value}))} placeholder="Brief professional background…" /></FG>
        {createErr && (
          <div role="alert" style={{ padding: "8px 11px", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: "var(--rs)", color: "var(--red)", fontSize: 13, fontWeight: 600 }}>
            {createErr}
          </div>
        )}
      </Modal>

      {/* Reset Password Modal */}
      <Modal open={!!showReset} onClose={() => setShowReset(null)} title="Reset Password" subtitle={`Generate new credentials for ${showReset?.name}`}
        footer={<><BtnO onClick={() => setShowReset(null)}>Close</BtnO>{!newPass && <Btn onClick={genPass}><i className="ti ti-refresh" />Generate Password</Btn>}</>}>
        <p style={{ fontSize: 15, color: "var(--g500)", marginBottom: 14, lineHeight: 1.6 }}>A new temporary password will be generated. Share this securely.</p>
        {newPass && (
          <div style={{ background: "var(--navy)", borderRadius: "var(--rs)", padding: "12px 14px" }}>
            <div style={{ fontSize: 12, color: "var(--gold)", fontWeight: 700, letterSpacing: 1, textTransform: "uppercase", marginBottom: 5 }}>New Temporary Password</div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontFamily: "monospace", fontSize: 19, fontWeight: 700, color: "#fff", letterSpacing: 2 }}>{newPass}</span>
              <button onClick={() => { navigator.clipboard.writeText(newPass); showToast("Password copied"); }} style={{ background: "rgba(255,255,255,.12)", border: "none", padding: "4px 10px", borderRadius: 4, color: "#fff", cursor: "pointer", fontSize: 13 }}>Copy</button>
            </div>
          </div>
        )}
      </Modal>

      {/* Deactivate Confirm Modal */}
      {showDac && (
        <Modal open={true} onClose={() => setShowDac(null)} title={showDac.active ? "Deactivate Account" : "Reactivate Account"}
          footer={<><BtnO onClick={() => setShowDac(null)}>Cancel</BtnO><Btn onClick={() => toggleStatus(showDac.id, showDac.active ? "active" : "inactive")} style={{ background: showDac.active ? "var(--am)" : "var(--green)" }}><i className={`ti ${showDac.active ? "ti-user-off" : "ti-user-check"}`} />{showDac.active ? "Deactivate" : "Reactivate"}</Btn></>}>
          <p style={{ fontSize: 15, color: "var(--g500)", lineHeight: 1.65 }}>
            {showDac.active ? `${showDac.name} will immediately lose access. All data is preserved. You can reactivate anytime.` : `${showDac.name} will regain full access to MentorPath.`}
          </p>
        </Modal>
      )}

      {/* Delete Mentor Confirm Modal */}
      {showDel && (
        <Modal open={true} onClose={() => setShowDel(null)} title="Delete Mentor"
          footer={<><BtnO onClick={() => setShowDel(null)}>Cancel</BtnO><Btn onClick={() => deleteMentorAccount(showDel.id)} style={{ background: "var(--red)" }}><i className="ti ti-trash" />Delete Permanently</Btn></>}>
          <p style={{ fontSize: 15, color: "var(--g500)", lineHeight: 1.65 }}>
            Delete <b>{showDel.name}</b> from Cloud Firestore? This removes their mentor profile and access role permanently.
          </p>
        </Modal>
      )}
    </>
  );
}

/* ══════════════════════════════════════════
   LEARNERS TAB
══════════════════════════════════════════ */
interface CsvRow { firstName: string; lastName: string; email: string; goal: string; valid: boolean; error: string; }

function LearnersTab({ showToast }: { showToast: (m: string) => void }) {
  const [learners, setLearners] = useState<Learner[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [showReset, setShowReset] = useState<{ name: string } | null>(null);
  const [showDac, setShowDac] = useState<{ id: string; name: string; active: boolean } | null>(null);
  const [showDel, setShowDel] = useState<{ id: string; name: string } | null>(null);
  const [newPass, setNewPass] = useState("");
  const [form, setForm] = useState({ firstName: "", lastName: "", email: "", username: "", password: "" });
  const [showPw, setShowPw] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState("");
  const [showCsv, setShowCsv] = useState(false);
  const [csvRows, setCsvRows] = useState<CsvRow[]>([]);
  const [csvImporting, setCsvImporting] = useState(false);
  const csvFileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const snap = await getDocs(collection(db, "learners"));
      setLearners(snap.docs.map(d => {
        const x = d.data();
        const name = x.name ?? `${x.firstName ?? ""} ${x.lastName ?? ""}`.trim();
        return { id: d.id, ...x, name } as Learner;
      }).sort((a, b) => a.name.localeCompare(b.name)));
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function saveLearner() {
    setCreateErr("");
    if (!form.firstName.trim() || !form.lastName.trim() || !form.email.trim()) {
      setCreateErr("Please fill all required fields.");
      showToast("Please fill all required fields");
      return;
    }
    const rawPw = form.password.trim();
    if (rawPw && rawPw.length < 6) {
      setCreateErr("Password must be at least 6 characters.");
      return;
    }
    const password = rawPw || generateStrongPassword();
    const un = (form.username.trim() || (form.firstName.trim()[0] + form.lastName.trim())).toLowerCase().replace(/[^a-z0-9._-]/g, "");
    const email = form.email.trim();
    const fullName = `${form.firstName.trim()} ${form.lastName.trim()}`;

    setCreating(true);
    try {
      const uid = await createAuthUserAsAdmin(email, password, fullName);
      await Promise.all([
        setDoc(doc(db, "users", uid), {
          email,
          displayName: fullName,
          role: "learner",
        }),
        setDoc(doc(db, "usernames", un), { email }),
        setDoc(doc(db, "learners", uid), {
          name: fullName,
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          username: un,
          email,
          goal: "",
          skills: [],
          mentorName: null,
          status: "awaiting-mentor",
          progress: 0,
          onboardingComplete: false,
          assessmentSubmitted: false,
          createdAt: serverTimestamp(),
        }),
      ]);
      setShowCreate(false);
      setForm({ firstName: "", lastName: "", email: "", username: "", password: "" });
      setShowPw(false);
      load();
      showToast(`Learner created — @${un}`);
    } catch (e) {
      console.error(e);
      setCreateErr(authCreationErrorMessage(e));
    } finally {
      setCreating(false);
    }
  }

  async function toggleStatus(id: string, current: boolean) {
    const learner = learners.find(x => x.id === id) as (Learner & { prevStatus?: string }) | undefined;
    const next = current ? "inactive" : (learner?.prevStatus ?? "active");
    await updateDoc(doc(db, "learners", id), current ? { status: "inactive", prevStatus: learner?.status ?? "active" } : { status: next });
    load();
    showToast(`Account ${!current ? "reactivated" : "deactivated"}`);
    setShowDac(null);
  }

  async function deleteLearnerAccount(id: string) {
    const target = learners.find(l => l.id === id);
    try {
      const tasks: Promise<unknown>[] = [
        deleteDoc(doc(db, "learners", id)),
        deleteDoc(doc(db, "roadmaps", id)),
        deleteDoc(doc(db, "users", id)),
      ];
      if (target?.username) {
        tasks.push(deleteDoc(doc(db, "usernames", target.username.toLowerCase())));
      }
      await Promise.all(tasks);
      setShowDel(null);
      load();
      showToast("Learner deleted from Cloud Firestore");
    } catch (e) {
      console.error(e);
      showToast("Could not delete learner");
    }
  }

  function genPass() {
    const c = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#";
    let p = "";
    const buf = new Uint32Array(12);
    crypto.getRandomValues(buf);
    for (let i = 0; i < 12; i++) p += c[buf[i] % c.length];
    setNewPass(p);
  }

  function downloadTemplate() {
    const csv = "first_name,last_name,email,goal\nJane,Doe,jane@example.com,Transition to Product Management\nJohn,Smith,john@example.com,Become a Data Scientist";
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = "learners-template.csv"; a.click();
    URL.revokeObjectURL(url);
  }

  function parseCsv(text: string) {
    const lines = text.trim().split(/\r?\n/);
    if (lines.length < 2) { setCsvRows([]); return; }
    const rows: CsvRow[] = lines.slice(1).map(line => {
      const parts = (line.match(/("([^"]|"")*"|[^,]*)(,|$)/g) ?? []).map(p => p.replace(/,$/, "").trim().replace(/^"|"$/g, "").replace(/""/g, '"'));
      const [firstName = "", lastName = "", email = "", goal = ""] = parts;
      let error = "";
      if (!firstName) error = "Missing first name";
      else if (!lastName) error = "Missing last name";
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) error = "Invalid email";
      return { firstName, lastName, email, goal: goal || "—", valid: !error, error };
    });
    setCsvRows(rows);
  }

  async function importCsv() {
    const valid = csvRows.filter(r => r.valid);
    if (!valid.length) return;
    setCsvImporting(true);
    try {
      for (const row of valid) {
        const un = (row.firstName[0] + row.lastName).toLowerCase().replace(/[^a-z0-9]/g, "");
        const id = `learner_csv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await setDoc(doc(db, "learners", id), { name: `${row.firstName} ${row.lastName}`, firstName: row.firstName, lastName: row.lastName, username: un, email: row.email, goal: row.goal, mentorName: null, status: "active", progress: 0, createdAt: serverTimestamp() });
      }
      showToast(`Imported ${valid.length} learner${valid.length !== 1 ? "s" : ""}`);
      setShowCsv(false); setCsvRows([]); load();
    } finally { setCsvImporting(false); }
  }

  return (
    <>
      <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", borderBottom: "1px solid var(--g100)", flexWrap: "wrap", gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: "var(--g900)" }}>Learner Accounts</div>
            <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>Manage learner accounts — deactivate or permanently delete</div>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <BtnO onClick={() => { setCsvRows([]); setShowCsv(true); }}><i className="ti ti-upload" />CSV Import</BtnO>
            <Btn onClick={() => setShowCreate(true)}><i className="ti ti-plus" />Add Learner</Btn>
          </div>
        </div>
        <div className="table-wrap">
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 15 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid var(--g200)" }}>
                {["Learner","Username","Goal","Mentor","Status","Actions"].map(h => (
                  <th key={h} style={{ textAlign: "left", fontSize: 12, fontWeight: 700, letterSpacing: .7, textTransform: "uppercase", padding: "10px 18px", color: "var(--g400)", background: "var(--g50)" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} style={{ padding: "24px", textAlign: "center", color: "var(--g400)", fontSize: 15 }}>Loading…</td></tr>
              ) : learners.length === 0 ? (
                <tr><td colSpan={6} style={{ padding: "40px", textAlign: "center", color: "var(--g400)", fontSize: 13 }}><i className="ti ti-school" style={{ fontSize: 28, display: "block", marginBottom: 8, color: "var(--g300)" }} />No learners yet.</td></tr>
              ) : learners.map((l, i) => (
                <tr key={l.id} style={{ borderBottom: "1px solid var(--g100)", opacity: l.status === "inactive" ? 0.55 : 1 }}>
                  <td style={{ padding: "12px 18px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                      <div style={{ width: 30, height: 30, borderRadius: "50%", background: avColor(i), display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, color: "#fff", flexShrink: 0 }}>{ini(l.name)}</div>
                      <span style={{ fontWeight: 600, color: "var(--g900)" }}>{l.name}</span>
                    </div>
                  </td>
                  <td style={{ padding: "12px 18px" }}><code style={{ background: "var(--g100)", padding: "2px 7px", borderRadius: 4, fontSize: 13, color: "var(--navy)" }}>@{l.username}</code></td>
                  <td style={{ padding: "12px 18px", fontSize: 14, color: "var(--g500)" }}>{l.goal}</td>
                  <td style={{ padding: "12px 18px", fontSize: 14, color: l.mentorName ? "var(--g700)" : "var(--g400)" }}>{l.mentorName ?? "Unassigned"}</td>
                  <td style={{ padding: "12px 18px" }}><Badge active={l.status !== "inactive"} /></td>
                  <td style={{ padding: "12px 18px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                      <button onClick={() => { setNewPass(""); setShowReset({ name: l.name }); }} style={{ ...btnO, ...btnSm }}><i className="ti ti-key" />Reset</button>
                      <button onClick={() => setShowDac({ id: l.id, name: l.name, active: l.status !== "inactive" })} style={{ ...btnSm, display: "inline-flex", alignItems: "center", gap: 5, padding: "5px 10px", borderRadius: 5, fontFamily: "'DM Sans',sans-serif", fontSize: 13, fontWeight: 600, cursor: "pointer", border: l.status !== "inactive" ? "1px solid #fecaca" : "1px solid #bbf7d0", background: l.status !== "inactive" ? "transparent" : "var(--gp)", color: l.status !== "inactive" ? "var(--red)" : "var(--green)" }}>
                        <i className={`ti ${l.status !== "inactive" ? "ti-user-off" : "ti-user-check"}`} />
                        {l.status !== "inactive" ? "Deactivate" : "Reactivate"}
                      </button>
                      <button type="button" onClick={() => setShowDel({ id: l.id, name: l.name })} title="Delete learner" aria-label={`Delete ${l.name}`} style={{ background: "transparent", border: "1px solid #fecaca", borderRadius: 5, color: "var(--red)", cursor: "pointer", padding: "5px 8px", fontSize: 13, display: "inline-flex", alignItems: "center", gap: 4 }}>
                        <i className="ti ti-trash" style={{ fontSize: 13 }} />Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={showCreate} onClose={() => { setShowCreate(false); setCreateErr(""); }} title="Add New Learner" subtitle="Create login credentials"
        footer={<><BtnO onClick={() => { setShowCreate(false); setCreateErr(""); }}>Cancel</BtnO><Btn onClick={creating ? undefined : saveLearner} style={{ opacity: creating ? 0.65 : 1 }}><i className="ti ti-check" />{creating ? "Creating…" : "Create Learner"}</Btn></>}>
        <div className="two-col-grid">
          <FG label="First Name *"><input style={inputStyle} value={form.firstName} onChange={e => setForm(f => ({...f, firstName: e.target.value}))} placeholder="First name" /></FG>
          <FG label="Last Name *"><input style={inputStyle} value={form.lastName} onChange={e => setForm(f => ({...f, lastName: e.target.value}))} placeholder="Last name" /></FG>
        </div>
        <FG label="Email *"><input style={inputStyle} type="email" value={form.email} onChange={e => setForm(f => ({...f, email: e.target.value}))} placeholder="learner@email.com" /></FG>
        <FG label="Username"><input style={inputStyle} value={form.username} onChange={e => setForm(f => ({...f, username: e.target.value}))} placeholder="Auto-generated from name" /><div style={{ fontSize: 13, color: "var(--g400)", marginTop: 4 }}>Leave blank to auto-generate</div></FG>
        <FG label="Password">
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <div style={{ position: "relative", flex: 1 }}>
              <input
                style={{ ...inputStyle, paddingRight: 36 }}
                type={showPw ? "text" : "password"}
                value={form.password}
                onChange={e => { setForm(f => ({ ...f, password: e.target.value })); setCreateErr(""); }}
                placeholder="Min 6 chars (blank = auto)"
              />
              <button type="button" onClick={() => setShowPw(p => !p)} aria-label={showPw ? "Hide password" : "Show password"} style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: "var(--g400)", cursor: "pointer", padding: 4 }}>
                <i className={`ti ${showPw ? "ti-eye-off" : "ti-eye"}`} style={{ fontSize: 16 }} />
              </button>
            </div>
            <button type="button" onClick={() => { setForm(f => ({ ...f, password: generateStrongPassword() })); setShowPw(true); setCreateErr(""); }} style={{ ...btnO, ...btnSm, flexShrink: 0 }}>
              <i className="ti ti-refresh" />Generate
            </button>
          </div>
          <div style={{ fontSize: 12, color: "var(--g400)", marginTop: 4 }}>Used for first sign-in (leave blank to auto-generate)</div>
        </FG>
        {createErr && (
          <div role="alert" style={{ padding: "8px 11px", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: "var(--rs)", color: "var(--red)", fontSize: 13, fontWeight: 600 }}>
            {createErr}
          </div>
        )}
      </Modal>

      <Modal open={!!showReset} onClose={() => setShowReset(null)} title="Reset Password" subtitle={`Generate new credentials for ${showReset?.name}`}
        footer={<><BtnO onClick={() => setShowReset(null)}>Close</BtnO>{!newPass && <Btn onClick={genPass}><i className="ti ti-refresh" />Generate Password</Btn>}</>}>
        <p style={{ fontSize: 15, color: "var(--g500)", marginBottom: 14, lineHeight: 1.6 }}>A new temporary password will be generated. Share this securely.</p>
        {newPass && (
          <div style={{ background: "var(--navy)", borderRadius: "var(--rs)", padding: "12px 14px" }}>
            <div style={{ fontSize: 12, color: "var(--gold)", fontWeight: 700, letterSpacing: 1, textTransform: "uppercase", marginBottom: 5 }}>New Temporary Password</div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontFamily: "monospace", fontSize: 19, fontWeight: 700, color: "#fff", letterSpacing: 2 }}>{newPass}</span>
              <button onClick={() => { navigator.clipboard.writeText(newPass); showToast("Password copied"); }} style={{ background: "rgba(255,255,255,.12)", border: "none", padding: "4px 10px", borderRadius: 4, color: "#fff", cursor: "pointer", fontSize: 13 }}>Copy</button>
            </div>
          </div>
        )}
      </Modal>

      {showDac && (
        <Modal open={true} onClose={() => setShowDac(null)} title={showDac.active ? "Deactivate Account" : "Reactivate Account"}
          footer={<><BtnO onClick={() => setShowDac(null)}>Cancel</BtnO><Btn onClick={() => toggleStatus(showDac.id, showDac.active)} style={{ background: showDac.active ? "var(--am)" : "var(--green)" }}><i className={`ti ${showDac.active ? "ti-user-off" : "ti-user-check"}`} />{showDac.active ? "Deactivate" : "Reactivate"}</Btn></>}>
          <p style={{ fontSize: 15, color: "var(--g500)", lineHeight: 1.65 }}>
            {showDac.active ? `${showDac.name} will immediately lose access. All data is preserved. You can reactivate anytime.` : `${showDac.name} will regain full access to MentorPath.`}
          </p>
        </Modal>
      )}

      {showDel && (
        <Modal open={true} onClose={() => setShowDel(null)} title="Delete Learner"
          footer={<><BtnO onClick={() => setShowDel(null)}>Cancel</BtnO><Btn onClick={() => deleteLearnerAccount(showDel.id)} style={{ background: "var(--red)" }}><i className="ti ti-trash" />Delete Permanently</Btn></>}>
          <p style={{ fontSize: 15, color: "var(--g500)", lineHeight: 1.65 }}>
            Delete <b>{showDel.name}</b> from Cloud Firestore? This removes their profile, roadmap, and access role permanently.
          </p>
        </Modal>
      )}

      {/* CSV Import Modal */}
      <Modal open={showCsv} onClose={() => setShowCsv(false)} title="Import Learners via CSV" subtitle="Upload a CSV file to bulk-create learner accounts"
        footer={<>
          <BtnO onClick={() => setShowCsv(false)}>Cancel</BtnO>
          {csvRows.length > 0 && <Btn onClick={csvImporting ? undefined : importCsv} style={{ opacity: csvImporting ? 0.6 : 1 }}><i className="ti ti-upload" />{csvImporting ? "Importing…" : `Import ${csvRows.filter(r => r.valid).length} Learner${csvRows.filter(r => r.valid).length !== 1 ? "s" : ""}`}</Btn>}
        </>}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14, padding: "10px 12px", background: "var(--g50)", borderRadius: "var(--rs)", border: "1px solid var(--g200)" }}>
          <div>
            <div style={{ fontSize: 14, fontWeight: 600, color: "var(--g900)" }}>CSV Template</div>
            <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>first_name, last_name, email, goal</div>
          </div>
          <button onClick={downloadTemplate} style={{ ...btnO, ...btnSm }}><i className="ti ti-download" />Download</button>
        </div>
        <div onClick={() => csvFileRef.current?.click()} style={{ border: "2px dashed var(--g200)", borderRadius: "var(--rs)", padding: "20px", textAlign: "center", cursor: "pointer", marginBottom: 12, background: "var(--g50)" }}>
          <i className="ti ti-file-upload" style={{ fontSize: 28, color: "var(--g300)", display: "block", marginBottom: 6 }} />
          <div style={{ fontSize: 15, color: "var(--g500)" }}>Click to select a CSV file</div>
          <input ref={csvFileRef} type="file" accept=".csv,text/csv" style={{ display: "none" }} onChange={e => {
            const f = e.target.files?.[0]; if (!f) return;
            const reader = new FileReader();
            reader.onload = ev => parseCsv(ev.target?.result as string);
            reader.readAsText(f);
            e.target.value = "";
          }} />
        </div>
        {csvRows.length > 0 && (
          <div style={{ maxHeight: 220, overflowY: "auto", border: "1px solid var(--g200)", borderRadius: "var(--rs)" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
              <thead>
                <tr style={{ background: "var(--g50)" }}>
                  {["Name","Email","Goal","Status"].map(h => <th key={h} style={{ textAlign: "left", padding: "7px 10px", fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: .5, color: "var(--g400)" }}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {csvRows.map((row, i) => (
                  <tr key={i} style={{ borderTop: "1px solid var(--g100)", background: row.valid ? "transparent" : "var(--rp)" }}>
                    <td style={{ padding: "6px 10px", color: "var(--g900)", fontWeight: 500 }}>{row.firstName} {row.lastName}</td>
                    <td style={{ padding: "6px 10px", color: "var(--g600)" }}>{row.email}</td>
                    <td style={{ padding: "6px 10px", color: "var(--g500)", maxWidth: 140, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.goal}</td>
                    <td style={{ padding: "6px 10px" }}>
                      {row.valid
                        ? <span style={{ color: "var(--green)", fontWeight: 700, fontSize: 13 }}>✓ OK</span>
                        : <span style={{ color: "var(--red)", fontSize: 13 }}>{row.error}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </>
  );
}

/* ══════════════════════════════════════════
   COURSES TAB
══════════════════════════════════════════ */
function CoursesTab({ showToast }: { showToast: (m: string) => void }) {
  const [courses, setCourses] = useState<CourseTrack[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editCourse, setEditCourse] = useState<CourseTrack | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CourseTrack | null>(null);
  const [saving, setSaving] = useState(false);
  const [seedingDefaults, setSeedingDefaults] = useState(false);
  const [formErr, setFormErr] = useState("");
  const [form, setForm] = useState({
    title: "",
    description: "",
    themeIdx: 0,
  });

  const load = useCallback(async () => {
    try {
      const snap = await getDocs(collection(db, "courses"));
      const items = snap.docs
        .map((d) => normalizeCourseDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.title.localeCompare(b.title));
      setCourses(items);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  function openAddCourse() {
    setEditCourse(null);
    setFormErr("");
    setForm({
      title: "",
      description: "",
      themeIdx: 0,
    });
    setShowModal(true);
  }

  function openEditCourse(c: CourseTrack) {
    const matchedTheme = COURSE_THEMES.findIndex((t) => t.badgeColor === c.badgeColor);
    setEditCourse(c);
    setFormErr("");
    setForm({
      title: c.title,
      description: c.description,
      themeIdx: matchedTheme >= 0 ? matchedTheme : 0,
    });
    setShowModal(true);
  }

  async function seedBuiltInCourses() {
    setSeedingDefaults(true);
    try {
      for (const c of COURSE_TRACKS) {
        await setDoc(doc(db, "courses", c.id), {
          title: c.title,
          shortLabel: c.shortLabel,
          defaultGoal: c.defaultGoal,
          icon: c.icon,
          badgeColor: c.badgeColor,
          badgeBg: c.badgeBg,
          level: c.level,
          duration: c.duration,
          description: c.description,
          topics: c.topics,
          recommendedSkills: c.recommendedSkills,
          keywords: c.keywords,
          active: true,
          order: c.order ?? 99,
        });
      }
      showToast("Loaded built-in courses into Cloud Firestore");
      await load();
    } catch (e) {
      console.error(e);
      showToast("Could not load built-in courses");
    } finally {
      setSeedingDefaults(false);
    }
  }

  async function saveCourse() {
    setFormErr("");
    const title = form.title.trim();
    if (!title) {
      setFormErr("Course title is required.");
      return;
    }
    const description = form.description.trim();
    if (!description) {
      setFormErr("Course description is required.");
      return;
    }
    const theme = COURSE_THEMES[form.themeIdx] ?? COURSE_THEMES[0];
    const topics = editCourse ? editCourse.topics : [];
    const recommendedSkills = editCourse ? editCourse.recommendedSkills : [];
    const keywords = Array.from(new Set([
      ...title.toLowerCase().split(/\s+/).filter((w) => w.length >= 2),
      ...recommendedSkills.slice(0, 3).map((s) => s.toLowerCase()),
    ]));

    setSaving(true);
    try {
      const id = editCourse ? editCourse.id : slugifyCourseId(title);
      const payload = {
        title,
        shortLabel: title.slice(0, 22),
        defaultGoal: editCourse?.defaultGoal || `Master ${title}`,
        icon: theme.icon,
        badgeColor: theme.badgeColor,
        badgeBg: theme.badgeBg,
        level: editCourse?.level || "Mentored Track",
        duration: editCourse?.duration || "Self-paced",
        description,
        topics,
        recommendedSkills,
        keywords,
        active: editCourse ? editCourse.active !== false : true,
        order: editCourse?.order ?? (courses.length + 1),
      };
      if (editCourse) {
        await updateDoc(doc(db, "courses", editCourse.id), payload);
        showToast("Course updated");
      } else {
        await setDoc(doc(db, "courses", id), { ...payload, createdAt: serverTimestamp() });
        showToast(`Added "${title}" course`);
      }
      setShowModal(false);
      await load();
    } catch (e) {
      console.error(e);
      setFormErr("Could not save course. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleCourseActive(c: CourseTrack) {
    try {
      await updateDoc(doc(db, "courses", c.id), { active: c.active === false });
      showToast(c.active === false ? "Course activated" : "Course hidden from new learners");
      await load();
    } catch (e) {
      console.error(e);
      showToast("Could not update course");
    }
  }

  async function deleteCourse(id: string) {
    try {
      await deleteDoc(doc(db, "courses", id));
      setDeleteTarget(null);
      showToast("Course deleted permanently");
      await load();
    } catch (e) {
      console.error(e);
      showToast("Could not delete course");
    }
  }

  return (
    <>
      <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", borderBottom: "1px solid var(--g100)", flexWrap: "wrap", gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: "var(--g900)" }}>Courses &amp; Career Tracks</div>
            <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>
              Shown to new learners on first login and linked to interest-based assessments
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {courses.length === 0 && (
              <BtnO onClick={seedingDefaults ? undefined : seedBuiltInCourses} style={{ opacity: seedingDefaults ? 0.6 : 1 }}>
                <i className="ti ti-sparkles" />{seedingDefaults ? "Loading…" : "Load Default 6 Courses"}
              </BtnO>
            )}
            <Btn onClick={openAddCourse}><i className="ti ti-plus" />Add Course</Btn>
          </div>
        </div>

        <div style={{ padding: 16 }}>
          {loading ? (
            <div style={{ textAlign: "center", padding: 30, color: "var(--g400)", fontSize: 15 }}>Loading courses…</div>
          ) : courses.length === 0 ? (
            <div style={{ textAlign: "center", padding: "40px 20px", color: "var(--g400)" }}>
              <i className="ti ti-books" style={{ fontSize: 36, color: "var(--g300)", display: "block", marginBottom: 10 }} />
              <p style={{ fontSize: 15, marginBottom: 10 }}>No courses in Cloud Firestore yet. Click <b>+ Add Course</b> or load the default 6 tracks above.</p>
            </div>
          ) : (
            <div className="two-col-grid" style={{ gap: 12 }}>
              {courses.map((c) => {
                const isActive = c.active !== false;
                return (
                  <div key={c.id} style={{ background: "var(--g50)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "14px 16px", opacity: isActive ? 1 : 0.6, display: "flex", flexDirection: "column", gap: 8 }}>
                    <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                        <div style={{ width: 34, height: 34, borderRadius: 8, background: c.badgeBg, color: c.badgeColor, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, flexShrink: 0 }}>
                          <i className={`ti ${c.icon}`} />
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 15, fontWeight: 700, color: "var(--navy)" }}>{c.title}</div>
                          <div style={{ fontSize: 12, color: "var(--g500)" }}>{c.defaultGoal} · {c.duration} · {c.level}</div>
                        </div>
                      </div>
                      <Badge active={isActive} />
                    </div>
                    <div style={{ fontSize: 13, color: "var(--g600)", lineHeight: 1.5 }}>{c.description}</div>
                    {c.topics.length > 0 && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                        {c.topics.map((topic) => (
                          <span key={topic} style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: 5, padding: "2px 7px", fontSize: 12, color: "var(--g600)" }}>{topic}</span>
                        ))}
                      </div>
                    )}
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginTop: "auto", paddingTop: 6, borderTop: "1px solid var(--g200)" }}>
                      <button type="button" onClick={() => openEditCourse(c)} style={{ ...btnO, ...btnSm }}><i className="ti ti-edit" />Edit</button>
                      <button type="button" onClick={() => void toggleCourseActive(c)} style={{ ...btnO, ...btnSm }}>
                        <i className={`ti ${isActive ? "ti-eye-off" : "ti-eye"}`} />
                        {isActive ? "Hide" : "Activate"}
                      </button>
                      <button type="button" onClick={() => setDeleteTarget(c)} aria-label={`Delete ${c.title}`} style={{ background: "transparent", border: "1px solid #fecaca", borderRadius: 5, color: "var(--red)", cursor: "pointer", padding: "5px 8px", fontSize: 12, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 3, marginLeft: "auto" }}>
                        <i className="ti ti-trash" style={{ fontSize: 13 }} />Delete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <Modal open={showModal} onClose={() => setShowModal(false)} title={editCourse ? "Edit Course" : "Add New Course"} subtitle={editCourse ? `Editing ${editCourse.title}` : "Learners will see this course on first login and in assessments"}
        footer={<><BtnO onClick={() => setShowModal(false)}>Cancel</BtnO><Btn onClick={saving ? undefined : saveCourse} style={{ opacity: saving ? 0.65 : 1 }}><i className="ti ti-check" />{saving ? "Saving…" : editCourse ? "Save Changes" : "Add Course"}</Btn></>}>
        <FG label="Course Title *">
          <input style={inputStyle} value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="e.g. AI Engineering" />
        </FG>
        <FG label="Course Description *">
          <textarea style={{ ...inputStyle, minHeight: 80, resize: "vertical" }} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} placeholder="Briefly describe what learners will learn in this course…" />
        </FG>
        <FG label="Color Theme">
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {COURSE_THEMES.map((th, idx) => (
              <button key={th.label} type="button" onClick={() => setForm(f => ({ ...f, themeIdx: idx }))} style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "5px 10px", borderRadius: 20, border: `1.5px solid ${form.themeIdx === idx ? "var(--navy)" : "var(--g200)"}`, background: th.badgeBg, color: th.badgeColor, fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                <i className={`ti ${th.icon}`} />
                {th.label.split(" · ")[0]}
              </button>
            ))}
          </div>
        </FG>
        {formErr && (
          <div role="alert" style={{ padding: "8px 11px", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: "var(--rs)", color: "var(--red)", fontSize: 13, fontWeight: 600 }}>
            {formErr}
          </div>
        )}
      </Modal>

      {deleteTarget && (
        <Modal open={true} onClose={() => setDeleteTarget(null)} title="Delete Course"
          footer={<><BtnO onClick={() => setDeleteTarget(null)}>Cancel</BtnO><Btn onClick={() => void deleteCourse(deleteTarget.id)} style={{ background: "var(--red)" }}><i className="ti ti-trash" />Delete Permanently</Btn></>}>
          <p style={{ fontSize: 15, color: "var(--g500)", lineHeight: 1.65 }}>
            Delete <b>{deleteTarget.title}</b> permanently from Cloud Firestore?
          </p>
        </Modal>
      )}
    </>
  );
}

/* ══════════════════════════════════════════
   ASSESSMENTS TAB
══════════════════════════════════════════ */
function AssessmentsTab({ showToast, onGoCourses }: { showToast: (m: string) => void; onGoCourses: () => void }) {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [courses, setCourses] = useState<CourseTrack[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeSet, setActiveSet] = useState<"all" | CourseInterest>("all");
  const [showAddQ, setShowAddQ] = useState(false);
  const [editQ, setEditQ] = useState<Question | null>(null);
  const [qType, setQType] = useState<"written"|"mcq">("written");
  const [qInterest, setQInterest] = useState<CourseInterest>("general");
  const [qText, setQText] = useState("");
  const [choices, setChoices] = useState(["","","",""]);
  const [correctIdx, setCorrectIdx] = useState<number | null>(null);
  const [formError, setFormError] = useState("");
  const [savingQ, setSavingQ] = useState(false);
  const LETTERS = "ABCD";

  const load = useCallback(async () => {
    try {
      const [qSnap, cSnap] = await Promise.all([
        getDocs(query(collection(db, "questions"), orderBy("order"))),
        getDocs(collection(db, "courses")),
      ]);
      setQuestions(qSnap.docs.map(d => ({ id: d.id, ...d.data() } as Question)));
      const loadedCourses = cSnap.docs
        .map(d => normalizeCourseDoc(d.id, d.data() as Record<string, unknown>))
        .filter(c => c.active !== false)
        .sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.title.localeCompare(b.title));
      setCourses(loadedCourses.length > 0 ? loadedCourses : COURSE_TRACKS);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  function openAdd(type: "written"|"mcq") {
    setEditQ(null);
    setQType(type);
    setQInterest(activeSet === "all" ? "general" : activeSet);
    setQText("");
    setChoices(["","","",""]);
    setCorrectIdx(null);
    setFormError("");
    setShowAddQ(true);
  }

  function openEdit(q: Question) {
    setEditQ(q);
    setQType(q.type);
    setQInterest(normalizeInterest(q.interest));
    setQText(questionPrompt(q));
    setChoices(q.choices && q.choices.length === 4 ? [...q.choices] : ["","","",""]);
    setCorrectIdx(q.correctIndex ?? null);
    setFormError("");
    setShowAddQ(true);
  }

  async function saveQ() {
    setFormError("");
    if (!qText.trim()) {
      setFormError("Please enter the question text.");
      showToast("Please enter the question text");
      return;
    }
    if (qType === "mcq") {
      if (choices.some(c => !c.trim())) {
        setFormError("All 4 answer choices are required.");
        showToast("All 4 choices are required");
        return;
      }
      if (correctIdx === null) {
        setFormError("Please select the correct answer option.");
        showToast("Please select the correct answer");
        return;
      }
    }
    setSavingQ(true);
    try {
      const data: {
        type: "written" | "mcq";
        question: string;
        interest: CourseInterest;
        order: number;
        choices?: string[];
        correctIndex?: number;
      } = {
        type: qType,
        question: qText.trim(),
        interest: qInterest,
        order: editQ?.order ?? questions.length + 1,
      };
      if (qType === "mcq") {
        data.choices = choices.map(c => c.trim());
        data.correctIndex = correctIdx!;
      }
      if (editQ) {
        await updateDoc(doc(db, "questions", editQ.id), data);
        showToast("Question updated");
      } else {
        await setDoc(doc(db, "questions", `q_${Date.now()}`), data);
        showToast("Question added");
      }
      setShowAddQ(false);
      await load();
    } catch (e) {
      console.error(e);
      setFormError("Could not save question. Please try again.");
    } finally {
      setSavingQ(false);
    }
  }

  async function deleteQ(id: string) {
    await deleteDoc(doc(db, "questions", id));
    load(); showToast("Question removed");
  }

  const interestOptions: CourseTrack[] = [GENERAL_TRACK, ...courses];
  const visibleQuestions = activeSet === "all"
    ? questions
    : questions.filter(q => normalizeInterest(q.interest) === activeSet);
  const selectedTrackLabel = activeSet === "all" ? "All Courses" : getCourseTrack(activeSet, courses).title;

  return (
    <>
      <div className="split-grid-2" style={{ alignItems: "start" }}>
        <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", borderBottom: "1px solid var(--g100)", flexWrap: "wrap", gap: 8 }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700, color: "var(--g900)" }}>Question Bank</div>
              <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>
                {visibleQuestions.length} question{visibleQuestions.length !== 1 ? "s" : ""} · {selectedTrackLabel}
              </div>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <button onClick={() => openAdd("written")} style={{ ...btnO, ...btnSm }}><i className="ti ti-pencil" />+ Written</button>
              <Btn onClick={() => openAdd("mcq")} style={{ ...btnSm }}><i className="ti ti-list-check" />+ MCQ</Btn>
            </div>
          </div>
          <div style={{ padding: 14 }}>
            {loading ? <div style={{ textAlign: "center", padding: 24, color: "var(--g400)", fontSize: 15 }}>Loading…</div>
            : visibleQuestions.length === 0 ? (
              <div style={{ textAlign: "center", padding: "40px 20px", color: "var(--g400)" }}>
                <i className="ti ti-clipboard-x" style={{ fontSize: 36, color: "var(--g300)", display: "block", marginBottom: 10 }} />
                <p style={{ fontSize: 15 }}>
                  No questions in {selectedTrackLabel} yet. Click <b>+ MCQ</b> or <b>+ Written</b> above to add one.
                </p>
              </div>
            ) : visibleQuestions.map((q, qi) => {
              const track = getCourseTrack(q.interest, courses);
              const prompt = questionPrompt(q);
              return (
              <div key={q.id} style={{ background: "var(--g50)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "14px 16px", marginBottom: 10, display: "flex", alignItems: "flex-start", gap: 12 }}>
                <div style={{ width: 26, height: 26, background: "var(--navy)", color: "#fff", borderRadius: 5, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 700, flexShrink: 0, marginTop: 1 }}>{qi + 1}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginBottom: 5 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: .7, color: "var(--g500)" }}>
                      {q.type === "mcq" ? "Multiple Choice" : "Written Answer"}
                    </span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, fontWeight: 700, padding: "2px 8px", borderRadius: 99, background: track.badgeBg, color: track.badgeColor }}>
                      <i className={`ti ${track.icon}`} style={{ fontSize: 12 }} />
                      {track.shortLabel}
                    </span>
                  </div>
                  <div style={{ fontSize: 15, color: prompt ? "var(--g900)" : "var(--red)", fontWeight: 600, lineHeight: 1.5 }}>
                    {prompt || "(Missing question text — click Edit to add prompt)"}
                  </div>
                  {q.type === "mcq" && q.choices && (
                    <>
                      <div className="two-col-grid" style={{ gap: 4, marginTop: 8 }}>
                        {q.choices.map((c, ci) => (
                          <div key={ci} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14, padding: "4px 7px", borderRadius: 5, border: `1.5px solid ${ci === q.correctIndex ? "#86efac" : "transparent"}`, background: ci === q.correctIndex ? "var(--gp)" : "transparent", color: ci === q.correctIndex ? "var(--green)" : "var(--g500)", fontWeight: ci === q.correctIndex ? 600 : 400 }}>
                            <div style={{ width: 13, height: 13, borderRadius: "50%", border: ci === q.correctIndex ? "none" : "1.5px solid var(--g300)", background: ci === q.correctIndex ? "var(--green)" : "transparent", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                              {ci === q.correctIndex && <span style={{ color: "#fff", fontSize: 12, fontWeight: 900 }}>✓</span>}
                            </div>
                            <span><b>{LETTERS[ci]}.</b> {c}</span>
                          </div>
                        ))}
                      </div>
                      <div style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, fontWeight: 700, color: "var(--green)", background: "var(--gp)", padding: "2px 7px", borderRadius: 4, marginTop: 6 }}>
                        <i className="ti ti-check" style={{ fontSize: 10 }} />Correct: {LETTERS[q.correctIndex!]} — hidden from learner
                      </div>
                    </>
                  )}
                </div>
                <div style={{ display: "flex", gap: 4, marginLeft: 8, flexShrink: 0 }}>
                  <button type="button" onClick={() => openEdit(q)} title="Edit question" aria-label={`Edit question ${qi + 1}`} style={{ background: "transparent", border: "1px solid var(--g200)", borderRadius: 5, color: "var(--g500)", cursor: "pointer", padding: "5px 8px", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 3 }}><i className="ti ti-edit" style={{ fontSize: 13 }} /></button>
                  <button type="button" onClick={() => deleteQ(q.id)} title="Delete question" aria-label={`Delete question ${qi + 1}`} style={{ background: "transparent", border: "1px solid #fecaca", borderRadius: 5, color: "var(--red)", cursor: "pointer", padding: "5px 8px", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 3 }}><i className="ti ti-trash" style={{ fontSize: 13 }} /></button>
                </div>
              </div>
              );
            })}
          </div>
        </div>

        {/* Right panel */}
        <div>
          <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden", marginBottom: 14 }}>
            <div style={{ padding: "13px 17px", borderBottom: "1px solid var(--g100)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>Assessment Sets by Course</div>
                <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>Tailored to each learner&apos;s chosen interest</div>
              </div>
              <button type="button" onClick={onGoCourses} style={{ ...btnO, ...btnSm }}><i className="ti ti-plus" />Add Course</button>
            </div>
            <button
              type="button"
              onClick={() => setActiveSet("all")}
              style={{
                width: "100%", textAlign: "left", border: "none", borderBottom: "1px solid var(--g100)",
                background: activeSet === "all" ? "rgba(10,37,64,.05)" : "transparent",
                padding: "11px 16px", display: "flex", alignItems: "center", gap: 11, cursor: "pointer",
                borderLeft: activeSet === "all" ? "3px solid var(--navy)" : "3px solid transparent",
              }}
            >
              <div style={{ width: 32, height: 32, borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", background: "var(--gold-p)", color: "#b45309", fontSize: 15, flexShrink: 0 }}>
                <i className="ti ti-stack-2" />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: "var(--g900)" }}>All Assessment Questions</div>
                <div style={{ fontSize: 13, color: "var(--g400)" }}>{questions.length} total across all courses</div>
              </div>
              {activeSet === "all" && <Badge active label="Viewing" />}
            </button>
            {interestOptions.map((track) => {
              const count = questions.filter(q => normalizeInterest(q.interest) === track.id).length;
              const isSelected = activeSet === track.id;
              return (
                <button
                  key={track.id}
                  type="button"
                  onClick={() => setActiveSet(track.id)}
                  style={{
                    width: "100%", textAlign: "left", border: "none", borderBottom: "1px solid var(--g100)",
                    background: isSelected ? "rgba(10,37,64,.05)" : "transparent",
                    padding: "10px 16px", display: "flex", alignItems: "center", gap: 11, cursor: "pointer",
                    borderLeft: isSelected ? "3px solid var(--navy)" : "3px solid transparent",
                  }}
                >
                  <div style={{ width: 32, height: 32, borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", background: track.badgeBg, color: track.badgeColor, fontSize: 15, flexShrink: 0 }}>
                    <i className={`ti ${track.icon}`} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 600, color: "var(--g900)" }}>{track.title}</div>
                    <div style={{ fontSize: 12, color: "var(--g400)" }}>
                      {count} question{count !== 1 ? "s" : ""}{track.id === "general" ? " · Asked to everyone" : " · Track specific"}
                    </div>
                  </div>
                  {isSelected && <Badge active label="Viewing" />}
                </button>
              );
            })}
          </div>
          <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden", marginBottom: 14 }}>
            <div style={{ padding: "13px 17px", borderBottom: "1px solid var(--g100)" }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>Correct Answer Visibility</div>
            </div>
            <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 7 }}>
              {[{ icon: "ti-eye-off", col: "var(--red)", text: "<b>Learner</b> — answer hidden during assessment" }, { icon: "ti-eye", col: "var(--green)", text: "<b>Mentor</b> — answer visible during review" }, { icon: "ti-eye", col: "var(--navy)", text: "<b>Admin</b> — answer always visible here" }].map((r, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14 }}>
                  <i className={`ti ${r.icon}`} style={{ color: r.col, fontSize: 15 }} />
                  <span dangerouslySetInnerHTML={{ __html: r.text }} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Add/Edit Question Modal */}
      <Modal open={showAddQ} onClose={() => setShowAddQ(false)} title={editQ ? "Edit Question" : "Add Question"} subtitle="Assign a question type and target course interest"
        footer={<><BtnO onClick={() => setShowAddQ(false)}>Cancel</BtnO><Btn onClick={savingQ ? undefined : saveQ} style={{ opacity: savingQ ? 0.65 : 1 }}><i className={`ti ${editQ ? "ti-check" : "ti-plus"}`} />{savingQ ? "Saving…" : editQ ? "Save Changes" : "Add Question"}</Btn></>}>
        <FG label="Question Type">
          <div style={{ display: "flex", gap: 6, marginBottom: 4 }}>
            {(["written","mcq"] as const).map(t => (
              <button key={t} type="button" onClick={() => { setQType(t); setFormError(""); }} style={{ flex: 1, padding: "8px 10px", borderRadius: "var(--rs)", border: `1.5px solid ${qType === t ? "var(--navy)" : "var(--g200)"}`, background: qType === t ? "var(--navy)" : "var(--g50)", fontFamily: "'DM Sans',sans-serif", fontSize: 14, fontWeight: 600, cursor: "pointer", color: qType === t ? "#fff" : "var(--g500)", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
                <i className={`ti ${t === "written" ? "ti-pencil" : "ti-list-check"}`} />
                {t === "written" ? "Written Answer" : "Multiple Choice"}
              </button>
            ))}
          </div>
        </FG>
        <FG label="Target Course / Interest">
          <select
            aria-label="Target Course or Interest"
            value={qInterest}
            onChange={e => setQInterest(e.target.value as CourseInterest)}
            style={inputStyle}
          >
            {interestOptions.map(opt => (
              <option key={opt.id} value={opt.id}>
                {opt.id === "general" ? "General (Included for all learners)" : opt.title}
              </option>
            ))}
          </select>
        </FG>
        <FG label="Question Text *">
          <textarea style={{ ...inputStyle, resize: "vertical", minHeight: 80 }} value={qText} onChange={e => { setQText(e.target.value); setFormError(""); }} placeholder="Type the question here…" />
        </FG>
        {qType === "written" ? (
          <div style={{ background: "var(--infop)", border: "1px solid #bfdbfe", borderRadius: 6, padding: "9px 12px", fontSize: 14, color: "var(--info)", display: "flex", alignItems: "center", gap: 7 }}>
            <i className="ti ti-pencil" style={{ fontSize: 14, flexShrink: 0 }} />
            Learner will see a free-text area to write their response.
          </div>
        ) : (
          <>
            <FG label="Answer Choices *">
              <div className="two-col-grid" style={{ gap: 8, marginBottom: 6 }}>
                {choices.map((c, ci) => (
                  <div key={ci} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <input type="radio" name="correct" checked={correctIdx === ci} onChange={() => { setCorrectIdx(ci); setFormError(""); }} style={{ width: 16, height: 16, accentColor: "var(--green)", cursor: "pointer", flexShrink: 0 }} />
                    <div style={{ display: "flex", alignItems: "center", gap: 6, background: correctIdx === ci ? "var(--gp)" : "var(--g50)", border: `1.5px solid ${correctIdx === ci ? "var(--green)" : "var(--g200)"}`, borderRadius: "var(--rs)", padding: "6px 10px", flex: 1, transition: "all .15s" }}>
                      <div style={{ width: 18, height: 18, background: "var(--navy)", color: "#fff", borderRadius: 4, fontSize: 12, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{LETTERS[ci]}</div>
                      <input value={c} onChange={e => { const ch=[...choices]; ch[ci]=e.target.value; setChoices(ch); setFormError(""); }} placeholder={`Choice ${LETTERS[ci]}`} style={{ border: "none", background: "transparent", fontFamily: "'DM Sans',sans-serif", fontSize: 16, outline: "none", width: "100%", color: "var(--g900)" }} />
                    </div>
                  </div>
                ))}
              </div>
              <div style={{ fontSize: 12, color: "var(--g400)", display: "flex", alignItems: "center", gap: 4 }}>
                <i className="ti ti-radio-checked" style={{ fontSize: 12, color: "var(--green)" }} />Select the radio button next to the correct answer
              </div>
            </FG>
            <div style={{ background: "linear-gradient(135deg,rgba(10,37,64,.04),rgba(244,185,66,.06))", border: "1px solid rgba(244,185,66,.25)", borderRadius: 6, padding: "9px 12px", fontSize: 13, color: "var(--g500)", display: "flex", alignItems: "flex-start", gap: 7, lineHeight: 1.55 }}>
              <i className="ti ti-eye-off" style={{ color: "var(--gold)", fontSize: 14, flexShrink: 0, marginTop: 1 }} />
              Correct answer is <b style={{ color: "var(--navy)" }}>hidden from learners</b> during assessment. Mentors see it during review.
            </div>
          </>
        )}
        {formError && (
          <div role="alert" style={{ marginTop: 12, background: "#fef2f2", border: "1px solid #fecaca", color: "var(--red)", borderRadius: 6, padding: "8px 12px", fontSize: 13, fontWeight: 600 }}>
            {formError}
          </div>
        )}
      </Modal>
    </>
  );
}

/* ══════════════════════════════════════════
   VAULT TAB
══════════════════════════════════════════ */
function VaultTab({ showToast }: { showToast: (m: string) => void }) {
  const [items, setItems] = useState<VaultItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [vaultTab, setVaultTab] = useState<"video"|"link"|"pdf"|"article">("video");
  const [showInactive, setShowInactive] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [editItem, setEditItem] = useState<VaultItem | null>(null);
  const [showDel, setShowDel] = useState<VaultItem | null>(null);
  const [form, setForm] = useState({ contentType: "video" as VaultItem["contentType"], title: "", url: "", meta: "", articleContent: "" });
  const [pendingPdfDataUrl, setPendingPdfDataUrl] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileError, setFileError] = useState("");
  const [savingVault, setSavingVault] = useState(false);
  const [viewerLoading, setViewerLoading] = useState(false);
  const [viewerPreview, setViewerPreview] = useState<ResourcePreviewResult | null>(null);
  const [viewerError, setViewerError] = useState("");

  const load = useCallback(async () => {
    try {
      const snap = await getDocs(query(collection(db, "vault"), orderBy("order")));
      setItems(snap.docs.map(d => {
        const raw = d.data() as Record<string, unknown>;
        const ct = (raw.contentType ?? raw.type ?? "link") as VaultItem["contentType"];
        const st = typeof raw.status === "string"
          ? raw.status
          : (raw.active === false ? "inactive" : "active");
        return {
          id: d.id,
          contentType: ct,
          title: String(raw.title ?? ""),
          url: typeof raw.url === "string" ? raw.url : "",
          meta: typeof raw.meta === "string" ? raw.meta : "",
          articleContent: typeof raw.articleContent === "string" ? raw.articleContent : "",
          hasUploadedFile: raw.hasUploadedFile === true,
          fileName: typeof raw.fileName === "string" ? raw.fileName : "",
          status: st,
          order: typeof raw.order === "number" ? raw.order : 99,
        } as VaultItem;
      }));
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const vaultTabMap: Record<string, VaultItem["contentType"]> = { video: "video", link: "link", pdf: "pdf", article: "article" };
  const currentType = vaultTabMap[vaultTab];
  const filtered = items.filter(i => i.contentType === currentType && (showInactive || i.status === "active"));
  const active = items.filter(i => i.contentType === currentType && i.status === "active").length;
  const inactive = items.filter(i => i.contentType === currentType && i.status === "inactive").length;

  const tabIcons: Record<string, string> = { video: "ti-brand-youtube", link: "ti-link", pdf: "ti-file-type-pdf", article: "ti-article" };
  const itemIcons: Record<string, string> = { video: "ti-brand-youtube", link: "ti-external-link", pdf: "ti-file-type-pdf", article: "ti-article" };
  const itemColors: Record<string, string> = { video: "#fef2f2", link: "var(--infop)", pdf: "#fff7ed", article: "var(--gp)" };
  const itemIconColors: Record<string, string> = { video: "#ef4444", link: "var(--info)", pdf: "#f97316", article: "var(--green)" };

  async function toggleItem(id: string, current: string) {
    const next = current === "active" ? "inactive" : "active";
    await updateDoc(doc(db, "vault", id), { status: next, active: next === "active" });
    load(); showToast(`Item ${next === "active" ? "activated" : "deactivated"}`);
  }

  async function deleteVaultItem(id: string) {
    try {
      await Promise.all([
        deleteDoc(doc(db, "vault", id)),
        deleteDoc(doc(db, "vaultFiles", id)).catch(() => {}),
      ]);
      setShowDel(null);
      load();
      showToast("Vault item deleted from Cloud Firestore");
    } catch (e) {
      console.error(e);
      showToast("Could not delete vault item");
    }
  }

  async function handlePdfFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setFileError("");
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setFileError("Please select a .pdf file.");
      return;
    }
    if (file.size > MAX_PDF_UPLOAD_BYTES) {
      setFileError(`PDF is ${formatFileBytes(file.size)}. Max upload size is ${formatFileBytes(MAX_PDF_UPLOAD_BYTES)} (or paste an external HTTPS PDF link below).`);
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setPendingPdfDataUrl(dataUrl);
      setFileName(file.name);
      setForm(f => ({
        ...f,
        title: f.title.trim() ? f.title : file.name.replace(/\.pdf$/i, ""),
        meta: f.meta.trim() ? f.meta : formatFileBytes(file.size),
      }));
    } catch {
      setFileError("Could not read PDF file.");
    }
  }

  async function handleTextFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setFileError("");
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_TEXT_UPLOAD_BYTES) {
      setFileError(`Text file is ${formatFileBytes(file.size)}. Max size is ${formatFileBytes(MAX_TEXT_UPLOAD_BYTES)}.`);
      return;
    }
    try {
      const text = await file.text();
      setFileName(file.name);
      setForm(f => ({
        ...f,
        title: f.title.trim() ? f.title : file.name.replace(/\.(txt|md)$/i, ""),
        articleContent: text,
        meta: f.meta.trim() ? f.meta : formatFileBytes(file.size),
      }));
    } catch {
      setFileError("Could not read text file.");
    }
  }

  async function saveItem() {
    if (!form.title.trim()) { showToast("Please enter a title"); return; }
    if (fileError) { showToast(fileError); return; }
    setSavingVault(true);
    try {
      const targetId = editItem ? editItem.id : `vault_${Date.now()}`;
      const hasUploaded = form.contentType === "pdf" && (Boolean(pendingPdfDataUrl) || Boolean(editItem?.hasUploadedFile));
      const data = {
        contentType: form.contentType,
        type: form.contentType,
        title: form.title.trim(),
        url: form.url,
        meta: form.meta,
        articleContent: form.articleContent,
        hasUploadedFile: hasUploaded,
        ...(fileName || editItem?.fileName ? { fileName: fileName || editItem?.fileName } : {}),
        status: editItem?.status ?? "active",
        active: (editItem?.status ?? "active") !== "inactive",
        order: editItem?.order ?? items.length + 1,
      };
      if (form.contentType === "pdf" && pendingPdfDataUrl) {
        await setDoc(doc(db, "vaultFiles", targetId), {
          dataUrl: pendingPdfDataUrl,
          fileName: fileName || `${form.title.trim()}.pdf`,
          mimeType: "application/pdf",
          updatedAt: serverTimestamp(),
        });
      }
      if (editItem) {
        await updateDoc(doc(db, "vault", targetId), data);
        showToast("Vault item updated");
      } else {
        await setDoc(doc(db, "vault", targetId), data);
        showToast("Content added to vault");
      }
      setShowAdd(false);
      setEditItem(null);
      setPendingPdfDataUrl("");
      setFileName("");
      setFileError("");
      load();
      setVaultTab(form.contentType as string as typeof vaultTab);
    } catch (e) {
      console.error(e);
      showToast("Could not save vault item");
    }
    setSavingVault(false);
  }

  async function openAdminPreview(item: VaultItem) {
    setViewerError("");
    setViewerPreview(null);
    setViewerLoading(true);
    try {
      const res = await loadResourcePreview({
        id: item.id,
        vaultId: item.id,
        title: item.title,
        type: item.contentType,
        url: item.url,
        articleContent: item.articleContent,
        hasUploadedFile: item.hasUploadedFile,
        fileName: item.fileName,
      });
      if (res.kind === "url") {
        setViewerLoading(false);
        window.open(res.url, "_blank", "noopener,noreferrer");
        return;
      }
      setViewerPreview(res);
    } catch (e) {
      console.error(e);
      setViewerError("Could not load resource preview.");
    }
    setViewerLoading(false);
  }

  function openEdit(item: VaultItem) {
    setEditItem(item);
    setPendingPdfDataUrl("");
    setFileName(item.fileName ?? "");
    setFileError("");
    setForm({ contentType: item.contentType, title: item.title, url: item.url ?? "", meta: item.meta ?? "", articleContent: item.articleContent ?? "" });
    setShowAdd(true);
  }

  function openAdd() {
    setEditItem(null);
    setPendingPdfDataUrl("");
    setFileName("");
    setFileError("");
    setForm({ contentType: currentType, title: "", url: "", meta: "", articleContent: "" });
    setShowAdd(true);
  }

  const metaPlaceholder: Record<string, string> = { video: "e.g. 45 min", link: "e.g. Source name", pdf: "e.g. 2.4 MB", article: "" };
  const urlLabel: Record<string, string> = { video: "YouTube URL", link: "Website URL", pdf: "PDF File URL", article: "" };

  return (
    <>
      <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", borderBottom: "1px solid var(--g100)", flexWrap: "wrap", gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: "var(--g900)" }}>Content Vault</div>
            <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>Deactivation blocks new assignments only — existing roadmap items stay visible</div>
          </div>
          <Btn onClick={openAdd}><i className="ti ti-plus" />Add Content</Btn>
        </div>
        <div style={{ padding: "14px 18px 4px" }}>
          {/* Sub-tabs */}
          <div style={{ display: "flex", gap: 2, background: "var(--g100)", padding: 3, borderRadius: 7, marginBottom: 14, overflowX: "auto" }}>
            {(["video","link","pdf","article"] as const).map(t => (
              <button key={t} onClick={() => setVaultTab(t)} style={{ flex: 1, padding: "7px 8px", borderRadius: 5, border: "none", background: vaultTab === t ? "var(--w)" : "transparent", fontFamily: "'DM Sans',sans-serif", fontSize: 14, fontWeight: vaultTab === t ? 700 : 500, color: vaultTab === t ? "var(--navy)" : "var(--g500)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 5, boxShadow: vaultTab === t ? "var(--sh1)" : "none" }}>
                <i className={`ti ${tabIcons[t]}`} />{t === "video" ? "YouTube" : t.charAt(0).toUpperCase() + t.slice(1) + (t === "pdf" ? "s" : "s")}
              </button>
            ))}
          </div>

          {/* Filter bar */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14, gap: 10 }}>
            <div style={{ fontSize: 14, color: "var(--g400)" }}>{active} active{inactive > 0 ? ` · ${inactive} inactive` : ""}</div>
            <div onClick={() => setShowInactive(v => !v)} style={{ display: "flex", alignItems: "center", gap: 7, cursor: "pointer", userSelect: "none" }}>
              <div style={{ width: 34, height: 18, background: showInactive ? "var(--navy)" : "var(--g200)", borderRadius: 9, position: "relative", transition: "background .18s", flexShrink: 0 }}>
                <div style={{ position: "absolute", top: 2, left: showInactive ? 18 : 2, width: 14, height: 14, background: "#fff", borderRadius: "50%", transition: "left .18s", boxShadow: "0 1px 3px rgba(0,0,0,.2)" }} />
              </div>
              <span style={{ fontSize: 14, color: "var(--g500)", fontWeight: 500 }}>Show inactive</span>
            </div>
          </div>

          {/* Items */}
          {loading ? <div style={{ textAlign: "center", padding: 24, color: "var(--g400)", fontSize: 15 }}>Loading…</div>
          : filtered.length === 0 ? (
            <div style={{ textAlign: "center", padding: "40px 20px", color: "var(--g400)" }}>
              <i className="ti ti-inbox" style={{ fontSize: 36, color: "var(--g300)", display: "block", marginBottom: 10 }} />
              <p style={{ fontSize: 15 }}>No {showInactive ? "" : "active "}{vaultTab}s yet.</p>
            </div>
          ) : filtered.map(item => (
            <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 18px", borderBottom: "1px solid var(--g100)", opacity: item.status === "inactive" ? 0.55 : 1 }}>
              <div style={{ width: 34, height: 34, borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, fontSize: 15, background: itemColors[item.contentType], color: itemIconColors[item.contentType] }}>
                <i className={`ti ${itemIcons[item.contentType]}`} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 600, color: "var(--g900)" }}>{item.title}</div>
                <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>
                  {item.meta}{item.status === "inactive" ? <span style={{ color: "var(--am)", fontWeight: 600 }}> · Inactive — existing roadmaps unaffected</span> : ""}
                </div>
              </div>
              <div style={{ display: "flex", gap: 4, flexShrink: 0, flexWrap: "wrap" }}>
                {(item.contentType === "pdf" || item.contentType === "article" || (item.url && /^https?:\/\//i.test(item.url))) && (
                  <button type="button" onClick={() => void openAdminPreview(item)} style={{ background: "transparent", border: "1px solid #bfdbfe", borderRadius: 5, color: "var(--info)", cursor: "pointer", padding: "4px 7px", fontSize: 12, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 3 }}>
                    <i className="ti ti-eye" style={{ fontSize: 12 }} />View
                  </button>
                )}
                <button onClick={() => openEdit(item)} style={{ background: "transparent", border: "1px solid var(--g200)", borderRadius: 5, color: "var(--g400)", cursor: "pointer", padding: "4px 7px", fontSize: 11, display: "inline-flex", alignItems: "center", gap: 3 }}><i className="ti ti-edit" style={{ fontSize: 12 }} />Edit</button>
                <button onClick={() => toggleItem(item.id, item.status)} style={{ background: "transparent", border: `1px solid ${item.status !== "inactive" ? "#fcd34d" : "#86efac"}`, borderRadius: 5, color: item.status !== "inactive" ? "var(--am)" : "var(--green)", cursor: "pointer", padding: "4px 7px", fontSize: 13, display: "inline-flex", alignItems: "center", gap: 3 }}>
                  <i className={`ti ${item.status !== "inactive" ? "ti-eye-off" : "ti-eye"}`} style={{ fontSize: 12 }} />{item.status !== "inactive" ? "Deactivate" : "Activate"}
                </button>
                <button type="button" onClick={() => setShowDel(item)} title="Delete vault item" aria-label={`Delete ${item.title}`} style={{ background: "transparent", border: "1px solid #fecaca", borderRadius: 5, color: "var(--red)", cursor: "pointer", padding: "4px 7px", fontSize: 13, display: "inline-flex", alignItems: "center", gap: 3 }}>
                  <i className="ti ti-trash" style={{ fontSize: 12 }} />Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {showDel && (
        <Modal open={true} onClose={() => setShowDel(null)} title="Delete Vault Resource"
          footer={<><BtnO onClick={() => setShowDel(null)}>Cancel</BtnO><Btn onClick={() => deleteVaultItem(showDel.id)} style={{ background: "var(--red)" }}><i className="ti ti-trash" />Delete Permanently</Btn></>}>
          <p style={{ fontSize: 15, color: "var(--g500)", lineHeight: 1.65 }}>
            Delete <b>{showDel.title}</b> from Cloud Firestore? This removes it from the Content Vault permanently.
          </p>
        </Modal>
      )}

      {/* Add/Edit Vault Modal */}
      <Modal open={showAdd} onClose={() => { setShowAdd(false); setEditItem(null); }} title={editItem ? "Edit Vault Item" : "Add to Vault"} subtitle="Add a learning resource"
        footer={<><BtnO onClick={() => { setShowAdd(false); setEditItem(null); }}>Cancel</BtnO><Btn onClick={savingVault ? undefined : () => void saveItem()} style={{ opacity: savingVault ? 0.6 : 1 }}><i className={`ti ${editItem ? "ti-check" : "ti-plus"}`} />{savingVault ? "Saving…" : editItem ? "Save Changes" : "Add to Vault"}</Btn></>}>
        <FG label="Content Type">
          <select style={{ ...inputStyle, cursor: "pointer" }} value={form.contentType} onChange={e => { setFileError(""); setForm(f => ({ ...f, contentType: e.target.value as VaultItem["contentType"] })); }}>
            <option value="video">YouTube Video</option>
            <option value="link">Website Link</option>
            <option value="pdf">PDF Upload</option>
            <option value="article">Text Article</option>
          </select>
        </FG>
        <FG label="Title *"><input style={inputStyle} value={form.title} onChange={e => setForm(f => ({...f, title: e.target.value}))} placeholder="Resource title…" /></FG>
        {form.contentType === "pdf" && (
          <FG label={`Upload PDF File (.pdf, max ${formatFileBytes(MAX_PDF_UPLOAD_BYTES)})`}>
            <input
              type="file"
              accept=".pdf,application/pdf"
              onChange={(e) => void handlePdfFileChange(e)}
              style={{ ...inputStyle, padding: "6px 10px", cursor: "pointer" }}
            />
            {(fileName || editItem?.hasUploadedFile) && (
              <div style={{ fontSize: 13, color: "var(--green)", fontWeight: 600, marginTop: 5 }}>
                <i className="ti ti-file-check" style={{ marginRight: 4 }} />
                Attached: {fileName || "PDF uploaded"}
              </div>
            )}
          </FG>
        )}
        {form.contentType !== "article" && (
          <FG label={form.contentType === "pdf" ? "Or Paste External PDF URL (optional)" : urlLabel[form.contentType]}><input style={inputStyle} type="url" value={form.url} onChange={e => setForm(f => ({...f, url: e.target.value}))} placeholder="https://…" /></FG>
        )}
        {form.contentType === "article" && (
          <>
            <FG label={`Upload Text File (.txt / .md, max ${formatFileBytes(MAX_TEXT_UPLOAD_BYTES)})`}>
              <input
                type="file"
                accept=".txt,.md,text/plain,text/markdown"
                onChange={(e) => void handleTextFileChange(e)}
                style={{ ...inputStyle, padding: "6px 10px", cursor: "pointer" }}
              />
              {fileName && (
                <div style={{ fontSize: 13, color: "var(--green)", fontWeight: 600, marginTop: 5 }}>
                  <i className="ti ti-file-text" style={{ marginRight: 4 }} />
                  Loaded: {fileName}
                </div>
              )}
            </FG>
            <FG label="Article / Text Content"><textarea style={{ ...inputStyle, resize: "vertical", minHeight: 120 }} value={form.articleContent} onChange={e => setForm(f => ({...f, articleContent: e.target.value}))} placeholder="Write text here or upload a .txt / .md file above…" /></FG>
          </>
        )}
        {form.contentType !== "article" && (
          <FG label={metaPlaceholder[form.contentType] ? "Duration / Source / Size" : ""}><input style={inputStyle} value={form.meta} onChange={e => setForm(f => ({...f, meta: e.target.value}))} placeholder={metaPlaceholder[form.contentType]} /></FG>
        )}
        {fileError && (
          <div role="alert" style={{ padding: "8px 11px", background: "var(--rp)", border: "1px solid #fecaca", borderRadius: "var(--rs)", color: "var(--red)", fontSize: 13, fontWeight: 600 }}>
            {fileError}
          </div>
        )}
      </Modal>

      <ResourceViewerModal
        loading={viewerLoading}
        preview={viewerPreview}
        error={viewerError}
        onClose={() => { setViewerPreview(null); setViewerError(""); setViewerLoading(false); }}
      />
    </>
  );
}


export default function AdminDashboardPage() {
  return (
    <Suspense fallback={null}>
      <AdminDashboard />
    </Suspense>
  );
}
