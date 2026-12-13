"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "../../../lib/auth-context";
import { useToday } from "../../../lib/use-today";
import { signOut } from "firebase/auth";
import { auth, db } from "../../../lib/firebase";
import {
  doc, getDoc, setDoc, updateDoc, runTransaction, collection, getDocs,
  query, orderBy, serverTimestamp, where, onSnapshot,
} from "firebase/firestore";
import {
  AppNotification, Interview, NotificationType,
  buildNotificationPayload, formatDateOnly, formatInterviewTime, getJoinWindow, platformLabel,
  toDateSafe, validateMeetingLink,
} from "../../../lib/interview";
import ResourceViewerModal from "../../../components/ResourceViewerModal";
import { loadResourcePreview, ResourcePreviewResult, ResourcePreviewTarget } from "../../../lib/vault-files";
import {
  COURSE_TRACKS, CourseInterest, CourseTrack, filterQuestionsForInterest,
  getCourseTrack, normalizeCourseDoc, normalizeInterest, resolveCourseInterest,
} from "../../../lib/courses";

// ── Types ──────────────────────────────────────────────────────────────────────
interface CourseHistoryEntry {
  interest: string;
  courseTitle: string;
  goal: string;
  progress: number;
  status: string;
  mentorName?: string;
}

interface LearnerDoc {
  firstName: string;
  lastName: string;
  username: string;
  email: string;
  goal?: string;
  skills?: string[];
  onboardingComplete?: boolean;
  assessmentSubmitted?: boolean;
  mentorId?: string;
  mentorName?: string;
  mentorExpertise?: string;
  mentorFeedback?: string;
  status?: string;
  progress?: number;
  interest?: string;
  courseTitle?: string;
  completedCourses?: string[];
  courseHistory?: CourseHistoryEntry[];
}

interface Question {
  id: string;
  type: "mcq" | "written";
  question: string;
  interest?: string;
  choices?: string[];
  order: number;
}

interface CourseVaultItem {
  id: string;
  type: string;
  title: string;
  meta?: string;
  url?: string;
  active?: boolean;
  status?: string;
}

interface PublicMentorSummary {
  id: string;
  expertise?: string;
  status?: string;
}

interface RoadmapItem {
  id: string;
  title: string;
  type: string;
  targetDate?: string;
  status?: "todo" | "inprog" | "done";
  meta?: string;
  url?: string;
  vaultId?: string;
  articleContent?: string;
  hasUploadedFile?: boolean;
  fileName?: string;
  addedByMentorId?: string;
  addedByMentorName?: string;
  completedNotified?: boolean;
}

interface RoadmapDoc {
  items: RoadmapItem[];
  notes?: string;
  targetDate?: string;
  mentorId?: string;
  mentorName?: string;
}

const NOTIF_STYLE: Record<NotificationType, { icon: string; iconColor: string; iconBg: string }> = {
  mentor_connected: { icon: "ti-user-check", iconColor: "#16a34a", iconBg: "#dcfce7" },
  review_done: { icon: "ti-map", iconColor: "#2563eb", iconBg: "#eff6ff" },
  resource_completed: { icon: "ti-circle-check", iconColor: "#16a34a", iconBg: "#dcfce7" },
  interview_scheduled: { icon: "ti-video", iconColor: "#0A2540", iconBg: "#fef8e7" },
  interview_rescheduled: { icon: "ti-calendar-event", iconColor: "#d97706", iconBg: "#fef3c7" },
  interview_cancelled: { icon: "ti-calendar-x", iconColor: "#dc2626", iconBg: "#fee2e2" },
  interview_completed: { icon: "ti-circle-check", iconColor: "#16a34a", iconBg: "#dcfce7" },
};

function formatNotifTime(input: AppNotification["createdAt"]): string {
  const date = toDateSafe(input);
  if (!date) return "Just now";
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
}

// ── Constants ─────────────────────────────────────────────────────────────────
const GOAL_EXAMPLES = [
  "Become a Product Manager", "Become a Data Analyst", "Become a UX Designer",
  "Transition to Business Analysis", "Become a Software Engineer", "Move into Marketing",
];

const PRESET_SKILLS = [
  "Java", "Python", "SQL", "Excel", "Figma", "Agile", "Business Analysis",
  "Stakeholder Mgmt", "JIRA", "Tableau", "React", "Data Analysis", "Communication", "Project Mgmt", "HTML / CSS",
];

const vaultIcon: Record<string, string> = { video: "ti-brand-youtube", link: "ti-external-link", pdf: "ti-file-type-pdf", article: "ti-article" };
const vaultIconStyle: Record<string, { background: string; color: string }> = {
  video: { background: "#fef2f2", color: "#ef4444" },
  link: { background: "#eff6ff", color: "#2563eb" },
  pdf: { background: "#fff7ed", color: "#f97316" },
  article: { background: "#dcfce7", color: "#16a34a" },
};

function ini(name: string) {
  return name.split(" ").map(w => w[0]).join("").substring(0, 2).toUpperCase();
}

function Toast({ msg, visible }: { msg: string; visible: boolean }) {
  return (
    <div style={{ position: "fixed", bottom: 18, right: 18, background: "var(--navy)", color: "#fff", padding: "9px 16px", borderRadius: 7, fontSize: 14, fontWeight: 600, display: "flex", alignItems: "center", gap: 7, boxShadow: "var(--sh3)", zIndex: 3000, pointerEvents: "none", transition: "all .22s", opacity: visible ? 1 : 0, transform: visible ? "none" : "translateY(60px)" }}>
      <i className="ti ti-circle-check" style={{ color: "var(--gold)", fontSize: 14 }} />
      {msg}
    </div>
  );
}

interface CourseExamModalProps {
  course: CourseTrack;
  courses: CourseTrack[];
  questions: Question[];
  initialSkills: string[];
  submitting: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    course: CourseTrack;
    goalText: string;
    skillsList: string[];
    answers: Record<string, string | number>;
  }) => Promise<void>;
}

function CourseExamModal({
  course,
  courses,
  questions,
  initialSkills,
  submitting,
  onClose,
  onSubmit,
}: CourseExamModalProps) {
  const [examGoal, setExamGoal] = useState(course.defaultGoal || `Master ${course.title}`);
  const [examSkills, setExamSkills] = useState<Set<string>>(() => {
    const base = new Set(initialSkills);
    if (base.size === 0) {
      course.recommendedSkills.slice(0, 2).forEach((s) => base.add(s));
    }
    return base;
  });
  const [skillInput, setSkillInput] = useState("");
  const [examAnswers, setExamAnswers] = useState<Record<string, string | number>>({});
  const [error, setError] = useState("");

  const courseQuestions = filterQuestionsForInterest(questions, course.id);
  const allAnswered =
    examGoal.trim().length > 0 &&
    courseQuestions.length > 0 &&
    courseQuestions.every((q) => {
      const val = examAnswers[q.id];
      return val !== undefined && val !== "";
    });

  function toggleSkill(skill: string) {
    setExamSkills((prev) => {
      const next = new Set(prev);
      if (next.has(skill)) next.delete(skill);
      else next.add(skill);
      return next;
    });
  }

  function addCustomSkill() {
    const v = skillInput.trim();
    if (!v) return;
    setExamSkills((prev) => new Set(prev).add(v));
    setSkillInput("");
  }

  async function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!examGoal.trim()) {
      setError("Please enter your goal for this course.");
      return;
    }
    if (!allAnswered) {
      setError("Please answer all assessment questions before submitting.");
      return;
    }
    await onSubmit({
      course,
      goalText: examGoal.trim(),
      skillsList: Array.from(examSkills),
      answers: examAnswers,
    });
  }

  return (
    <div onClick={onClose} className="app-modal-backdrop" style={{ zIndex: 250 }}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="app-modal-panel"
        style={{ maxWidth: "min(680px, calc(100vw - 24px))", borderRadius: "var(--r)", border: "1px solid var(--g200)" }}
      >
        <div style={{ background: "var(--navy)", padding: "15px 18px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 17, fontWeight: 700, color: "#fff" }}>Enroll &amp; Assessment: {course.title}</div>
            <div style={{ fontSize: 13, color: "rgba(255,255,255,.68)", marginTop: 2 }}>
              Complete this tailored exam to submit your review to available mentors
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close course exam"
            style={{ background: "rgba(255,255,255,.1)", border: "none", borderRadius: 6, width: 32, height: 32, color: "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
          >
            <i className="ti ti-x" />
          </button>
        </div>

        <form onSubmit={(e) => void handleFormSubmit(e)} style={{ padding: 18 }}>
          <div style={{ background: course.badgeBg, border: `1px solid ${course.badgeColor}33`, borderRadius: "var(--rs)", padding: "11px 13px", marginBottom: 14, display: "flex", alignItems: "center", gap: 10 }}>
            <i className={`ti ${course.icon}`} style={{ fontSize: 20, color: course.badgeColor, flexShrink: 0 }} />
            <div style={{ fontSize: 13, color: "var(--g800)", lineHeight: 1.5 }}>{course.description}</div>
          </div>

          <div style={{ marginBottom: 14 }}>
            <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "var(--g700)", marginBottom: 5 }}>
              Course Goal *
            </label>
            <input
              type="text"
              value={examGoal}
              onChange={(e) => { setExamGoal(e.target.value); setError(""); }}
              placeholder={`e.g. Master ${course.title}`}
              style={{ width: "100%", padding: "8px 12px", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", fontFamily: "'DM Sans',sans-serif", fontSize: 16, color: "var(--g900)", background: "var(--w)", outline: "none" }}
            />
          </div>

          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: "var(--g700)", marginBottom: 6 }}>Relevant Skills</div>
            <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
              <input
                type="text"
                value={skillInput}
                onChange={(e) => setSkillInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustomSkill(); } }}
                placeholder="Add a skill..."
                style={{ flex: 1, padding: "7px 11px", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", fontSize: 16, outline: "none" }}
              />
              <button type="button" onClick={addCustomSkill} style={{ background: "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "7px 12px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>
                + Add
              </button>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {Array.from(new Set([...Array.from(examSkills), ...course.recommendedSkills, ...PRESET_SKILLS.slice(0, 6)])).map((s) => {
                const active = examSkills.has(s);
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => toggleSkill(s)}
                    style={{
                      background: active ? "var(--navy)" : "var(--g100)",
                      color: active ? "var(--gold)" : "var(--g700)",
                      border: `1.5px solid ${active ? "var(--navy)" : "var(--g200)"}`,
                      borderRadius: 16,
                      padding: "4px 10px",
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    {s}{active ? " ✓" : ""}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ fontSize: 14, fontWeight: 700, color: "var(--navy)", marginBottom: 10 }}>
            Assessment Exam ({courseQuestions.length} questions)
          </div>

          {courseQuestions.length === 0 && (
            <div style={{ padding: 20, textAlign: "center", color: "var(--g400)", fontSize: 14, border: "1px dashed var(--g200)", borderRadius: "var(--rs)" }}>
              No assessment questions configured yet.
            </div>
          )}

          {courseQuestions.map((q, qi) => {
            const val = examAnswers[q.id];
            const answered = val !== undefined && val !== "";
            const qTrack = getCourseTrack(q.interest, courses);
            return (
              <div key={q.id} style={{ background: "var(--g50)", border: `1.5px solid ${answered ? "var(--green)" : "var(--g200)"}`, borderRadius: "var(--rs)", padding: 14, marginBottom: 10 }}>
                <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".6px", color: "var(--g400)", marginBottom: 5, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <span>Q{qi + 1}</span>
                  <span style={{ padding: "1px 7px", borderRadius: 4, background: q.type === "mcq" ? "var(--infop)" : "var(--gold-p)", color: q.type === "mcq" ? "var(--info)" : "var(--am)" }}>
                    {q.type === "mcq" ? "Multiple Choice" : "Written"}
                  </span>
                  <span style={{ padding: "1px 7px", borderRadius: 4, background: qTrack.badgeBg, color: qTrack.badgeColor }}>
                    {qTrack.shortLabel}
                  </span>
                  {answered && <span style={{ marginLeft: "auto", color: "var(--green)", fontWeight: 700 }}>Answered ✓</span>}
                </div>
                <div style={{ fontSize: 15, fontWeight: 600, color: "var(--g900)", lineHeight: 1.5, marginBottom: 10 }}>{q.question}</div>
                {q.type === "mcq" && q.choices && (
                  <div className="two-col-grid" style={{ gap: 6 }}>
                    {q.choices.map((ch, ci) => {
                      const chosen = examAnswers[q.id] === ci;
                      return (
                        <div
                          key={ci}
                          onClick={() => { setExamAnswers((p) => ({ ...p, [q.id]: ci })); setError(""); }}
                          style={{
                            display: "flex", alignItems: "center", gap: 8, padding: "8px 10px",
                            border: `1.5px solid ${chosen ? "var(--navy)" : "var(--g200)"}`,
                            borderRadius: "var(--rs)", cursor: "pointer", fontSize: 14,
                            color: chosen ? "var(--navy)" : "var(--g700)",
                            background: chosen ? "var(--infop)" : "var(--w)",
                            fontWeight: chosen ? 700 : 500, userSelect: "none",
                          }}
                        >
                          <span style={{ width: 18, height: 18, borderRadius: 4, background: chosen ? "var(--navy)" : "var(--g200)", color: chosen ? "#fff" : "var(--g600)", fontSize: 12, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                            {String.fromCharCode(65 + ci)}
                          </span>
                          <span>{ch}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
                {q.type === "written" && (
                  <textarea
                    value={typeof val === "string" ? val : ""}
                    onChange={(e) => { setExamAnswers((p) => ({ ...p, [q.id]: e.target.value })); setError(""); }}
                    placeholder="Write your answer here..."
                    style={{ width: "100%", minHeight: 75, padding: "9px 11px", border: `1.5px solid ${answered ? "var(--navy)" : "var(--g200)"}`, borderRadius: "var(--rs)", fontFamily: "'DM Sans',sans-serif", fontSize: 16, color: "var(--g900)", background: "var(--w)", resize: "vertical", outline: "none" }}
                  />
                )}
              </div>
            );
          })}

          {error && (
            <div role="alert" style={{ padding: "8px 12px", background: "#fef2f2", border: "1px solid #fecaca", color: "var(--red)", borderRadius: 6, fontSize: 13, fontWeight: 600, marginBottom: 10 }}>
              {error}
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 10, borderTop: "1px solid var(--g200)", flexWrap: "wrap" }}>
            <button type="button" onClick={onClose} style={{ background: "transparent", color: "var(--g600)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "8px 14px", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !allAnswered}
              style={{ background: allAnswered ? "var(--navy)" : "var(--g300)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "8px 16px", fontSize: 14, fontWeight: 700, cursor: submitting || !allAnswered ? "not-allowed" : "pointer", display: "inline-flex", alignItems: "center", gap: 6 }}
            >
              <i className="ti ti-send" />
              {submitting ? "Submitting…" : "Submit Exam to Mentors"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function LearnerDashboard() {
  const today = useToday();
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();

  const [learnerDoc, setLearnerDoc] = useState<LearnerDoc | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [courses, setCourses] = useState<CourseTrack[]>(COURSE_TRACKS);
  const [vaultCourses, setVaultCourses] = useState<CourseVaultItem[]>([]);
  const [courseMentors, setCourseMentors] = useState<PublicMentorSummary[]>([]);
  const [roadmap, setRoadmap] = useState<RoadmapDoc | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [interviews, setInterviews] = useState<Interview[]>([]);
  const [now, setNow] = useState<Date>(() => new Date());
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [dataLoading, setDataLoading] = useState(true);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());

  const [screen, setScreen] = useState<"onboarding" | "waiting" | "app">("onboarding");
  const [obStep, setObStep] = useState(1);
  const [selectedInterest, setSelectedInterest] = useState<CourseInterest | null>(null);
  const [goal, setGoal] = useState("");
  const [skills, setSkills] = useState<Set<string>>(new Set());
  const [skillInput, setSkillInput] = useState("");
  const [answers, setAnswers] = useState<Record<string, string | number>>({});
  const [submitting, setSubmitting] = useState(false);

  const [activeTab, setActiveTab] = useState<"home" | "roadmap" | "courses" | "mentor" | "notifs">("home");
  const [enrollCourseTarget, setEnrollCourseTarget] = useState<CourseTrack | null>(null);
  const [enrollingCourse, setEnrollingCourse] = useState(false);
  const [roadmapItems, setRoadmapItems] = useState<RoadmapItem[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const burgerRef = useRef<HTMLButtonElement>(null);

  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    requestAnimationFrame(() => burgerRef.current?.focus());
  }, []);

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

  const [toastMsg, setToastMsg] = useState("");
  const [toastVisible, setToastVisible] = useState(false);

  const [viewerLoading, setViewerLoading] = useState(false);
  const [viewerPreview, setViewerPreview] = useState<ResourcePreviewResult | null>(null);
  const [viewerError, setViewerError] = useState("");

  async function openResourcePreview(target: ResourcePreviewTarget) {
    setViewerError("");
    setViewerPreview(null);
    setViewerLoading(true);
    try {
      const res = await loadResourcePreview(target);
      setViewerPreview(res);
    } catch (err) {
      console.error(err);
      setViewerError(err instanceof Error ? err.message : "Could not load resource.");
    }
    setViewerLoading(false);
  }

  function closeResourcePreview() {
    setViewerLoading(false);
    setViewerPreview(null);
    setViewerError("");
  }

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setToastVisible(true);
    setTimeout(() => setToastVisible(false), 3000);
  };

  const loadData = useCallback(async () => {
    if (!user) return;
    setDataLoading(true);
    try {
      const [learnerSnap, questionsSnap, vaultSnap, mentorsSnap, coursesSnap] = await Promise.all([
        getDoc(doc(db, "learners", user.uid)),
        getDocs(query(collection(db, "questions"), orderBy("order"))),
        getDocs(collection(db, "vault")),
        getDocs(collection(db, "mentors")),
        getDocs(collection(db, "courses")),
      ]);

      const loadedCourses = coursesSnap.empty
        ? COURSE_TRACKS
        : coursesSnap.docs
            .map((d) => normalizeCourseDoc(d.id, d.data() as Record<string, unknown>))
            .filter((c) => c.active !== false)
            .sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.title.localeCompare(b.title));
      setCourses(loadedCourses);

      const ld = learnerSnap.exists() ? (learnerSnap.data() as LearnerDoc) : null;
      setLearnerDoc(ld);
      if (ld?.goal) setGoal(ld.goal);
      if (ld?.interest) {
        setSelectedInterest(normalizeInterest(ld.interest));
      } else if (ld?.goal) {
        const inferred = resolveCourseInterest(null, ld.goal, loadedCourses);
        if (inferred !== "general") setSelectedInterest(inferred);
      }
      if (ld?.skills) setSkills(new Set(ld.skills));
      setQuestions(
        questionsSnap.docs.map((d) => {
          const raw = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            type: raw.type === "mcq" ? "mcq" : "written",
            question: String(raw.question ?? raw.text ?? ""),
            interest: typeof raw.interest === "string" ? raw.interest : "general",
            choices: Array.isArray(raw.choices) ? (raw.choices as string[]) : undefined,
            order: typeof raw.order === "number" ? raw.order : 999,
          };
        })
      );
      setVaultCourses(
        vaultSnap.docs
          .map((d) => {
            const raw = d.data() as Record<string, unknown>;
            const rawType = raw.type ?? raw.contentType ?? "link";
            return {
              id: d.id,
              type: String(rawType),
              title: String(raw.title ?? ""),
              meta: typeof raw.meta === "string" ? raw.meta : undefined,
              url: typeof raw.url === "string" ? raw.url : undefined,
              active: typeof raw.active === "boolean" ? raw.active : raw.status !== "inactive",
              status: typeof raw.status === "string" ? raw.status : undefined,
            };
          })
          .filter((v) => v.active !== false && v.status !== "inactive")
      );
      setCourseMentors(
        mentorsSnap.docs
          .map((d) => {
            const raw = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              expertise: typeof raw.expertise === "string" ? raw.expertise : undefined,
              status: typeof raw.status === "string" ? raw.status : undefined,
            };
          })
          .filter((m) => m.status !== "inactive")
      );

      if (!ld || !ld.onboardingComplete) {
        setScreen("onboarding");
      } else if (!ld.mentorId) {
        setScreen("waiting");
      } else {
        setScreen("app");
        const rmSnap = await getDoc(doc(db, "roadmaps", user.uid));
        if (rmSnap.exists()) {
          const rm = rmSnap.data() as RoadmapDoc;
          setRoadmap(rm);
          setRoadmapItems(rm.items ?? []);
        }
      }
    } catch (e) { console.error(e); }
    setDataLoading(false);
  }, [user]);

  useEffect(() => { if (!authLoading && user) loadData(); }, [authLoading, user, loadData]);
  useEffect(() => { if (!authLoading && (!user || user.role !== "learner")) router.replace("/login/"); }, [authLoading, user, router]);

  useEffect(() => {
    if (authLoading || !user || user.role !== "learner") return;

    const notifsQ = query(collection(db, "notifications"), where("userId", "==", user.uid));
    const unsubNotifs = onSnapshot(
      notifsQ,
      (snap) => {
        const items = snap.docs.map((d) => ({ id: d.id, ...d.data() } as AppNotification));
        items.sort((a, b) => (toDateSafe(b.createdAt)?.getTime() ?? 0) - (toDateSafe(a.createdAt)?.getTime() ?? 0));
        setNotifications(items);
      },
      (err) => { console.error(err); }
    );

    const interviewsQ = query(collection(db, "interviews"), where("learnerId", "==", user.uid));
    const unsubInterviews = onSnapshot(
      interviewsQ,
      (snap) => {
        const items = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Interview));
        items.sort((a, b) => {
          const aActive = a.status === "scheduled" || a.status === "rescheduled" ? 0 : 1;
          const bActive = b.status === "scheduled" || b.status === "rescheduled" ? 0 : 1;
          if (aActive !== bActive) return aActive - bActive;
          return (toDateSafe(b.scheduledAt)?.getTime() ?? 0) - (toDateSafe(a.scheduledAt)?.getTime() ?? 0);
        });
        setInterviews(items);
      },
      (err) => { console.error(err); }
    );

    const learnerRef = doc(db, "learners", user.uid);
    const unsubLearner = onSnapshot(
      learnerRef,
      (snap) => {
        if (!snap.exists()) return;
        const ld = snap.data() as LearnerDoc;
        setLearnerDoc(ld);
        if (ld.onboardingComplete) {
          setScreen(ld.mentorId ? "app" : "waiting");
        }
      },
      (err) => { console.error(err); }
    );

    const roadmapRef = doc(db, "roadmaps", user.uid);
    const unsubRoadmap = onSnapshot(
      roadmapRef,
      (snap) => {
        if (!snap.exists()) {
          setRoadmap(null);
          setRoadmapItems([]);
          return;
        }
        const rm = snap.data() as RoadmapDoc;
        setRoadmap(rm);
        setRoadmapItems(rm.items ?? []);
      },
      (err) => { console.error(err); }
    );

    return () => {
      unsubNotifs();
      unsubInterviews();
      unsubLearner();
      unsubRoadmap();
    };
  }, [authLoading, user]);

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, 30_000);
    return () => clearInterval(timer);
  }, []);

  if (authLoading || !user || user.role !== "learner") return null;
  if (dataLoading) return (
    <div style={{ minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--g50)" }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ width: 32, height: 32, border: "3px solid var(--g200)", borderTopColor: "var(--navy)", borderRadius: "50%", animation: "spin 0.8s linear infinite", margin: "0 auto 12px" }} />
        <p style={{ fontSize: 15, color: "var(--g400)" }}>Loading…</p>
      </div>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );

  const fullName = learnerDoc ? `${learnerDoc.firstName} ${learnerDoc.lastName}` : (user.displayName ?? "Learner");
  const firstName = learnerDoc?.firstName ?? (user.displayName?.split(" ")[0] ?? "Learner");

  const activeInterest = resolveCourseInterest(selectedInterest, goal, courses);
  const activeCourse = getCourseTrack(activeInterest, courses);
  const tailoredQuestions = filterQuestionsForInterest(questions, activeInterest);

  // Onboarding
  function toggleSkill(s: string) { const n = new Set(skills); n.has(s) ? n.delete(s) : n.add(s); setSkills(n); }
  function addSkillManual() { const v = skillInput.trim(); if (!v) return; const n = new Set(skills); n.add(v); setSkills(n); setSkillInput(""); }
  function setAnswer(qId: string, v: string | number) { setAnswers(p => ({ ...p, [qId]: v })); }
  function canAdvanceOb() {
    if (obStep === 1) return goal.trim().length > 0;
    if (obStep === 2) return skills.size > 0;
    if (obStep === 3) return tailoredQuestions.length > 0 && tailoredQuestions.every(q => answers[q.id] !== undefined && answers[q.id] !== "");
    return true;
  }
  async function submitCourseEnrollment(payload: {
    course: CourseTrack;
    goalText: string;
    skillsList: string[];
    answers: Record<string, string | number>;
  }) {
    if (!user || enrollingCourse) return;
    setEnrollingCourse(true);
    try {
      const courseQuestions = filterQuestionsForInterest(questions, payload.course.id);
      const prevInterest = learnerDoc?.interest ? normalizeInterest(learnerDoc.interest) : null;
      const prevCompletedSet = new Set(learnerDoc?.completedCourses ?? []);
      if (prevInterest && prevInterest !== "general" && (learnerDoc?.status === "completed" || progressPct === 100)) {
        prevCompletedSet.add(prevInterest);
      }
      const nextHistory: CourseHistoryEntry[] = [...(learnerDoc?.courseHistory ?? [])];
      if (prevInterest && prevInterest !== "general" && learnerDoc?.courseTitle) {
        nextHistory.push({
          interest: prevInterest,
          courseTitle: learnerDoc.courseTitle,
          goal: learnerDoc.goal ?? "",
          progress: learnerDoc.progress ?? progressPct,
          status: learnerDoc.status ?? "roadmap",
          ...(learnerDoc.mentorName ? { mentorName: learnerDoc.mentorName } : {}),
        });
      }

      await setDoc(
        doc(db, "learners", user.uid),
        {
          firstName: learnerDoc?.firstName ?? firstName,
          lastName: learnerDoc?.lastName ?? "",
          username: learnerDoc?.username ?? user.email?.split("@")[0] ?? "",
          email: learnerDoc?.email ?? user.email ?? "",
          goal: payload.goalText,
          interest: payload.course.id,
          courseTitle: payload.course.title,
          skills: payload.skillsList,
          mentorId: null,
          mentorName: null,
          mentorExpertise: null,
          mentorFeedback: null,
          status: "awaiting-mentor",
          progress: 0,
          currentItem: "",
          onboardingComplete: true,
          assessmentSubmitted: true,
          submittedAt: serverTimestamp(),
          completedCourses: Array.from(prevCompletedSet),
          courseHistory: nextHistory,
          assessmentAnswers: courseQuestions.map((q) => ({
            questionId: q.id,
            type: q.type,
            question: q.question,
            interest: normalizeInterest(q.interest),
            answer: payload.answers[q.id] ?? "",
          })),
        },
        { merge: true }
      );

      setSelectedInterest(payload.course.id);
      setGoal(payload.goalText);
      setSkills(new Set(payload.skillsList));
      setEnrollCourseTarget(null);
      setScreen("waiting");
      showToast(`Enrolled in ${payload.course.title}! Sent assessment to mentors.`);
    } catch (e) {
      console.error(e);
      showToast("Could not submit enrollment assessment. Please try again.");
    } finally {
      setEnrollingCourse(false);
    }
  }
  async function submitOnboarding() {
    if (submitting) return;
    setSubmitting(true);
    try {
      await setDoc(doc(db, "learners", user!.uid), {
        firstName: learnerDoc?.firstName ?? firstName,
        lastName: learnerDoc?.lastName ?? "",
        username: learnerDoc?.username ?? user!.email?.split("@")[0] ?? "",
        email: learnerDoc?.email ?? user!.email ?? "",
        goal,
        interest: activeInterest,
        courseTitle: activeCourse.title,
        skills: Array.from(skills),
        onboardingComplete: true, assessmentSubmitted: true, status: "awaiting-mentor", progress: 0,
        submittedAt: serverTimestamp(),
        assessmentAnswers: tailoredQuestions.map(q => ({
          questionId: q.id,
          type: q.type,
          question: q.question,
          interest: normalizeInterest(q.interest),
          answer: answers[q.id] ?? "",
        })),
      }, { merge: true });
      setScreen("waiting");
    } catch (e) { console.error(e); showToast("Could not submit. Please try again."); }
    setSubmitting(false);
  }

  // Roadmap
  const isAwaitingNewRoadmap =
    learnerDoc?.status === "awaiting-mentor" ||
    learnerDoc?.status === "awaiting-feedback" ||
    learnerDoc?.status === "awaiting-interview";
  const effectiveRoadmapItems = isAwaitingNewRoadmap ? [] : roadmapItems;
  const doneCount = effectiveRoadmapItems.filter(i => i.status === "done").length;
  const inprogCount = effectiveRoadmapItems.filter(i => i.status === "inprog").length;
  const todoCount = effectiveRoadmapItems.filter(i => !i.status || i.status === "todo").length;
  const totalItems = effectiveRoadmapItems.length;
  const progressPct = totalItems > 0 ? Math.round((doneCount / totalItems) * 100) : 0;
  const upNext = effectiveRoadmapItems.find(i => i.status === "inprog") ?? effectiveRoadmapItems.find(i => !i.status || i.status === "todo");
  const unreadCount = notifications.filter(n => !n.read).length;
  const upcomingInterviews = interviews.filter(iv => iv.status === "scheduled" || iv.status === "rescheduled");
  const activeInterview = upcomingInterviews[0] ?? null;
  const visibleInterviews = upcomingInterviews.length > 0 ? upcomingInterviews : (interviews[0] ? [interviews[0]] : []);

  async function markNotificationRead(id: string) {
    try {
      await updateDoc(doc(db, "notifications", id), { read: true });
    } catch (e) {
      console.error(e);
    }
  }

  async function markAllRead() {
    const unread = notifications.filter(n => !n.read);
    if (unread.length === 0) return;
    try {
      await Promise.all(unread.map(n => updateDoc(doc(db, "notifications", n.id), { read: true })));
    } catch (e) {
      console.error(e);
    }
  }

  function openNotificationsPanel() {
    setActiveTab("notifs");
    void markAllRead();
  }

  async function confirmAttendance(interviewId: string) {
    setConfirmingId(interviewId);
    try {
      await updateDoc(doc(db, "interviews", interviewId), {
        learnerConfirmed: true,
        learnerConfirmedAt: serverTimestamp(),
      });
      showToast("Attendance confirmed!");
    } catch (e) {
      console.error(e);
      showToast("Could not confirm attendance. Please try again.");
    }
    setConfirmingId(null);
  }

  function updateItemStatus(itemId: string, status: "todo" | "inprog" | "done") {
    if (!user) return;
    const uid = user.uid;
    const learnerFullName =
      learnerDoc ? `${learnerDoc.firstName} ${learnerDoc.lastName}`.trim() : (user.displayName ?? "Learner");
    const prev = roadmapItems;
    setRoadmapItems(curr => curr.map(i => i.id === itemId ? { ...i, status } : i));
    saveChainRef.current = saveChainRef.current.then(async () => {
      try {
        const result = await runTransaction(db, async (tx) => {
          const rmRef = doc(db, "roadmaps", uid);
          const rmSnap = await tx.get(rmRef);
          const rmData = rmSnap.exists() ? (rmSnap.data() as Record<string, unknown>) : {};
          const serverItems: RoadmapItem[] = Array.isArray(rmData.items)
            ? (rmData.items as RoadmapItem[])
            : prev;
          const prevItem = serverItems.find(i => i.id === itemId);
          const targetMentorId =
            prevItem?.addedByMentorId ||
            (typeof rmData.mentorId === "string" ? rmData.mentorId : undefined) ||
            learnerDoc?.mentorId;
          const shouldNotify =
            status === "done" &&
            prevItem?.status !== "done" &&
            !prevItem?.completedNotified &&
            Boolean(targetMentorId);

          const nextItems = serverItems.map(i =>
            i.id === itemId
              ? {
                  ...i,
                  status,
                  ...(shouldNotify ? { completedNotified: true } : {}),
                }
              : i
          );
          const newPct = nextItems.length
            ? Math.round((nextItems.filter(i => i.status === "done").length / nextItems.length) * 100)
            : 0;
          const nextStatus = newPct === 100 && nextItems.length > 0 ? "completed" : "roadmap";
          const nextCurrent = nextItems.find(i => i.status === "inprog")?.title
            ?? nextItems.find(i => !i.status || i.status === "todo")?.title
            ?? "";

          tx.update(rmRef, { items: nextItems });
          tx.update(doc(db, "learners", uid), {
            status: nextStatus,
            progress: newPct,
            currentItem: nextCurrent,
          });

          if (shouldNotify && targetMentorId) {
            tx.set(
              doc(collection(db, "notifications")),
              buildNotificationPayload({
                userId: targetMentorId,
                fromId: uid,
                type: "resource_completed",
                title: "Resource completed",
                message: `${learnerFullName} completed "${prevItem?.title ?? "a roadmap resource"}"`,
                refType: "roadmap",
                refId: uid,
              })
            );
          }

          return { nextItems, newPct, nextStatus };
        });

        setRoadmapItems(result.nextItems);
        setLearnerDoc((l) => l ? {
          ...l,
          status: result.nextStatus,
          progress: result.newPct,
        } : l);
        showToast(result.newPct === 100 ? "All roadmap items completed!" : "Progress updated!");
      } catch (e) {
        console.error(e);
        setRoadmapItems(prev);
        showToast("Could not save progress. Please try again.");
      }
    });
  }

  async function handleSignOut() { await signOut(auth); router.push("/login/"); }

  const STEPS_LABEL = ["Courses & Goal", "Your Skills", "Assessment"];
  const NAV: { section: string; items: { label: string; tab: "home" | "roadmap" | "courses" | "mentor" | "notifs"; icon: string; badge?: number }[] }[] = [
    { section: "MY JOURNEY", items: [
      { label: "Dashboard", tab: "home", icon: "ti-layout-dashboard" },
      { label: "My Roadmap", tab: "roadmap", icon: "ti-map" },
      { label: "Available Courses", tab: "courses", icon: "ti-books" },
    ] },
    { section: "CONNECT", items: [{ label: "My Mentor", tab: "mentor", icon: "ti-user-star" }, { label: "Notifications", tab: "notifs", icon: "ti-bell", badge: unreadCount }] },
  ];

  // ── ONBOARDING ────────────────────────────────────────────────────────────
  if (screen === "onboarding") return (
    <div style={{ minHeight: "100dvh", background: "var(--g50)", display: "flex", flexDirection: "column" }}>
      <div style={{ background: "var(--navy)", minHeight: 54, display: "flex", alignItems: "center", padding: "8px 16px", justifyContent: "space-between", gap: 10, flexWrap: "wrap", flexShrink: 0, paddingTop: "max(8px, env(safe-area-inset-top))" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
          <div style={{ width: 28, height: 28, background: "var(--gold)", borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Playfair Display',serif", fontSize: 14, fontWeight: 700, color: "var(--navy)" }}>M</div>
          <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 16, fontWeight: 700, color: "#fff" }}>MentorPath</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ fontSize: 14, color: "rgba(255,255,255,.7)" }}>Step <b style={{ color: "var(--gold)" }}>{obStep}</b> of 3</div>
          <button
            type="button"
            onClick={handleSignOut}
            aria-label="Sign out"
            title="Sign out"
            style={{ background: "rgba(255,255,255,.1)", border: "1px solid rgba(255,255,255,.2)", borderRadius: 7, color: "#fff", cursor: "pointer", fontSize: 13, fontWeight: 600, padding: "6px 11px", display: "inline-flex", alignItems: "center", gap: 5 }}
          >
            <i className="ti ti-logout" style={{ fontSize: 15 }} />
            Sign out
          </button>
        </div>
      </div>

      <div style={{ background: "var(--w)", borderBottom: "1px solid var(--g200)", minHeight: 60, display: "flex", alignItems: "center", justifyContent: "center", gap: 0, flexShrink: 0, overflowX: "auto", padding: "6px 12px" }}>
        {STEPS_LABEL.map((label, idx) => {
          const sn = idx + 1; const isA = obStep === sn; const isD = obStep > sn;
          return (
            <div key={label} style={{ display: "flex", alignItems: "center" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                <div style={{ width: 26, height: 26, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, border: `2px solid ${isA ? "var(--navy)" : isD ? "var(--gold)" : "var(--g200)"}`, background: isA ? "var(--navy)" : isD ? "var(--gold)" : "var(--w)", color: isA ? "#fff" : isD ? "var(--navy)" : "var(--g400)" }}>
                  {isD ? <i className="ti ti-check" style={{ fontSize: 11 }} /> : sn}
                </div>
                <div style={{ fontSize: 13, fontWeight: isA ? 700 : 600, color: isA ? "var(--navy)" : isD ? "var(--gold-d)" : "var(--g400)", whiteSpace: "nowrap" }}>{label}</div>
              </div>
              {idx < 2 && <div style={{ width: 44, height: 2, background: isD ? "var(--gold)" : "var(--g200)", margin: "0 4px" }} />}
            </div>
          );
        })}
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: "22px 28px" }}>
        {obStep === 1 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {/* Available Courses Catalog (shown immediately on first login) */}
            <div style={{ background: "var(--w)", border: "1.5px solid var(--g200)", borderRadius: "var(--r)", padding: "20px 22px", boxShadow: "var(--sh1)" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
                <div>
                  <div style={{ fontSize: 19, fontWeight: 700, color: "var(--navy)" }}>All Available Courses &amp; Career Tracks</div>
                  <div style={{ fontSize: 14, color: "var(--g500)", marginTop: 2 }}>
                    Explore all {courses.length} mentored courses first — selecting a track personalizes your assessment in Step 3.
                  </div>
                </div>
                <span style={{ background: "var(--gold-p)", color: "var(--navy)", padding: "4px 10px", borderRadius: 20, fontSize: 13, fontWeight: 700 }}>
                  {courses.length} Courses · {vaultCourses.length} Vault Modules
                </span>
              </div>

              <div className="two-col-grid" style={{ gap: 10, marginBottom: 16 }}>
                {courses.map((track) => {
                  const isSelected = activeInterest === track.id && goal.trim().length > 0;
                  const matchingMentors = courseMentors.filter((m) =>
                    track.keywords.some((kw) => (m.expertise ?? "").toLowerCase().includes(kw))
                  ).length;
                  const matchingVault = vaultCourses.filter((v) =>
                    track.keywords.some((kw) => v.title.toLowerCase().includes(kw))
                  ).length;
                  return (
                    <div
                      key={track.id}
                      onClick={() => {
                        setSelectedInterest(track.id);
                        setGoal(track.defaultGoal);
                      }}
                      style={{
                        border: `1.5px solid ${isSelected ? "var(--navy)" : "var(--g200)"}`,
                        background: isSelected ? "rgba(10,37,64,.04)" : "var(--g50)",
                        borderRadius: "var(--rs)",
                        padding: "13px 14px",
                        cursor: "pointer",
                        transition: "all .15s",
                        display: "flex",
                        flexDirection: "column",
                        gap: 7,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
                          <div style={{ width: 34, height: 34, borderRadius: 8, background: track.badgeBg, color: track.badgeColor, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, flexShrink: 0 }}>
                            <i className={`ti ${track.icon}`} />
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 15, fontWeight: 700, color: "var(--navy)" }}>{track.title}</div>
                            <div style={{ fontSize: 12, color: "var(--g500)" }}>{track.defaultGoal}</div>
                          </div>
                        </div>
                        {isSelected ? (
                          <span style={{ background: "var(--navy)", color: "var(--gold)", padding: "2px 8px", borderRadius: 12, fontSize: 12, fontWeight: 700, flexShrink: 0 }}>
                            Selected ✓
                          </span>
                        ) : (
                          <span style={{ background: "var(--w)", border: "1px solid var(--g200)", color: "var(--g500)", padding: "2px 8px", borderRadius: 12, fontSize: 12, fontWeight: 600, flexShrink: 0 }}>
                            {track.duration}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 13, color: "var(--g600)", lineHeight: 1.5 }}>{track.description}</div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                        {track.topics.map((topic) => (
                          <span key={topic} style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: 5, padding: "2px 7px", fontSize: 12, color: "var(--g600)", fontWeight: 500 }}>
                            {topic}
                          </span>
                        ))}
                      </div>
                      <div style={{ display: "flex", gap: 12, fontSize: 12, color: "var(--g500)", marginTop: "auto", paddingTop: 4 }}>
                        <span><i className="ti ti-user-star" style={{ marginRight: 3, color: "var(--navy)" }} />{matchingMentors || 1}+ mentor{(matchingMentors || 1) !== 1 ? "s" : ""}</span>
                        {matchingVault > 0 && <span><i className="ti ti-book" style={{ marginRight: 3, color: "var(--gold-d)" }} />{matchingVault} vault resource{matchingVault !== 1 ? "s" : ""}</span>}
                        <span style={{ marginLeft: "auto", color: track.badgeColor, fontWeight: 700 }}>{track.level}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {vaultCourses.length > 0 && (
                <div style={{ borderTop: "1px solid var(--g200)", paddingTop: 14 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".5px", color: "var(--g500)", marginBottom: 8 }}>
                    All Available Learning Modules in Vault ({vaultCourses.length})
                  </div>
                  <div className="two-col-grid" style={{ gap: 8 }}>
                    {vaultCourses.map((vc) => {
                      const ic = vaultIconStyle[vc.type] ?? vaultIconStyle.link;
                      return (
                        <div key={vc.id} style={{ display: "flex", alignItems: "center", gap: 9, background: "var(--w)", border: "1px solid var(--g200)", borderRadius: 6, padding: "8px 10px" }}>
                          <div style={{ width: 28, height: 28, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, flexShrink: 0, ...ic }}>
                            <i className={`ti ${vaultIcon[vc.type] ?? "ti-file"}`} />
                          </div>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: 13, fontWeight: 600, color: "var(--g900)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{vc.title}</div>
                            <div style={{ fontSize: 12, color: "var(--g400)" }}>{vc.type.toUpperCase()}{vc.meta ? ` · ${vc.meta}` : ""}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Career goal confirmation / custom input */}
            <div style={{ background: "var(--w)", border: "1.5px solid var(--g200)", borderRadius: "var(--r)", padding: "20px 22px", boxShadow: "var(--sh1)" }}>
              <div style={{ fontSize: 18, fontWeight: 700, color: "var(--navy)", marginBottom: 4 }}>What&apos;s your career goal?</div>
              <div style={{ fontSize: 14, color: "var(--g500)", marginBottom: 14, lineHeight: 1.6 }}>Select one of the courses above or customize your exact goal below.</div>
              <div style={{ fontSize: 13, fontWeight: 700, color: "var(--g400)", marginBottom: 8, textTransform: "uppercase", letterSpacing: ".5px" }}>Quick select</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginBottom: 14 }}>
                {GOAL_EXAMPLES.map(g => (
                  <div
                    key={g}
                    onClick={() => {
                      setGoal(g);
                      setSelectedInterest(resolveCourseInterest(null, g, courses));
                    }}
                    style={{ background: goal === g ? "var(--gold-p)" : "var(--g100)", border: `1.5px solid ${goal === g ? "var(--gold)" : "var(--g200)"}`, borderRadius: 20, padding: "5px 13px", fontSize: 14, color: goal === g ? "var(--navy)" : "var(--g600)", cursor: "pointer", fontWeight: goal === g ? 600 : 500 }}
                  >
                    {g}
                  </div>
                ))}
              </div>
              <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "var(--g700)", marginBottom: 6 }}>Your Goal *</label>
              <textarea
                value={goal}
                onChange={e => {
                  const val = e.target.value;
                  setGoal(val);
                  if (!selectedInterest) {
                    const inferred = resolveCourseInterest(null, val, courses);
                    if (inferred !== "general") setSelectedInterest(inferred);
                  }
                }}
                placeholder="e.g. I want to become a Product Manager at a tech company within 12 months..."
                style={{ width: "100%", minHeight: 86, padding: "12px 13px", border: `1.5px solid ${goal.trim() ? "var(--navy)" : "var(--g200)"}`, borderRadius: "var(--rs)", fontFamily: "'DM Sans',sans-serif", fontSize: 16, color: "var(--g900)", resize: "none", outline: "none", lineHeight: 1.6 }}
              />
              <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 6, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><i className="ti ti-lock" style={{ fontSize: 11 }} />Only visible to you and your assigned mentor</span>
                {goal.trim() && (
                  <span style={{ marginLeft: "auto", fontWeight: 700, color: activeCourse.badgeColor }}>
                    Assessment track: {activeCourse.title}
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {obStep === 2 && (
          <div>
            <div style={{ fontSize: 19, fontWeight: 700, color: "var(--navy)", marginBottom: 6 }}>What skills do you already have?</div>
            <div style={{ fontSize: 14, color: "var(--g500)", marginBottom: 16, lineHeight: 1.6 }}>This helps your mentor understand your starting point for <b>{activeCourse.title}</b> and build the right roadmap.</div>
            <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
              <input value={skillInput} onChange={e => setSkillInput(e.target.value)} onKeyDown={e => { if (e.key === "Enter") addSkillManual(); }} placeholder="Type a skill and press Enter or Add..." style={{ flex: 1, padding: "9px 13px", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", fontFamily: "'DM Sans',sans-serif", fontSize: 16, color: "var(--g900)", outline: "none" }} onFocus={e => (e.target.style.borderColor = "var(--navy)")} onBlur={e => (e.target.style.borderColor = "var(--g200)")} />
              <button onClick={addSkillManual} style={{ padding: "9px 14px", background: "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", fontFamily: "'DM Sans',sans-serif", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 5 }}><i className="ti ti-plus" />Add</button>
            </div>
            <div style={{ fontSize: 13, fontWeight: 700, color: "var(--g700)", marginBottom: 6 }}>Your skills <span style={{ color: "var(--g400)", fontWeight: 400 }}>({skills.size} added)</span></div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, minHeight: 40, padding: "10px 12px", background: "var(--w)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", marginBottom: 14, alignContent: "flex-start" }}>
              {skills.size === 0 && <span style={{ fontSize: 14, color: "var(--g300)" }}>No skills added yet</span>}
              {Array.from(skills).map(s => (
                <div key={s} style={{ display: "inline-flex", alignItems: "center", gap: 5, background: "var(--navy)", color: "var(--gold)", padding: "4px 10px", borderRadius: 20, fontSize: 14, fontWeight: 600 }}>
                  {s}<button onClick={() => toggleSkill(s)} style={{ background: "none", border: "none", color: "rgba(255,255,255,.5)", cursor: "pointer", fontSize: 15, padding: 0, lineHeight: 1 }}>×</button>
                </div>
              ))}
            </div>
            {activeInterest !== "general" && activeCourse.recommendedSkills.length > 0 && (
              <>
                <div style={{ fontSize: 13, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".6px", color: activeCourse.badgeColor, marginBottom: 8 }}>
                  Recommended for {activeCourse.shortLabel}
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 14 }}>
                  {activeCourse.recommendedSkills.map(s => (
                    <div key={s} onClick={() => toggleSkill(s)} style={{ background: skills.has(s) ? "var(--navy)" : activeCourse.badgeBg, border: `1.5px solid ${skills.has(s) ? "var(--navy)" : activeCourse.badgeColor}`, borderRadius: 20, padding: "5px 12px", fontSize: 14, color: skills.has(s) ? "var(--gold)" : activeCourse.badgeColor, cursor: "pointer", fontWeight: 600 }}>
                      {s}
                    </div>
                  ))}
                </div>
              </>
            )}
            <div style={{ fontSize: 13, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".6px", color: "var(--g400)", marginBottom: 8 }}>Common skills — click to add</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {PRESET_SKILLS.map(s => (
                <div key={s} onClick={() => toggleSkill(s)} style={{ background: skills.has(s) ? "var(--navy)" : "var(--g100)", border: `1.5px solid ${skills.has(s) ? "var(--navy)" : "var(--g200)"}`, borderRadius: 20, padding: "5px 12px", fontSize: 14, color: skills.has(s) ? "var(--gold)" : "var(--g600)", cursor: "pointer", fontWeight: skills.has(s) ? 600 : 500 }}>
                  {s}
                </div>
              ))}
            </div>
          </div>
        )}

        {obStep === 3 && (
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
              <div>
                <div style={{ fontSize: 19, fontWeight: 700, color: "var(--navy)" }}>Assessment</div>
                <div style={{ fontSize: 14, color: "var(--g500)", marginTop: 2, lineHeight: 1.6 }}>Answer honestly — your mentor uses these to tailor your roadmap.</div>
              </div>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 12px", borderRadius: 20, background: activeCourse.badgeBg, color: activeCourse.badgeColor, fontSize: 13, fontWeight: 700 }}>
                <i className={`ti ${activeCourse.icon}`} style={{ fontSize: 14 }} />
                Tailored for {activeCourse.title} ({tailoredQuestions.length} questions)
              </span>
            </div>
            {tailoredQuestions.length === 0 && (
              <div style={{ background: "var(--w)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: 24, textAlign: "center", color: "var(--g400)", fontSize: 15 }}>
                No assessment questions configured yet.
              </div>
            )}
            {tailoredQuestions.map((q, qi) => {
              const answered = answers[q.id] !== undefined && answers[q.id] !== "";
              const qTrack = getCourseTrack(q.interest, courses);
              return (
                <div key={q.id} style={{ background: "var(--w)", border: `1.5px solid ${answered ? "var(--green)" : "var(--g200)"}`, borderRadius: "var(--rs)", padding: 16, marginBottom: 12, boxShadow: "var(--sh1)" }}>
                  <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".7px", color: "var(--g400)", marginBottom: 5, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    Q{qi + 1}
                    <span style={{ padding: "1px 7px", borderRadius: 4, fontSize: 12, fontWeight: 700, background: q.type === "mcq" ? "var(--infop)" : "var(--gold-p)", color: q.type === "mcq" ? "var(--info)" : "var(--am)" }}>{q.type === "mcq" ? "Multiple Choice" : "Written"}</span>
                    <span style={{ padding: "1px 7px", borderRadius: 4, fontSize: 12, fontWeight: 700, background: qTrack.badgeBg, color: qTrack.badgeColor }}>{qTrack.shortLabel}</span>
                    {answered && <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 13, fontWeight: 700, color: "var(--green)", marginLeft: "auto" }}><i className="ti ti-check" />Answered</span>}
                  </div>
                  <div style={{ fontSize: 15, fontWeight: 600, color: "var(--g900)", lineHeight: 1.5, marginBottom: 12 }}>{q.question}</div>
                  {q.type === "mcq" && q.choices && (
                    <div className="two-col-grid" style={{ gap: 6 }}>
                      {q.choices.map((ch, ci) => {
                        const chosen = answers[q.id] === ci;
                        return (
                          <div key={ci} onClick={() => setAnswer(q.id, ci)} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 11px", border: `1.5px solid ${chosen ? "var(--navy)" : "var(--g200)"}`, borderRadius: "var(--rs)", cursor: "pointer", fontSize: 15, color: chosen ? "var(--navy)" : "var(--g700)", background: chosen ? "var(--infop)" : "transparent", fontWeight: chosen ? 700 : 500, userSelect: "none" }}>
                            <div style={{ width: 14, height: 14, border: `2px solid ${chosen ? "var(--navy)" : "var(--g300)"}`, borderRadius: "50%", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: chosen ? "var(--navy)" : "transparent" }}>
                              {chosen && <span style={{ width: 5, height: 5, borderRadius: "50%", background: "#fff", display: "block" }} />}
                            </div>
                            <div style={{ width: 18, height: 18, borderRadius: 4, background: chosen ? "var(--navy)" : "var(--g200)", color: chosen ? "#fff" : "var(--g600)", fontSize: 12, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                              {String.fromCharCode(65 + ci)}
                            </div>
                            {ch}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {q.type === "written" && (
                    <textarea value={(answers[q.id] as string) ?? ""} onChange={e => setAnswer(q.id, e.target.value)} placeholder="Write your answer here..." style={{ width: "100%", minHeight: 80, padding: "10px 12px", border: `1.5px solid ${answered ? "var(--navy)" : "var(--g200)"}`, borderRadius: "var(--rs)", fontFamily: "'DM Sans',sans-serif", fontSize: 16, color: "var(--g900)", resize: "vertical", outline: "none", lineHeight: 1.6 }} />
                  )}
                </div>
              );
            })}
            <div style={{ background: "var(--w)", border: "1.5px solid var(--g200)", borderRadius: "var(--r)", padding: "18px 20px", marginTop: 16, boxShadow: "var(--sh1)" }}>
              <div style={{ fontSize: 14, color: "var(--g500)", lineHeight: 1.65, marginBottom: 14 }}><i className="ti ti-info-circle" style={{ color: "var(--navy)" }} /> Once you submit, your goal, skills and assessment are sent to all available mentors. The first to connect will guide your journey.</div>
              <button onClick={submitOnboarding} disabled={submitting || !canAdvanceOb()} style={{ width: "100%", padding: 13, background: canAdvanceOb() ? "var(--navy)" : "var(--g300)", color: "#fff", border: "none", borderRadius: "var(--rs)", fontFamily: "'DM Sans',sans-serif", fontSize: 16, fontWeight: 700, cursor: canAdvanceOb() ? "pointer" : "not-allowed", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                <i className="ti ti-send" />{submitting ? "Submitting…" : "Submit Everything & Find a Mentor"}
              </button>
            </div>
          </div>
        )}
      </div>

      <div style={{ background: "var(--w)", borderTop: "1px solid var(--g200)", padding: "12px 28px", display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
        <div style={{ fontSize: 14, color: "var(--g400)" }}>Step <b style={{ color: "var(--navy)" }}>{obStep}</b> of <b style={{ color: "var(--navy)" }}>3</b></div>
        <div style={{ display: "flex", gap: 8 }}>
          {obStep > 1 && <button onClick={() => setObStep(s => s - 1)} style={{ background: "transparent", color: "var(--g500)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "6px 13px", fontSize: 14, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 5 }}><i className="ti ti-arrow-left" style={{ fontSize: 13 }} />Back</button>}
          {obStep < 3 && <button onClick={() => canAdvanceOb() && setObStep(s => s + 1)} disabled={!canAdvanceOb()} style={{ background: canAdvanceOb() ? "var(--navy)" : "var(--g300)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "6px 13px", fontSize: 14, fontWeight: 700, cursor: canAdvanceOb() ? "pointer" : "not-allowed", display: "flex", alignItems: "center", gap: 5 }}>Next <i className="ti ti-arrow-right" style={{ fontSize: 13 }} /></button>}
        </div>
      </div>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );

  // ── WAITING ───────────────────────────────────────────────────────────────
  if (screen === "waiting") return (
    <div style={{ minHeight: "100dvh", background: "var(--g50)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 40, textAlign: "center" }}>
      <div style={{ width: 72, height: 72, background: "var(--gold-p)", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 18, boxShadow: "0 0 0 12px rgba(244,185,66,.1)" }}>
        <i className="ti ti-search" style={{ fontSize: 32, color: "var(--gold-d)" }} />
      </div>
      <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 22, fontWeight: 700, color: "var(--navy)", marginBottom: 10 }}>Finding your mentor...</div>
      <div style={{ fontSize: 15, color: "var(--g500)", maxWidth: 400, lineHeight: 1.7, marginBottom: 28 }}>Your assessment has been sent to all available mentors. The first one to connect will be assigned to your journey.</div>
      <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", padding: "16px 24px", boxShadow: "var(--sh1)", marginBottom: 22, maxWidth: 380, width: "100%", textAlign: "left" }}>
        <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".7px", color: "var(--g400)", marginBottom: 10 }}>Your submission</div>
        <div style={{ fontSize: 15, fontWeight: 600, color: "var(--g900)", marginBottom: 4 }}>{goal || "No goal set"}</div>
        <div style={{ fontSize: 14, color: "var(--g500)", marginBottom: 8 }}>{skills.size > 0 ? Array.from(skills).slice(0, 5).join(", ") : "No skills listed"}</div>
        <div style={{ fontSize: 14, color: "var(--green)", display: "flex", alignItems: "center", gap: 5 }}><i className="ti ti-check" />Assessment submitted successfully</div>
      </div>
      <button onClick={handleSignOut} style={{ background: "transparent", color: "var(--g500)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "10px 22px", fontSize: 15, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 5 }}>
        <i className="ti ti-logout" />Sign Out
      </button>
    </div>
  );

  // ── MAIN APP ──────────────────────────────────────────────────────────────
  const tabTitles: Record<string, string> = { home: "Dashboard", roadmap: "My Roadmap", courses: "Available Courses", mentor: "My Mentor", notifs: "Notifications" };
  const tabSubs: Record<string, string> = { home: `Welcome back, ${firstName}`, roadmap: "Track your learning progress", courses: `${courses.length} mentored tracks & ${vaultCourses.length} vault modules`, mentor: "Your assigned mentor", notifs: unreadCount > 0 ? `${unreadCount} unread` : "All caught up" };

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
          aria-controls="learner-sidebar"
          aria-label="Open navigation menu"
        >
          <i className="ti ti-menu-2" style={{ fontSize: 20 }} />
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <div style={{ width: 28, height: 28, background: "var(--gold)", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Playfair Display',serif", fontSize: 15, fontWeight: 700, color: "var(--navy)", flexShrink: 0 }}>M</div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 15, fontWeight: 700, color: "#fff", lineHeight: 1.1 }}>MentorPath</div>
            <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "1px", textTransform: "uppercase", color: "var(--gold)" }}>My Learning</div>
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
      <aside id="learner-sidebar" className={`app-sidebar app-sidebar-mentor${drawerOpen ? " open" : ""}`}>
        <div style={{ position: "absolute", bottom: -50, right: -40, width: 150, height: 150, background: "radial-gradient(circle,rgba(244,185,66,.09),transparent 65%)", pointerEvents: "none" }} />
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "17px 15px 13px", borderBottom: "1px solid rgba(255,255,255,.07)" }}>
          <div style={{ width: 31, height: 31, background: "var(--gold)", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Playfair Display',serif", fontSize: 15, fontWeight: 700, color: "var(--navy)", flexShrink: 0 }}>M</div>
          <div>
            <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 16, fontWeight: 700, color: "#fff" }}>MentorPath</div>
            <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: "1.3px", textTransform: "uppercase", color: "var(--gold)", marginTop: 1 }}>My Learning</div>
          </div>
        </div>
        <nav style={{ flex: 1, padding: "11px 9px 0", position: "relative", zIndex: 1 }}>
          {NAV.map(({ section, items }) => (
            <div key={section}>
              <p style={{ fontSize: 12, fontWeight: 700, letterSpacing: "1.5px", textTransform: "uppercase", color: "rgba(255,255,255,.27)", padding: "0 8px", marginBottom: 3, marginTop: 13 }}>{section}</p>
              {items.map(({ label, tab, icon, badge }) => {
                const active = activeTab === tab;
                return (
                  <button key={tab} onClick={() => { setDrawerOpen(false); if (tab === "notifs") openNotificationsPanel(); else setActiveTab(tab); }} style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "7.5px 9px", borderRadius: 6, marginBottom: 1, cursor: "pointer", fontSize: 14, fontWeight: active ? 700 : 500, background: active ? "var(--gold)" : "transparent", color: active ? "var(--navy)" : "rgba(255,255,255,.58)", border: "none", textAlign: "left", position: "relative" }}>
                    <i className={`ti ${icon}`} style={{ fontSize: 15 }} />{label}
                    {badge != null && badge > 0 && <span style={{ position: "absolute", right: 8, minWidth: 17, height: 17, background: active ? "var(--navy)" : "var(--red)", borderRadius: 9, fontSize: 12, fontWeight: 700, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", padding: "0 4px" }}>{badge}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="app-sidebar-footer" style={{ padding: "12px 14px", borderTop: "1px solid rgba(255,255,255,.07)", position: "relative", zIndex: 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ width: 30, height: 30, borderRadius: "50%", background: "var(--navy-m)", color: "var(--gold)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10.5, fontWeight: 700, flexShrink: 0 }}>{ini(fullName)}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{fullName}</div>
              <div style={{ fontSize: 12, color: "rgba(255,255,255,.38)" }}>Learner</div>
            </div>
          </div>
          <button type="button" className="app-drawer-signout" onClick={handleSignOut} title="Sign out">
            <i className="ti ti-logout" style={{ fontSize: 16 }} />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main */}
      <div className="app-content app-content-mentor">
        <div className="page-topbar">
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: "var(--g900)" }}>{tabTitles[activeTab]}</div>
            <div style={{ fontSize: 13, color: "var(--g400)" }}>{tabSubs[activeTab]}</div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div className="date-pill" style={{ background: "var(--g100)", border: "1px solid var(--g200)", borderRadius: 20, padding: "3px 10px", fontSize: 13, fontWeight: 600, color: "var(--g500)", display: "flex", alignItems: "center", gap: 4, minWidth: 136, minHeight: 24 }}>
              <i className="ti ti-calendar" style={{ fontSize: 11 }} />
              {today}
            </div>
            <button onClick={openNotificationsPanel} aria-label="Open notifications" style={{ position: "relative", minWidth: 34, minHeight: 34, width: 34, height: 34, background: "var(--gold-p)", border: "1.5px solid #f0d070", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
              <i className="ti ti-bell" style={{ fontSize: 16, color: "var(--am)" }} />
              {unreadCount > 0 && (
                <span style={{ position: "absolute", top: -4, right: -4, minWidth: 16, height: 16, background: "var(--red)", borderRadius: 8, fontSize: 12, fontWeight: 700, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", padding: "0 4px", border: "1.5px solid var(--w)" }}>
                  {unreadCount}
                </span>
              )}
            </button>
          </div>
        </div>

        <div style={{ flex: 1, padding: 18, overflowY: "auto" }}>
          {/* IN-APP INTERVIEW REMINDER BANNER */}
          {activeInterview && (() => {
            const startDate = toDateSafe(activeInterview.scheduledAt);
            if (!startDate) return null;
            const msUntilStart = startDate.getTime() - now.getTime();
            const endWindowMs = startDate.getTime() + activeInterview.durationMin * 60_000 + 30 * 60_000;
            if (now.getTime() > endWindowMs) return null;

            const isImminent = msUntilStart <= 30 * 60_000;
            const isWithin24h = msUntilStart <= 24 * 60 * 60_000;
            if (!isImminent && !isWithin24h) return null;

            const { formatted } = formatInterviewTime(activeInterview.scheduledAt);
            const joinWin = getJoinWindow(activeInterview, now);
            const validLink = validateMeetingLink(activeInterview.platform, activeInterview.link);

            return (
              <div
                role="status"
                style={{
                  background: isImminent ? "linear-gradient(135deg, var(--navy), var(--navy-m))" : "var(--gold-p)",
                  border: `1.5px solid ${isImminent ? "var(--gold)" : "#f0d070"}`,
                  borderRadius: "var(--r)",
                  padding: "12px 16px",
                  marginBottom: 14,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  flexWrap: "wrap",
                  boxShadow: "var(--sh1)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <div style={{ width: 32, height: 32, borderRadius: 8, background: isImminent ? "var(--gold)" : "var(--navy)", color: isImminent ? "var(--navy)" : "var(--gold)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, flexShrink: 0 }}>
                    <i className="ti ti-bell-ringing" />
                  </div>
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 700, color: isImminent ? "#fff" : "var(--navy)" }}>
                      {isImminent
                        ? (msUntilStart <= 0 ? "Your interview is in progress now!" : "Your interview starts within 30 minutes!")
                        : "Reminder: Upcoming interview within 24 hours"}
                    </div>
                    <div style={{ fontSize: 13, color: isImminent ? "rgba(255,255,255,.78)" : "var(--g600)", marginTop: 2 }}>
                      With {activeInterview.mentorName} · {formatted} ({platformLabel(activeInterview.platform)})
                    </div>
                  </div>
                </div>
                {joinWin.canJoin && validLink.valid && validLink.normalized ? (
                  <a
                    href={validLink.normalized}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ background: "var(--gold)", color: "var(--navy)", borderRadius: "var(--rs)", padding: "6px 13px", fontSize: 14, fontWeight: 700, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 5 }}
                  >
                    <i className="ti ti-video" style={{ fontSize: 13 }} />Join Now
                  </a>
                ) : (
                  <span style={{ fontSize: 13, fontWeight: 700, color: isImminent ? "var(--gold)" : "var(--am)" }}>
                    {joinWin.label}
                  </span>
                )}
              </div>
            );
          })()}

          {/* HOME */}
          {activeTab === "home" && (
            <div>
              <div style={{ background: "linear-gradient(135deg,var(--navy),var(--navy-m))", borderRadius: "var(--r)", padding: "16px 18px", display: "flex", alignItems: "center", gap: 14, marginBottom: 14, boxShadow: "var(--sh2)", flexWrap: "wrap" }}>
                <div style={{ width: 44, height: 44, borderRadius: "50%", background: "var(--gold)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 700, color: "var(--navy)", flexShrink: 0, border: "2px solid rgba(255,255,255,.2)" }}>
                  {learnerDoc?.mentorName ? ini(learnerDoc.mentorName) : "M"}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".7px", color: "rgba(255,255,255,.4)", marginBottom: 3 }}>Your Mentor</div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: "#fff" }}>{learnerDoc?.mentorName ?? "—"}</div>
                  <div style={{ fontSize: 14, color: "rgba(255,255,255,.55)", marginTop: 2 }}>{learnerDoc?.mentorExpertise ?? ""}</div>
                  <div style={{ background: "var(--gold)", color: "var(--navy)", padding: "3px 10px", borderRadius: 20, fontSize: 13, fontWeight: 700, marginTop: 6, display: "inline-block" }}>Connected</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 13, color: "rgba(255,255,255,.4)", marginBottom: 3 }}>Roadmap items</div>
                  <div style={{ fontSize: 24, fontWeight: 700, color: "var(--gold)" }}>{totalItems}</div>
                </div>
              </div>

              <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", padding: "16px 18px", marginBottom: 14, boxShadow: "var(--sh1)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>Overall Progress</div>
                  <div style={{ fontSize: 20, fontWeight: 700, color: "var(--navy)" }}>{progressPct}%</div>
                </div>
                <div style={{ height: 10, background: "var(--g200)", borderRadius: 5, overflow: "hidden", marginBottom: 6 }}>
                  <div style={{ height: "100%", background: "linear-gradient(90deg,var(--navy),var(--gold))", borderRadius: 5, width: `${progressPct}%`, transition: "width .6s" }} />
                </div>
                <div style={{ fontSize: 13, color: "var(--g400)" }}>{doneCount} of {totalItems} resources completed</div>
              </div>

              <div className="stat-grid-3">
                {[{ icon: "ti-circle-check", n: doneCount, label: "Completed", color: "var(--green)" }, { icon: "ti-player-play", n: inprogCount, label: "In Progress", color: "var(--info)" }, { icon: "ti-hourglass", n: todoCount, label: "To Do", color: "var(--navy)" }].map(c => (
                  <div key={c.label} style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", padding: 14, position: "relative", overflow: "hidden", boxShadow: "var(--sh1)" }}>
                    <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 3, background: "var(--gold)" }} />
                    <div style={{ width: 30, height: 30, background: "var(--gold-p)", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 8 }}><i className={`ti ${c.icon}`} style={{ fontSize: 15, color: "var(--gold)" }} /></div>
                    <div style={{ fontSize: 22, fontWeight: 700, color: c.color, lineHeight: 1, marginBottom: 2 }}>{c.n}</div>
                    <div style={{ fontSize: 13, color: "var(--g400)" }}>{c.label}</div>
                  </div>
                ))}
              </div>

              {/* MY INTERVIEW CARDS */}
              {visibleInterviews.map((iv) => {
                const { formatted, timezone } = formatInterviewTime(iv.scheduledAt);
                const joinWin = getJoinWindow(iv, now);
                const validLink = validateMeetingLink(iv.platform, iv.link);
                const isActive = iv.status === "scheduled" || iv.status === "rescheduled";
                const statusBadgeStyle: Record<string, { bg: string; color: string }> = {
                  scheduled: { bg: "var(--gp)", color: "var(--green)" },
                  rescheduled: { bg: "var(--amp)", color: "var(--am)" },
                  completed: { bg: "var(--purp)", color: "var(--purple)" },
                  cancelled: { bg: "var(--rp)", color: "var(--red)" },
                };
                const st = statusBadgeStyle[iv.status] ?? { bg: "var(--g100)", color: "var(--g500)" };

                return (
                  <div key={iv.id} style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden", marginBottom: 14 }}>
                    <div style={{ padding: "13px 17px", borderBottom: "1px solid var(--g100)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <div style={{ width: 30, height: 30, borderRadius: 7, background: "var(--gold-p)", color: "var(--navy)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15 }}>
                          <i className="ti ti-video" />
                        </div>
                        <div>
                          <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>My Interview</div>
                          <div style={{ fontSize: 13, color: "var(--g400)" }}>Online 1:1 session with {iv.mentorName}</div>
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <span style={{ fontSize: 12, fontWeight: 700, padding: "2px 8px", borderRadius: 9, background: "var(--infop)", color: "var(--info)" }}>
                          {platformLabel(iv.platform)}
                        </span>
                        <span style={{ fontSize: 12, fontWeight: 700, padding: "2px 8px", borderRadius: 9, background: st.bg, color: st.color }}>
                          {iv.status.charAt(0).toUpperCase() + iv.status.slice(1)}
                        </span>
                      </div>
                    </div>

                    <div style={{ padding: "14px 17px" }}>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10, marginBottom: 12 }}>
                        <div style={{ background: "var(--g50)", border: "1px solid var(--g200)", borderRadius: "var(--rs)", padding: "9px 12px" }}>
                          <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".5px", color: "var(--g400)", marginBottom: 3 }}>Mentor</div>
                          <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>{iv.mentorName}</div>
                        </div>
                        <div style={{ background: "var(--g50)", border: "1px solid var(--g200)", borderRadius: "var(--rs)", padding: "9px 12px" }}>
                          <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".5px", color: "var(--g400)", marginBottom: 3 }}>Date & Time {timezone ? `(${timezone})` : ""}</div>
                          <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>{formatted}</div>
                        </div>
                        <div style={{ background: "var(--g50)", border: "1px solid var(--g200)", borderRadius: "var(--rs)", padding: "9px 12px" }}>
                          <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".5px", color: "var(--g400)", marginBottom: 3 }}>Duration</div>
                          <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>{iv.durationMin} minutes</div>
                        </div>
                      </div>

                      {iv.notes && (
                        <div style={{ background: "var(--gold-p)", border: "1px solid #f0d070", borderRadius: "var(--rs)", padding: "9px 12px", fontSize: 14, color: "var(--g700)", marginBottom: 12 }}>
                          <b style={{ color: "var(--navy)" }}>Mentor notes:</b> {iv.notes}
                        </div>
                      )}

                      {iv.status === "cancelled" && (
                        <div style={{ background: "var(--rp)", border: "1px solid #fecaca", borderRadius: "var(--rs)", padding: "9px 12px", fontSize: 14, color: "var(--red)", fontWeight: 600 }}>
                          This interview was cancelled by your mentor.
                        </div>
                      )}

                      {iv.status === "completed" && (
                        <div style={{ background: "var(--gp)", border: "1px solid #bbf7d0", borderRadius: "var(--rs)", padding: "9px 12px", fontSize: 14, color: "var(--green)", fontWeight: 600 }}>
                          This interview has been completed.
                        </div>
                      )}

                      {isActive && (
                        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                          {joinWin.canJoin && validLink.valid && validLink.normalized ? (
                            <a
                              href={validLink.normalized}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ background: "var(--navy)", color: "#fff", borderRadius: "var(--rs)", padding: "7px 14px", fontSize: 14, fontWeight: 700, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6 }}
                            >
                              <i className="ti ti-video" style={{ fontSize: 14 }} />Join
                            </a>
                          ) : (
                            <button
                              type="button"
                              disabled
                              style={{ background: "var(--g100)", color: "var(--g400)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "6px 13px", fontSize: 14, fontWeight: 700, cursor: "not-allowed", display: "inline-flex", alignItems: "center", gap: 6 }}
                            >
                              <i className="ti ti-clock" style={{ fontSize: 13 }} />
                              {validLink.valid ? joinWin.label : "Link unavailable"}
                            </button>
                          )}

                          {iv.learnerConfirmed ? (
                            <span style={{ fontSize: 14, fontWeight: 700, color: "var(--green)", background: "var(--gp)", padding: "6px 12px", borderRadius: "var(--rs)", display: "inline-flex", alignItems: "center", gap: 5 }}>
                              <i className="ti ti-circle-check" style={{ fontSize: 14 }} />Attendance confirmed
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={confirmingId === iv.id}
                              onClick={() => confirmAttendance(iv.id)}
                              style={{ background: "var(--gold)", color: "var(--navy)", border: "none", borderRadius: "var(--rs)", padding: "7px 14px", fontSize: 14, fontWeight: 700, cursor: confirmingId === iv.id ? "not-allowed" : "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}
                            >
                              <i className="ti ti-check" style={{ fontSize: 14 }} />
                              {confirmingId === iv.id ? "Confirming…" : "Confirm attendance"}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden", marginBottom: 14 }}>
                <div style={{ padding: "13px 17px", borderBottom: "1px solid var(--g100)" }}>
                  <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>Up Next</div>
                  <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>Continue where you left off</div>
                </div>
                {upNext ? (
                  <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "13px 16px" }}>
                    <div style={{ width: 34, height: 34, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, flexShrink: 0, ...vaultIconStyle[upNext.type] }}>
                      <i className={`ti ${vaultIcon[upNext.type] ?? "ti-file"}`} />
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>{upNext.title}</div>
                      {upNext.targetDate && <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 2 }}>Due: {formatDateOnly(upNext.targetDate)}</div>}
                    </div>
                    <button onClick={() => { updateItemStatus(upNext.id, "inprog"); setActiveTab("roadmap"); }} style={{ background: "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "6px 13px", fontSize: 14, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 5 }}>
                      <i className="ti ti-player-play" style={{ fontSize: 13 }} />Start
                    </button>
                  </div>
                ) : (
                  <div style={{ padding: 20, textAlign: "center", color: "var(--g400)", fontSize: 15 }}>
                    {totalItems === 0 ? "Your mentor hasn't set your roadmap yet." : "All items completed! Great work."}
                  </div>
                )}
              </div>

              {roadmap?.notes && !isAwaitingNewRoadmap && (
                <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
                  <div style={{ padding: "13px 17px", borderBottom: "1px solid var(--g100)", fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>Mentor's Guidance Note</div>
                  <div style={{ padding: "13px 16px", fontSize: 15, color: "var(--g700)", lineHeight: 1.75, fontStyle: "italic", background: "var(--gold-p)" }}>"{roadmap.notes}"</div>
                  <div style={{ padding: "8px 16px", borderTop: "1px solid var(--g100)", display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--g400)" }}>
                    <i className="ti ti-user-star" style={{ color: "var(--navy)" }} />{learnerDoc?.mentorName}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ROADMAP */}
          {activeTab === "roadmap" && (
            <div>
              <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", padding: "16px 18px", marginBottom: 14, boxShadow: "var(--sh1)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>Roadmap Progress</div>
                  <div style={{ fontSize: 20, fontWeight: 700, color: "var(--navy)" }}>{progressPct}%</div>
                </div>
                <div style={{ height: 10, background: "var(--g200)", borderRadius: 5, overflow: "hidden", marginBottom: 6 }}>
                  <div style={{ height: "100%", background: "linear-gradient(90deg,var(--navy),var(--gold))", borderRadius: 5, width: `${progressPct}%`, transition: "width .6s" }} />
                </div>
                <div style={{ fontSize: 13, color: "var(--g400)", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                  <span>{doneCount} of {totalItems} completed · Update your status — your mentor tracks this live</span>
                  {roadmap?.targetDate && !isAwaitingNewRoadmap && <span>Target: <b style={{ color: "var(--navy)" }}>{formatDateOnly(roadmap.targetDate)}</b></span>}
                </div>
              </div>
              <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
                <div style={{ padding: "13px 17px", borderBottom: "1px solid var(--g100)" }}>
                  <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>Your Learning Roadmap</div>
                  <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>Update your status — your mentor tracks this live</div>
                </div>
                {effectiveRoadmapItems.length === 0 && <div style={{ padding: 24, textAlign: "center", color: "var(--g400)", fontSize: 15 }}>Your mentor hasn't set your roadmap yet.</div>}
                {effectiveRoadmapItems.map((item, i) => {
                  const ic = vaultIconStyle[item.type] ?? vaultIconStyle.link;
                  const status = item.status ?? "todo";
                  const sColors: Record<string, { border: string; color: string; bg: string }> = {
                    done: { border: "var(--green)", color: "var(--green)", bg: "var(--gp)" },
                    inprog: { border: "var(--info)", color: "var(--info)", bg: "var(--infop)" },
                    todo: { border: "var(--g300)", color: "var(--g500)", bg: "var(--w)" },
                  };
                  const sc = sColors[status] ?? sColors.todo;
                  return (
                    <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "13px 16px", borderBottom: i < effectiveRoadmapItems.length - 1 ? "1px solid var(--g100)" : "none" }}>
                      <div style={{ width: 34, height: 34, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, flexShrink: 0, ...ic }}>
                        <i className={`ti ${vaultIcon[item.type] ?? "ti-file"}`} />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>{item.title}</div>
                        <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 2, display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
                          {item.meta && <span>{item.meta}</span>}
                          {item.targetDate && <><span>·</span><span>Due: {formatDateOnly(item.targetDate)}</span></>}
                          {item.addedByMentorName && <><span>·</span><span>Added by {item.addedByMentorName}</span></>}
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0, flexWrap: "wrap" }}>
                        {(item.type === "pdf" || item.type === "article" || item.hasUploadedFile || Boolean(item.articleContent)) && (
                          <button
                            type="button"
                            onClick={() => void openResourcePreview({
                              id: item.id,
                              vaultId: item.vaultId,
                              title: item.title,
                              type: item.type,
                              url: item.url,
                              articleContent: item.articleContent,
                              hasUploadedFile: item.hasUploadedFile,
                              fileName: item.fileName,
                            })}
                            style={{ background: "transparent", color: "var(--navy)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "5px 9px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}
                          >
                            <i className="ti ti-eye" style={{ fontSize: 13 }} />View
                          </button>
                        )}
                        {item.url && /^https?:\/\//i.test(item.url) && (
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ background: "transparent", color: "var(--navy)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "5px 9px", fontSize: 13, fontWeight: 700, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 4 }}
                          >
                            <i className="ti ti-external-link" style={{ fontSize: 12 }} />Open
                          </a>
                        )}
                        <select value={status} onChange={e => updateItemStatus(item.id, e.target.value as "todo" | "inprog" | "done")} style={{ padding: "5px 9px", border: `1.5px solid ${sc.border}`, borderRadius: "var(--rs)", fontFamily: "'DM Sans',sans-serif", fontSize: 16, fontWeight: 600, color: sc.color, background: sc.bg, outline: "none", cursor: "pointer" }}>
                          <option value="todo">To Do</option>
                          <option value="inprog">In Progress</option>
                          <option value="done">Done ✓</option>
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* AVAILABLE COURSES TAB */}
          {activeTab === "courses" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", padding: "18px 20px" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
                  <div>
                    <div style={{ fontSize: 16, fontWeight: 700, color: "var(--g900)", marginBottom: 4 }}>All Available Courses &amp; Tracks</div>
                    <div style={{ fontSize: 14, color: "var(--g500)" }}>
                      Current track: <b style={{ color: activeCourse.badgeColor }}>{activeCourse.title}</b>
                      {(learnerDoc?.completedCourses?.length ?? 0) > 0 && (
                        <span> · Completed: <b>{learnerDoc?.completedCourses?.length}</b></span>
                      )}
                    </div>
                  </div>
                  <div style={{ fontSize: 13, color: "var(--g500)", background: "var(--g50)", border: "1px solid var(--g200)", padding: "6px 12px", borderRadius: 20 }}>
                    Enroll in another course anytime to take its exam &amp; match with a mentor
                  </div>
                </div>
                <div className="two-col-grid" style={{ gap: 12 }}>
                  {courses.map((track) => {
                    const isCurrent = activeInterest === track.id;
                    const isCurrentCompleted = isCurrent && (learnerDoc?.status === "completed" || progressPct === 100);
                    const wasCompletedBefore = Boolean(learnerDoc?.completedCourses?.includes(track.id));
                    const isAwaitingMentorHere = isCurrent && learnerDoc?.status === "awaiting-mentor";
                    const isCompleted = isCurrentCompleted || wasCompletedBefore;
                    return (
                      <div key={track.id} style={{ border: `1.5px solid ${isCurrent ? "var(--navy)" : "var(--g200)"}`, background: isCurrent ? "rgba(10,37,64,.03)" : "var(--g50)", borderRadius: "var(--rs)", padding: "14px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                            <div style={{ width: 32, height: 32, borderRadius: 8, background: track.badgeBg, color: track.badgeColor, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16 }}>
                              <i className={`ti ${track.icon}`} />
                            </div>
                            <div>
                              <div style={{ fontSize: 15, fontWeight: 700, color: "var(--navy)" }}>{track.title}</div>
                              <div style={{ fontSize: 12, color: "var(--g500)" }}>{track.duration} · {track.level}</div>
                            </div>
                          </div>
                          {isCompleted ? (
                            <span style={{ background: "var(--gp)", color: "var(--green)", padding: "2px 8px", borderRadius: 12, fontSize: 12, fontWeight: 700 }}>Completed ✓</span>
                          ) : isCurrent ? (
                            <span style={{ background: "var(--navy)", color: "var(--gold)", padding: "2px 8px", borderRadius: 12, fontSize: 12, fontWeight: 700 }}>Current Track</span>
                          ) : null}
                        </div>
                        <div style={{ fontSize: 13, color: "var(--g600)", lineHeight: 1.5 }}>{track.description}</div>
                        {track.topics.length > 0 && (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                            {track.topics.map((t) => (
                              <span key={t} style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: 5, padding: "2px 7px", fontSize: 12, color: "var(--g600)" }}>{t}</span>
                            ))}
                          </div>
                        )}
                        <div style={{ marginTop: "auto", paddingTop: 8, borderTop: "1px solid var(--g200)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                          {isAwaitingMentorHere ? (
                            <span style={{ fontSize: 13, fontWeight: 700, color: "var(--am)" }}>Assessment submitted · Awaiting mentor</span>
                          ) : isCurrent && !isCurrentCompleted ? (
                            <button
                              type="button"
                              onClick={() => setActiveTab("roadmap")}
                              style={{ background: "transparent", color: "var(--navy)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "6px 12px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}
                            >
                              <i className="ti ti-map" style={{ fontSize: 13 }} />Continue Roadmap
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setEnrollCourseTarget(track)}
                              style={{ background: "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "7px 13px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6 }}
                            >
                              <i className="ti ti-clipboard-check" style={{ fontSize: 14, color: "var(--gold)" }} />
                              {isCompleted ? "Re-enroll & Take Exam" : "Enroll & Attend Exam"}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {vaultCourses.length > 0 && (
                <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
                  <div style={{ padding: "13px 17px", borderBottom: "1px solid var(--g100)" }}>
                    <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>Vault Courses &amp; Learning Modules ({vaultCourses.length})</div>
                    <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>Available resources mentors can assign to your roadmap</div>
                  </div>
                  <div style={{ padding: 14 }} className="two-col-grid">
                    {vaultCourses.map((vc) => {
                      const ic = vaultIconStyle[vc.type] ?? vaultIconStyle.link;
                      return (
                        <div key={vc.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", border: "1px solid var(--g200)", borderRadius: "var(--rs)", background: "var(--g50)" }}>
                          <div style={{ width: 32, height: 32, borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, flexShrink: 0, ...ic }}>
                            <i className={`ti ${vaultIcon[vc.type] ?? "ti-file"}`} />
                          </div>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: 14, fontWeight: 600, color: "var(--g900)" }}>{vc.title}</div>
                            <div style={{ fontSize: 12, color: "var(--g400)" }}>{vc.type.toUpperCase()}{vc.meta ? ` · ${vc.meta}` : ""}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* MENTOR */}
          {activeTab === "mentor" && (
            <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
              <div style={{ padding: "13px 17px", borderBottom: "1px solid var(--g100)", fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>My Mentor</div>
              <div style={{ padding: 20 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 18 }}>
                  <div style={{ width: 54, height: 54, borderRadius: "50%", background: "var(--navy)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 700, color: "var(--gold)" }}>
                    {learnerDoc?.mentorName ? ini(learnerDoc.mentorName) : "M"}
                  </div>
                  <div>
                    <div style={{ fontSize: 18, fontWeight: 700, color: "var(--navy)" }}>{learnerDoc?.mentorName ?? "—"}</div>
                    <div style={{ fontSize: 14, color: "var(--g500)", marginTop: 2 }}>{learnerDoc?.mentorExpertise ?? ""}</div>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "2px 7px", borderRadius: 9, fontSize: 12, fontWeight: 700, background: "var(--gp)", color: "var(--green)", marginTop: 5 }}>
                      <span style={{ width: 4, height: 4, borderRadius: "50%", background: "currentColor" }} />Active Mentor
                    </span>
                  </div>
                </div>
                <div className="two-col-grid" style={{ marginBottom: 14 }}>
                  <div style={{ background: "var(--g50)", border: "1px solid var(--g200)", borderRadius: "var(--rs)", padding: "12px 14px" }}>
                    <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".5px", color: "var(--g400)", marginBottom: 4 }}>Expertise</div>
                    <div style={{ fontSize: 15, fontWeight: 600, color: "var(--g900)" }}>{learnerDoc?.mentorExpertise ?? "—"}</div>
                  </div>
                  <div style={{ background: "var(--g50)", border: "1px solid var(--g200)", borderRadius: "var(--rs)", padding: "12px 14px" }}>
                    <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".5px", color: "var(--g400)", marginBottom: 4 }}>Career Goal</div>
                    <div style={{ fontSize: 15, fontWeight: 600, color: "var(--g900)" }}>{learnerDoc?.goal ?? "—"}</div>
                  </div>
                </div>
                {learnerDoc?.mentorFeedback && (
                  <div style={{ background: "var(--g50)", border: "1px solid var(--g200)", borderRadius: "var(--rs)", padding: "12px 14px" }}>
                    <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".5px", color: "var(--g400)", marginBottom: 5 }}>Mentor's Feedback on Your Assessment</div>
                    <div style={{ fontSize: 15, color: "var(--g700)", lineHeight: 1.65, fontStyle: "italic" }}>"{learnerDoc.mentorFeedback}"</div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* NOTIFICATIONS */}
          {activeTab === "notifs" && (
            <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "13px 17px", borderBottom: "1px solid var(--g100)" }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>Notifications</div>
                  <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>{unreadCount > 0 ? `${unreadCount} unread` : "All caught up"}</div>
                </div>
                {unreadCount > 0 && <button onClick={markAllRead} style={{ background: "transparent", color: "var(--g500)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "4px 9px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>Mark all read</button>}
              </div>
              {notifications.length === 0 && <div style={{ padding: 24, textAlign: "center", color: "var(--g400)", fontSize: 15 }}>No notifications yet</div>}
              {notifications.map((n, i) => {
                const ns = NOTIF_STYLE[n.type] ?? NOTIF_STYLE.review_done;
                const unread = !n.read;
                return (
                  <div key={n.id} onClick={() => { if (unread) void markNotificationRead(n.id); }} style={{ display: "flex", gap: 11, padding: "13px 17px", borderBottom: i < notifications.length - 1 ? "1px solid var(--g100)" : "none", cursor: unread ? "pointer" : "default", background: unread ? "rgba(37,99,235,.04)" : "transparent" }}>
                    <div style={{ width: 34, height: 34, borderRadius: 8, background: ns.iconBg, color: ns.iconColor, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, flexShrink: 0 }}>
                      <i className={`ti ${ns.icon}`} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                        <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>{n.title}</div>
                        {unread && <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--info)", flexShrink: 0 }} />}
                      </div>
                      <div style={{ fontSize: 14, color: "var(--g500)", marginTop: 3, lineHeight: 1.55 }}>{n.message}</div>
                      <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 5 }}>{formatNotifTime(n.createdAt)}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {(viewerLoading || viewerPreview || viewerError) && (
        <ResourceViewerModal
          loading={viewerLoading}
          preview={viewerPreview}
          error={viewerError}
          onClose={closeResourcePreview}
        />
      )}

      {enrollCourseTarget && (
        <CourseExamModal
          course={enrollCourseTarget}
          courses={courses}
          questions={questions}
          initialSkills={Array.from(skills)}
          submitting={enrollingCourse}
          onClose={() => setEnrollCourseTarget(null)}
          onSubmit={submitCourseEnrollment}
        />
      )}

      <Toast msg={toastMsg} visible={toastVisible} />
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );
}
