"use client";

import { useState, useEffect, useCallback, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "../../../lib/auth-context";
import { useToday } from "../../../lib/use-today";
import { db } from "../../../lib/firebase";
import {
  collection, getDocs, doc, onSnapshot, updateDoc,
  query, orderBy, serverTimestamp, where, runTransaction, writeBatch, Timestamp,
} from "firebase/firestore";
import {
  AppNotification, Interview, InterviewDuration, InterviewPlatform,
  validateMeetingLink, formatInterviewTime, platformLabel,
  buildNotificationPayload, toDateSafe, toLocalDateInputValue,
  toLocalDateTimeInputValue, parseLocalDateTimeInput, formatDateOnly,
} from "../../../lib/interview";
import ResourceViewerModal from "../../../components/ResourceViewerModal";
import { loadResourcePreview, ResourcePreviewResult, ResourcePreviewTarget } from "../../../lib/vault-files";
import { COURSE_TRACKS, CourseTrack, filterQuestionsForInterest, getCourseTrack, normalizeCourseDoc, resolveCourseInterest } from "../../../lib/courses";

// ── Types ──────────────────────────────────────────────────────────────────────
interface AssessmentAnswer {
  questionId: string;
  type?: string;
  question?: string;
  answer: string | number;
  interest?: string;
}

interface Learner {
  id: string;
  firstName: string;
  lastName: string;
  username: string;
  email: string;
  goal: string;
  interest?: string;
  courseTitle?: string;
  skills: string[];
  status: string;
  progress: number;
  mentorId?: string;
  mentorName?: string;
  daysWaiting?: number;
  currentItem?: string;
  mentorFeedback?: string;
  assessmentSubmitted?: boolean;
  assessmentAnswers?: AssessmentAnswer[];
  submittedAt?: { toDate?: () => Date } | null;
}

interface Question {
  id: string;
  type: "mcq" | "written";
  question: string;
  interest?: string;
  choices?: string[];
  correctIndex?: number;
  order: number;
}

interface VaultItem {
  id: string;
  type: "video" | "link" | "pdf" | "article";
  title: string;
  meta?: string;
  url?: string;
  articleContent?: string;
  hasUploadedFile?: boolean;
  fileName?: string;
  active?: boolean;
}

interface RoadmapItem {
  id: string;
  title: string;
  type: string;
  targetDate: string;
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

function normalizeVaultDoc(id: string, raw: Record<string, unknown>): VaultItem {
  const rawType = raw.type ?? raw.contentType ?? "link";
  const type: VaultItem["type"] =
    rawType === "video" || rawType === "link" || rawType === "pdf" || rawType === "article"
      ? rawType
      : "link";
  const active =
    typeof raw.active === "boolean"
      ? raw.active
      : raw.status !== "inactive";
  return {
    id,
    type,
    title: String(raw.title ?? ""),
    meta: typeof raw.meta === "string" ? raw.meta : undefined,
    url: typeof raw.url === "string" ? raw.url : undefined,
    articleContent: typeof raw.articleContent === "string" ? raw.articleContent : undefined,
    hasUploadedFile: typeof raw.hasUploadedFile === "boolean" ? raw.hasUploadedFile : undefined,
    fileName: typeof raw.fileName === "string" ? raw.fileName : undefined,
    active,
  };
}

interface AssignedRoadmap {
  learnerId: string;
  learnerName?: string;
  mentorId?: string;
  mentorName?: string;
  feedback?: string;
  items: RoadmapItem[];
  notes?: string;
  targetDate?: string;
  status?: string;
}

// ── Helpers ───────────────────────────────────────────────────────────────────
const ini = (name: string) =>
  name.split(" ").map((w) => w[0]).join("").substring(0, 2).toUpperCase();

const AV_COLORS = [
  { bg: "#0d3060", color: "#F4B942" },
  { bg: "#0e7490", color: "#cffafe" },
  { bg: "#7c3aed", color: "#ede9fe" },
  { bg: "#be185d", color: "#fce7f3" },
];

function Avatar({ name, idx = 0, size = 30 }: { name: string; idx?: number; size?: number }) {
  const c = AV_COLORS[idx % AV_COLORS.length];
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", background: c.bg, color: c.color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.36, fontWeight: 700, flexShrink: 0 }}>
      {ini(name)}
    </div>
  );
}

function Badge({ cls, children }: { cls: string; children: React.ReactNode }) {
  const map: Record<string, { bg: string; color: string }> = {
    "b-wait": { bg: "var(--amp)", color: "var(--am)" },
    "b-rm": { bg: "var(--gp)", color: "var(--green)" },
    "b-done": { bg: "var(--purp)", color: "var(--purple)" },
    "b-new": { bg: "var(--infop)", color: "var(--info)" },
    "b-grey": { bg: "var(--g100)", color: "var(--g500)" },
  };
  const s = map[cls] ?? map["b-grey"];
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "2px 7px", borderRadius: 9, fontSize: 12, fontWeight: 700, background: s.bg, color: s.color, whiteSpace: "nowrap" }}>
      <span style={{ width: 4, height: 4, borderRadius: "50%", background: "currentColor", flexShrink: 0 }} />
      {children}
    </span>
  );
}

function ProgressBar({ pct, done = false, width = 90 }: { pct: number; done?: boolean; width?: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <div style={{ width, height: 5, background: "var(--g200)", borderRadius: 3, overflow: "hidden" }}>
        <div style={{ width: `${pct}%`, height: "100%", background: done ? "var(--green)" : "var(--gold)", borderRadius: 3 }} />
      </div>
      <span style={{ fontSize: 13, fontWeight: 700, color: "var(--g500)", minWidth: 28, textAlign: "right" }}>{pct}%</span>
    </div>
  );
}

function Toast({ msg, visible }: { msg: string; visible: boolean }) {
  return (
    <div style={{ position: "fixed", bottom: 18, right: 18, background: "var(--navy)", color: "#fff", padding: "9px 16px", borderRadius: 7, fontSize: 14, fontWeight: 600, display: "flex", alignItems: "center", gap: 7, boxShadow: "var(--sh3)", zIndex: 1000, pointerEvents: "none", transition: "all .22s", opacity: visible ? 1 : 0, transform: visible ? "none" : "translateY(60px)" }}>
      <i className="ti ti-circle-check" style={{ color: "var(--gold)", fontSize: 14 }} />
      {msg}
    </div>
  );
}

const vaultIcon: Record<string, string> = { video: "ti-brand-youtube", link: "ti-external-link", pdf: "ti-file-type-pdf", article: "ti-article" };
const vaultIconColor: Record<string, { bg: string; color: string }> = {
  video: { bg: "#fef2f2", color: "#ef4444" },
  link: { bg: "var(--infop)", color: "var(--info)" },
  pdf: { bg: "#fff7ed", color: "#f97316" },
  article: { bg: "var(--gp)", color: "var(--green)" },
};

interface ScheduleInterviewModalProps {
  learner: Learner;
  existingInterview?: Interview;
  saving: boolean;
  onClose: () => void;
  onSubmit: (data: {
    platform: InterviewPlatform;
    link: string;
    scheduledAt: Date;
    durationMin: InterviewDuration;
    notes: string;
  }) => Promise<void>;
}

function ScheduleInterviewModal({
  learner,
  existingInterview,
  saving,
  onClose,
  onSubmit,
}: ScheduleInterviewModalProps) {
  const [platform, setPlatform] = useState<InterviewPlatform>(existingInterview?.platform ?? "meet");
  const [link, setLink] = useState(existingInterview?.link ?? "");
  const [dateTimeStr, setDateTimeStr] = useState(() => {
    const existingDate = toDateSafe(existingInterview?.scheduledAt);
    const initialDate = existingDate && existingDate.getTime() > Date.now()
      ? existingDate
      : new Date(Date.now() + 24 * 60 * 60_000);
    return toLocalDateTimeInputValue(initialDate);
  });
  const [minDateTimeStr] = useState(() => toLocalDateTimeInputValue(new Date()));
  const [durationMin, setDurationMin] = useState<InterviewDuration>(existingInterview?.durationMin ?? 30);
  const [notes, setNotes] = useState(existingInterview?.notes ?? "");
  const [formError, setFormError] = useState("");

  async function handleSubmit(e: React.SyntheticEvent) {
    e.preventDefault();
    setFormError("");

    const linkCheck = validateMeetingLink(platform, link);
    if (!linkCheck.valid || !linkCheck.normalized) {
      setFormError(linkCheck.error ?? "Invalid meeting link.");
      return;
    }

    const parsedDate = parseLocalDateTimeInput(dateTimeStr) ?? new Date(dateTimeStr);
    if (!dateTimeStr || Number.isNaN(parsedDate.getTime())) {
      setFormError("Please select a valid date and time.");
      return;
    }
    if (parsedDate.getTime() <= Date.now()) {
      setFormError("Interview date and time must be in the future.");
      return;
    }

    await onSubmit({
      platform,
      link: linkCheck.normalized,
      scheduledAt: parsedDate,
      durationMin,
      notes: notes.trim(),
    });
  }

  return (
    <div className="app-modal-backdrop" style={{ zIndex: 200 }}>
      <div className="app-modal-panel" style={{ borderRadius: "var(--r)", border: "1px solid var(--g200)" }}>
        <div style={{ background: "var(--navy)", padding: "14px 18px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: "#fff" }}>
              {existingInterview ? "Reschedule Interview" : "Schedule Online Interview"}
            </div>
            <div style={{ fontSize: 13, color: "rgba(255,255,255,.6)", marginTop: 2 }}>
              {learner.firstName} {learner.lastName}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close modal" style={{ background: "rgba(255,255,255,.1)", border: "none", borderRadius: 6, width: 28, height: 28, color: "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <i className="ti ti-x" />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: 18 }}>
          {formError && (
            <div role="alert" style={{ background: "var(--rp)", border: "1px solid #fecaca", color: "var(--red)", borderRadius: "var(--rs)", padding: "9px 12px", fontSize: 14, fontWeight: 600, marginBottom: 12, display: "flex", alignItems: "center", gap: 6 }}>
              <i className="ti ti-alert-circle" style={{ fontSize: 15, flexShrink: 0 }} />
              {formError}
            </div>
          )}

          <div style={{ marginBottom: 12 }}>
            <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "var(--g700)", marginBottom: 5 }}>Platform</label>
            <div style={{ display: "flex", gap: 8 }}>
              {(["meet", "zoom"] as const).map((p) => {
                const active = platform === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => { setPlatform(p); setFormError(""); }}
                    style={{
                      flex: 1, padding: "8px 10px", borderRadius: "var(--rs)", fontSize: 14, fontWeight: 700, cursor: "pointer",
                      border: `1.5px solid ${active ? "var(--navy)" : "var(--g200)"}`,
                      background: active ? "var(--infop)" : "var(--w)",
                      color: active ? "var(--navy)" : "var(--g500)",
                      display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
                    }}
                  >
                    <i className="ti ti-video" style={{ fontSize: 14 }} />
                    {platformLabel(p)}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ marginBottom: 12 }}>
            <label htmlFor="iv-link" style={{ display: "block", fontSize: 13, fontWeight: 700, color: "var(--g700)", marginBottom: 5 }}>
              Meeting Link
            </label>
            <input
              id="iv-link"
              type="text"
              value={link}
              onChange={(e) => { setLink(e.target.value); if (formError) setFormError(""); }}
              placeholder={platform === "meet" ? "https://meet.google.com/abc-defg-hij" : "https://zoom.us/j/1234567890"}
              style={{ width: "100%", padding: "9px 11px", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", fontSize: 16, color: "var(--g900)", outline: "none", fontFamily: "'DM Sans',sans-serif" }}
            />
          </div>

          <div className="two-col-grid" style={{ gap: 10, marginBottom: 12 }}>
            <div>
              <label htmlFor="iv-datetime" style={{ display: "block", fontSize: 13, fontWeight: 700, color: "var(--g700)", marginBottom: 5 }}>
                Date & Time
              </label>
              <input
                id="iv-datetime"
                type="datetime-local"
                min={minDateTimeStr}
                value={dateTimeStr}
                onChange={(e) => { setDateTimeStr(e.target.value); if (formError) setFormError(""); }}
                style={{ width: "100%", padding: "8px 10px", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", fontSize: 16, color: "var(--g900)", outline: "none", fontFamily: "'DM Sans',sans-serif" }}
              />
            </div>
            <div>
              <label htmlFor="iv-duration" style={{ display: "block", fontSize: 13, fontWeight: 700, color: "var(--g700)", marginBottom: 5 }}>
                Duration
              </label>
              <select
                id="iv-duration"
                value={durationMin}
                onChange={(e) => setDurationMin(Number(e.target.value) as InterviewDuration)}
                style={{ width: "100%", padding: "8px 10px", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", fontSize: 16, color: "var(--g900)", background: "var(--w)", outline: "none", fontFamily: "'DM Sans',sans-serif" }}
              >
                <option value={15}>15 min</option>
                <option value={30}>30 min</option>
                <option value={45}>45 min</option>
                <option value={60}>60 min</option>
              </select>
            </div>
          </div>

          <div style={{ marginBottom: 16 }}>
            <label htmlFor="iv-notes" style={{ display: "block", fontSize: 13, fontWeight: 700, color: "var(--g700)", marginBottom: 5 }}>
              Notes <span style={{ fontWeight: 400, color: "var(--g400)" }}>(optional)</span>
            </label>
            <textarea
              id="iv-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Agenda or preparation instructions for the learner..."
              style={{ width: "100%", minHeight: 72, padding: "9px 11px", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", fontSize: 16, color: "var(--g900)", resize: "vertical", outline: "none", fontFamily: "'DM Sans',sans-serif" }}
            />
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button type="button" onClick={onClose} style={{ background: "transparent", color: "var(--g600)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "7px 14px", fontSize: 14, fontWeight: 700, cursor: "pointer" }}>
              Cancel
            </button>
            <button type="submit" disabled={saving} style={{ background: "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "7px 15px", fontSize: 14, fontWeight: 700, cursor: saving ? "not-allowed" : "pointer", display: "flex", alignItems: "center", gap: 5 }}>
              <i className="ti ti-calendar-check" style={{ fontSize: 14 }} />
              {saving ? "Saving…" : existingInterview ? "Save Changes" : "Schedule Interview"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface RoadmapProgressModalProps {
  learner: Learner;
  vaultItems: VaultItem[];
  todayInputStr: string;
  currentUserId: string;
  currentUserName: string;
  onClose: () => void;
  onScheduleInterview?: () => void;
  canScheduleInterview: boolean;
  onResourceAdded: (msg: string) => void;
}

function RoadmapProgressModal({
  learner,
  vaultItems,
  todayInputStr,
  currentUserId,
  currentUserName,
  onClose,
  onScheduleInterview,
  canScheduleInterview,
  onResourceAdded,
}: RoadmapProgressModalProps) {
  const [roadmap, setRoadmap] = useState<AssignedRoadmap | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedVaultId, setSelectedVaultId] = useState("");
  const [resourceDate, setResourceDate] = useState("");
  const [adding, setAdding] = useState(false);
  const [deletingItemId, setDeletingItemId] = useState<string | null>(null);
  const [addError, setAddError] = useState("");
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

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, "roadmaps", learner.id),
      (snap) => {
        setRoadmap(snap.exists() ? (snap.data() as AssignedRoadmap) : null);
        setLoading(false);
      },
      (err) => {
        console.error(err);
        setLoading(false);
      }
    );
    return () => unsub();
  }, [learner.id]);

  const items = roadmap?.items ?? [];
  const doneCount = items.filter((i) => i.status === "done").length;
  const inprogCount = items.filter((i) => i.status === "inprog").length;
  const todoCount = items.filter((i) => !i.status || i.status === "todo").length;
  const pct = items.length > 0 ? Math.round((doneCount / items.length) * 100) : (learner.progress ?? 0);

  const existingTitles = new Set(items.map((i) => i.title.toLowerCase()));
  const availableVault = vaultItems.filter(
    (v) => !items.some((it) => it.id === v.id) && !existingTitles.has(v.title.toLowerCase())
  );

  async function handleAddResource(e: React.FormEvent) {
    e.preventDefault();
    setAddError("");
    const vaultChoice = availableVault.find((v) => v.id === selectedVaultId);
    if (!vaultChoice) {
      setAddError("Please choose a resource from the vault.");
      return;
    }
    if (resourceDate && resourceDate < todayInputStr) {
      setAddError("Target date must be today or in the future.");
      return;
    }
    setAdding(true);
    try {
      await runTransaction(db, async (tx) => {
        const rmRef = doc(db, "roadmaps", learner.id);
        const rmSnap = await tx.get(rmRef);
        if (!rmSnap.exists()) {
          throw new Error("Roadmap has not been assigned yet.");
        }
        const rmData = rmSnap.data() as AssignedRoadmap;
        const currItems: RoadmapItem[] = Array.isArray(rmData.items) ? rmData.items : [];
        const newItem: RoadmapItem = {
          id: `${vaultChoice.id}_${Date.now().toString(36)}`,
          vaultId: vaultChoice.id,
          title: vaultChoice.title,
          type: vaultChoice.type,
          targetDate: resourceDate || "",
          status: "todo",
          ...(vaultChoice.meta ? { meta: vaultChoice.meta } : {}),
          ...(vaultChoice.url && /^https?:\/\//i.test(vaultChoice.url) ? { url: vaultChoice.url } : {}),
          ...(vaultChoice.hasUploadedFile ? { hasUploadedFile: true } : {}),
          ...(vaultChoice.fileName ? { fileName: vaultChoice.fileName } : {}),
          ...(vaultChoice.articleContent ? { articleContent: vaultChoice.articleContent } : {}),
          addedByMentorId: currentUserId,
          addedByMentorName: currentUserName,
        };
        const nextItems = [...currItems, newItem];
        const nextDone = nextItems.filter((i) => i.status === "done").length;
        const nextPct = nextItems.length > 0 ? Math.round((nextDone / nextItems.length) * 100) : 0;
        const nextStatus = nextPct === 100 && nextItems.length > 0 ? "completed" : "roadmap";
        const nextCurrent =
          nextItems.find((i) => i.status === "inprog")?.title ??
          nextItems.find((i) => !i.status || i.status === "todo")?.title ??
          "";

        tx.update(rmRef, { items: nextItems });
        tx.update(doc(db, "learners", learner.id), {
          progress: nextPct,
          status: nextStatus,
          currentItem: nextCurrent,
        });
      });

      setSelectedVaultId("");
      setResourceDate("");
      onResourceAdded(`Added "${vaultChoice.title}" to ${learner.firstName}'s roadmap!`);
    } catch (err) {
      console.error(err);
      setAddError(err instanceof Error ? err.message : "Could not add resource.");
    }
    setAdding(false);
  }

  async function handleDeleteResource(itemId: string, itemTitle: string) {
    setAddError("");
    setDeletingItemId(itemId);
    try {
      await runTransaction(db, async (tx) => {
        const rmRef = doc(db, "roadmaps", learner.id);
        const rmSnap = await tx.get(rmRef);
        if (!rmSnap.exists()) return;
        const rmData = rmSnap.data() as AssignedRoadmap;
        const currItems: RoadmapItem[] = Array.isArray(rmData.items) ? rmData.items : [];
        const nextItems = currItems.filter((i) => i.id !== itemId);
        const nextDone = nextItems.filter((i) => i.status === "done").length;
        const nextPct = nextItems.length > 0 ? Math.round((nextDone / nextItems.length) * 100) : 0;
        const nextStatus = nextPct === 100 && nextItems.length > 0 ? "completed" : "roadmap";
        const nextCurrent =
          nextItems.find((i) => i.status === "inprog")?.title ??
          nextItems.find((i) => !i.status || i.status === "todo")?.title ??
          "";

        tx.update(rmRef, { items: nextItems });
        tx.update(doc(db, "learners", learner.id), {
          progress: nextPct,
          status: nextStatus,
          currentItem: nextCurrent,
        });
      });
      onResourceAdded(`Removed "${itemTitle}" from ${learner.firstName}'s roadmap`);
    } catch (err) {
      console.error(err);
      setAddError(err instanceof Error ? err.message : "Could not delete resource.");
    }
    setDeletingItemId(null);
  }

  return (
    <div onClick={onClose} className="app-modal-backdrop" style={{ zIndex: 200 }}>
      <div onClick={(e) => e.stopPropagation()} className="app-modal-panel" style={{ maxWidth: "min(640px, calc(100vw - 24px))", borderRadius: "var(--r)", border: "1px solid var(--g200)" }}>
        <div style={{ background: "var(--navy)", padding: "14px 18px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: "#fff" }}>Roadmap Progress Review</div>
            <div style={{ fontSize: 13, color: "rgba(255,255,255,.65)", marginTop: 2 }}>
              {learner.firstName} {learner.lastName} · {learner.goal}
              {learner.mentorName ? ` · Mentor: ${learner.mentorName}` : ""}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close progress review" style={{ background: "rgba(255,255,255,.1)", border: "none", borderRadius: 6, width: 32, height: 32, color: "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <i className="ti ti-x" />
          </button>
        </div>

        <div style={{ padding: 18 }}>
          {loading ? (
            <div style={{ padding: 28, textAlign: "center", color: "var(--g400)", fontSize: 15 }}>Loading roadmap progress…</div>
          ) : !roadmap ? (
            <div style={{ padding: 24, textAlign: "center", color: "var(--g400)", fontSize: 15 }}>No assigned roadmap found for this learner.</div>
          ) : (
            <>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <Badge cls={pct === 100 ? "b-done" : "b-rm"}>{pct === 100 ? "Completed" : "On Roadmap"}</Badge>
                  <span style={{ fontSize: 12, fontWeight: 600, color: "var(--g500)" }}>
                    Assigned once (read-only) · Any mentor can add resources
                  </span>
                </div>
                {roadmap.targetDate && (
                  <span style={{ fontSize: 13, color: "var(--g600)", fontWeight: 600 }}>
                    <i className="ti ti-calendar" style={{ marginRight: 4, color: "var(--navy)" }} />
                    Target: {formatDateOnly(roadmap.targetDate)}
                  </span>
                )}
              </div>

              <div style={{ background: "var(--g50)", border: "1px solid var(--g200)", borderRadius: "var(--rs)", padding: "13px 15px", marginBottom: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 7 }}>
                  <span style={{ fontSize: 14, fontWeight: 700, color: "var(--g900)" }}>Completion Progress</span>
                  <span style={{ fontSize: 18, fontWeight: 700, color: pct === 100 ? "var(--green)" : "var(--navy)" }}>{pct}%</span>
                </div>
                <div style={{ height: 9, background: "var(--g200)", borderRadius: 5, overflow: "hidden", marginBottom: 8 }}>
                  <div style={{ width: `${pct}%`, height: "100%", background: pct === 100 ? "var(--green)" : "linear-gradient(90deg,var(--navy),var(--gold))", borderRadius: 5, transition: "width .3s" }} />
                </div>
                <div className="stat-grid-3" style={{ marginBottom: 0 }}>
                  <div style={{ background: "var(--gp)", color: "var(--green)", borderRadius: 6, padding: "7px 10px", fontSize: 13, fontWeight: 700 }}>Done: {doneCount}</div>
                  <div style={{ background: "var(--infop)", color: "var(--info)", borderRadius: 6, padding: "7px 10px", fontSize: 13, fontWeight: 700 }}>In Progress: {inprogCount}</div>
                  <div style={{ background: "var(--w)", border: "1px solid var(--g200)", color: "var(--g600)", borderRadius: 6, padding: "7px 10px", fontSize: 13, fontWeight: 700 }}>To Do: {todoCount}</div>
                </div>
              </div>

              <div style={{ fontSize: 13, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".6px", color: "var(--g400)", marginBottom: 8 }}>
                Assigned Resources ({items.length})
              </div>
              <div style={{ border: "1px solid var(--g200)", borderRadius: "var(--rs)", overflow: "hidden", marginBottom: 14 }}>
                {items.length === 0 && (
                  <div style={{ padding: 16, textAlign: "center", color: "var(--g400)", fontSize: 14 }}>No roadmap items.</div>
                )}
                {items.map((item, idx) => {
                  const st = item.status ?? "todo";
                  const ic = vaultIconColor[item.type] ?? vaultIconColor.link;
                  const statusBadgeCls = st === "done" ? "b-rm" : st === "inprog" ? "b-new" : "b-grey";
                  const statusText = st === "done" ? "Done ✓" : st === "inprog" ? "In Progress" : "To Do";
                  const addedBy = item.addedByMentorName || roadmap.mentorName;
                  return (
                    <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderBottom: idx < items.length - 1 ? "1px solid var(--g100)" : "none", flexWrap: "wrap" }}>
                      <div style={{ width: 28, height: 28, borderRadius: 6, background: ic.bg, color: ic.color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, flexShrink: 0 }}>
                        <i className={`ti ${vaultIcon[item.type] ?? "ti-file"}`} />
                      </div>
                      <div style={{ flex: 1, minWidth: 160 }}>
                        <div style={{ fontSize: 14, fontWeight: 600, color: "var(--g900)" }}>{item.title}</div>
                        <div style={{ fontSize: 12, color: "var(--g400)", marginTop: 1, display: "flex", gap: 6, flexWrap: "wrap" }}>
                          {item.targetDate && <span>Due: {formatDateOnly(item.targetDate)}</span>}
                          {addedBy && <span>{item.targetDate ? "· " : ""}Added by {addedBy}</span>}
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0, flexWrap: "wrap" }}>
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
                            style={{ background: "transparent", color: "var(--navy)", border: "1px solid var(--g200)", borderRadius: 5, padding: "3px 7px", fontSize: 12, fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 3 }}
                          >
                            <i className="ti ti-eye" style={{ fontSize: 12 }} />View
                          </button>
                        )}
                        {item.url && /^https?:\/\//i.test(item.url) && (
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ background: "transparent", color: "var(--info)", border: "1px solid #bfdbfe", borderRadius: 5, padding: "3px 7px", fontSize: 12, fontWeight: 600, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 3 }}
                          >
                            <i className="ti ti-external-link" style={{ fontSize: 11 }} />Open
                          </a>
                        )}
                        <Badge cls={statusBadgeCls}>{statusText}</Badge>
                        <button
                          type="button"
                          disabled={deletingItemId === item.id}
                          onClick={() => void handleDeleteResource(item.id, item.title)}
                          title="Delete resource from roadmap"
                          aria-label={`Delete ${item.title}`}
                          style={{ background: "transparent", border: "1px solid #fecaca", borderRadius: 5, color: "var(--red)", cursor: deletingItemId === item.id ? "wait" : "pointer", padding: "3px 7px", fontSize: 12, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 3 }}
                        >
                          <i className="ti ti-trash" style={{ fontSize: 12 }} />
                          {deletingItemId === item.id ? "…" : "Delete"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Any mentor can add resources once roadmap is assigned */}
              <form onSubmit={handleAddResource} style={{ background: "var(--g50)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "12px 14px", marginBottom: 14 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: "var(--navy)", marginBottom: 8, display: "flex", alignItems: "center", gap: 6 }}>
                  <i className="ti ti-plus" style={{ color: "var(--gold-d)" }} />
                  Add Resource from Vault (you will be notified on completion)
                </div>
                {availableVault.length === 0 ? (
                  <div style={{ fontSize: 13, color: "var(--g500)" }}>All vault resources have already been added to this roadmap.</div>
                ) : (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <select
                      aria-label="Choose vault resource"
                      value={selectedVaultId}
                      onChange={(e) => { setSelectedVaultId(e.target.value); setAddError(""); }}
                      style={{ flex: "1 1 210px", minWidth: 0, padding: "6px 10px", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", fontSize: 16, background: "var(--w)", color: "var(--g900)" }}
                    >
                      <option value="">Select a vault resource…</option>
                      {availableVault.map((v) => (
                        <option key={v.id} value={v.id}>
                          [{v.type.toUpperCase()}] {v.title}
                        </option>
                      ))}
                    </select>
                    <input
                      type="date"
                      aria-label="Target due date"
                      min={todayInputStr}
                      value={resourceDate}
                      onChange={(e) => { setResourceDate(e.target.value); setAddError(""); }}
                      style={{ padding: "5px 8px", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", fontSize: 16, background: "var(--w)", color: "var(--g700)" }}
                    />
                    <button
                      type="submit"
                      disabled={adding || !selectedVaultId}
                      style={{ background: adding || !selectedVaultId ? "var(--g300)" : "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "7px 13px", fontSize: 13, fontWeight: 700, cursor: adding || !selectedVaultId ? "not-allowed" : "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}
                    >
                      <i className="ti ti-plus" style={{ fontSize: 13 }} />
                      {adding ? "Adding…" : "Add Resource"}
                    </button>
                  </div>
                )}
                {addError && (
                  <div role="alert" style={{ marginTop: 8, fontSize: 13, color: "var(--red)", fontWeight: 600 }}>{addError}</div>
                )}
              </form>

              {roadmap.feedback && (
                <div style={{ background: "var(--g50)", border: "1px solid var(--g200)", borderRadius: "var(--rs)", padding: "10px 12px", marginBottom: 10 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", color: "var(--g400)", marginBottom: 4 }}>Mentor Feedback</div>
                  <div style={{ fontSize: 14, color: "var(--g700)", lineHeight: 1.55 }}>{roadmap.feedback}</div>
                </div>
              )}

              {roadmap.notes && (
                <div style={{ background: "var(--gold-p)", border: "1px solid #f0d070", borderRadius: "var(--rs)", padding: "10px 12px" }}>
                  <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", color: "var(--am)", marginBottom: 4 }}>Guidance Note</div>
                  <div style={{ fontSize: 14, color: "var(--g700)", lineHeight: 1.55 }}>{roadmap.notes}</div>
                </div>
              )}
            </>
          )}
        </div>

        <div style={{ padding: "12px 18px", borderTop: "1px solid var(--g100)", display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
          {canScheduleInterview && onScheduleInterview && (
            <button type="button" onClick={onScheduleInterview} style={{ background: "var(--gold)", color: "var(--navy)", border: "none", borderRadius: "var(--rs)", padding: "7px 14px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}>
              <i className="ti ti-video" style={{ fontSize: 14 }} />Schedule Interview
            </button>
          )}
          <button type="button" onClick={onClose} style={{ background: "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "7px 14px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>
            Close
          </button>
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
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────
function MentorDashboard() {
  const today = useToday();
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  // Data
  const [allLearners, setAllLearners] = useState<Learner[]>([]);
  const [vaultItems, setVaultItems] = useState<VaultItem[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [courses, setCourses] = useState<CourseTrack[]>(COURSE_TRACKS);
  const [interviews, setInterviews] = useState<Interview[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [dataLoading, setDataLoading] = useState(true);

  const myLearners = allLearners.filter((l) => l.mentorId === user?.uid);
  const alertLearners = allLearners.filter((l) => l.status === "awaiting-mentor" && !l.mentorId);
  const myInterviews = interviews.filter((iv) => iv.mentorId === user?.uid);
  const unreadNotifCount = notifications.filter((n) => !n.read).length;

  // UI state — derived from ?tab= URL param so sidebar links stay in sync
  const rawTab = searchParams.get("tab");
  const activeTab: "dashboard" | "mylearners" | "alerts" | "notifications" | "vault" | "interviews" =
    rawTab === "mylearners" || rawTab === "alerts" || rawTab === "notifications" || rawTab === "vault" || rawTab === "interviews"
      ? rawTab
      : "dashboard";
  const navigateTab = useCallback(
    (tab: "dashboard" | "mylearners" | "alerts" | "notifications" | "vault" | "interviews") => {
      const target = tab === "dashboard" ? "/mentor/dashboard/" : `/mentor/dashboard/?tab=${tab}`;
      if (typeof window !== "undefined") {
        window.history.pushState(null, "", target);
      } else {
        router.push(target);
      }
    },
    [router]
  );

  // Interview modal & actions
  const [interviewModalTarget, setInterviewModalTarget] = useState<{ learner: Learner; existing?: Interview } | null>(null);
  const [progressModalLearner, setProgressModalLearner] = useState<Learner | null>(null);
  const [interviewSaving, setInterviewSaving] = useState(false);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [interviewActionId, setInterviewActionId] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState("status");
  const [vaultTab, setVaultTab] = useState<"video" | "link" | "pdf" | "article">("video");
  const [todayInputStr] = useState(() => toLocalDateInputValue(new Date()));

  // Wizard state
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardLearner, setWizardLearner] = useState<Learner | null>(null);
  const [wizStep, setWizStep] = useState(1);
  const [feedback, setFeedback] = useState("");
  const [rmVaultTab, setRmVaultTab] = useState<"video" | "link" | "pdf" | "article">("video");
  const [selectedItems, setSelectedItems] = useState<Map<string, RoadmapItem>>(new Map());
  const [rmNotes, setRmNotes] = useState("");
  const [rmTargetDate, setRmTargetDate] = useState("");
  const [sending, setSending] = useState(false);
  const [savingFeedback, setSavingFeedback] = useState(false);
  const [sent, setSent] = useState(false);

  // Toast
  const [toastMsg, setToastMsg] = useState("");
  const [toastVisible, setToastVisible] = useState(false);

  // Resource viewer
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
    try {
      const [learnersSnap, vaultSnap, questionsSnap, interviewsSnap, coursesSnap] = await Promise.all([
        getDocs(collection(db, "learners")),
        getDocs(collection(db, "vault")),
        getDocs(query(collection(db, "questions"), orderBy("order"))),
        getDocs(collection(db, "interviews")),
        getDocs(collection(db, "courses")),
      ]);

      const loadedCourses = coursesSnap.empty
        ? COURSE_TRACKS
        : coursesSnap.docs
            .map(d => normalizeCourseDoc(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.title.localeCompare(b.title));
      setCourses(loadedCourses);

      setAllLearners(learnersSnap.docs.map(d => ({ id: d.id, ...d.data() } as Learner)));
      setVaultItems(
        vaultSnap.docs
          .map(d => normalizeVaultDoc(d.id, d.data() as Record<string, unknown>))
          .filter(v => v.active !== false)
      );
      setQuestions(
        questionsSnap.docs.map(d => {
          const raw = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            type: raw.type === "mcq" ? "mcq" : "written",
            question: String(raw.question ?? raw.text ?? ""),
            interest: typeof raw.interest === "string" ? raw.interest : "general",
            choices: Array.isArray(raw.choices) ? (raw.choices as string[]) : undefined,
            correctIndex: typeof raw.correctIndex === "number" ? raw.correctIndex : undefined,
            order: typeof raw.order === "number" ? raw.order : 999,
          };
        })
      );

      const loadedInterviews = interviewsSnap.docs.map(d => ({ id: d.id, ...d.data() } as Interview));
      loadedInterviews.sort((a, b) => {
        const aActive = a.status === "scheduled" || a.status === "rescheduled" ? 0 : 1;
        const bActive = b.status === "scheduled" || b.status === "rescheduled" ? 0 : 1;
        if (aActive !== bActive) return aActive - bActive;
        const aMs = toDateSafe(a.scheduledAt)?.getTime() ?? 0;
        const bMs = toDateSafe(b.scheduledAt)?.getTime() ?? 0;
        return aActive === 0 ? aMs - bMs : bMs - aMs;
      });
      setInterviews(loadedInterviews);
    } catch (e) {
      console.error(e);
    }
    setDataLoading(false);
  }, [user]);

  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadData();
    });
    return () => { active = false; };
  }, [authLoading, user, loadData]);

  useEffect(() => {
    if (authLoading || !user || user.role !== "mentor") return;

    const unsubLearners = onSnapshot(
      collection(db, "learners"),
      (snap) => {
        setAllLearners(snap.docs.map(d => ({ id: d.id, ...d.data() } as Learner)));
      },
      (e) => console.error(e)
    );

    const unsubInterviews = onSnapshot(
      collection(db, "interviews"),
      (snap) => {
        const loadedInterviews = snap.docs.map(d => ({ id: d.id, ...d.data() } as Interview));
        loadedInterviews.sort((a, b) => {
          const aActive = a.status === "scheduled" || a.status === "rescheduled" ? 0 : 1;
          const bActive = b.status === "scheduled" || b.status === "rescheduled" ? 0 : 1;
          if (aActive !== bActive) return aActive - bActive;
          const aMs = toDateSafe(a.scheduledAt)?.getTime() ?? 0;
          const bMs = toDateSafe(b.scheduledAt)?.getTime() ?? 0;
          return aActive === 0 ? aMs - bMs : bMs - aMs;
        });
        setInterviews(loadedInterviews);
      },
      (e) => console.error(e)
    );

    const unsubVault = onSnapshot(
      collection(db, "vault"),
      (snap) => {
        setVaultItems(
          snap.docs
            .map(d => normalizeVaultDoc(d.id, d.data() as Record<string, unknown>))
            .filter(v => v.active !== false)
        );
      },
      (e) => console.error(e)
    );

    const unsubNotifications = onSnapshot(
      query(collection(db, "notifications"), where("userId", "==", user.uid)),
      (snap) => {
        const loaded = snap.docs.map(d => ({ id: d.id, ...d.data() } as AppNotification));
        loaded.sort((a, b) => {
          const aMs = toDateSafe(a.createdAt)?.getTime() ?? 0;
          const bMs = toDateSafe(b.createdAt)?.getTime() ?? 0;
          return bMs - aMs;
        });
        setNotifications(loaded);
      },
      (e) => console.error(e)
    );

    return () => {
      unsubLearners();
      unsubInterviews();
      unsubVault();
      unsubNotifications();
    };
  }, [authLoading, user]);

  useEffect(() => {
    if (!authLoading && (!user || user.role !== "mentor")) router.replace("/login/");
  }, [authLoading, user, router]);

  if (authLoading || !user || user.role !== "mentor") return null;

  // ── Wizard helpers ────────────────────────────────────────────────────────
  function openLearnerAction(learner: Learner) {
    if (learner.status === "roadmap" || learner.status === "completed") {
      setProgressModalLearner(learner);
      return;
    }
    openWizard(learner);
  }

  function openWizard(learner: Learner) {
    if (learner.status === "roadmap" || learner.status === "completed") {
      setProgressModalLearner(learner);
      return;
    }
    setWizardLearner(learner);
    setFeedback(learner.mentorFeedback ?? "");
    setSelectedItems(new Map());
    setRmNotes("");
    setRmTargetDate("");
    const initialStep = learner.status === "awaiting-interview"
      ? (hasCompletedInterview(learner.id) ? 5 : 4)
      : 1;
    setWizStep(initialStep);
    setSent(false);
    setWizardOpen(true);
  }

  async function saveFeedback(): Promise<boolean> {
    if (!wizardLearner || !feedback.trim()) return false;
    setSavingFeedback(true);
    try {
      const nextStatus = wizardLearner.status === "awaiting-feedback" ? "awaiting-interview" : wizardLearner.status;
      await updateDoc(doc(db, "learners", wizardLearner.id), {
        mentorFeedback: feedback.trim(),
        status: nextStatus,
      });
      setWizardLearner((prev) => (prev ? { ...prev, mentorFeedback: feedback.trim(), status: nextStatus } : prev));
      showToast("Feedback saved! Next: schedule the online interview.");
      setSavingFeedback(false);
      return true;
    } catch (e) {
      console.error(e);
      showToast("Could not save feedback. Please try again.");
      setSavingFeedback(false);
      return false;
    }
  }

  function closeWizard() {
    setWizardOpen(false);
    setWizardLearner(null);
  }

  function toggleVaultItem(item: VaultItem) {
    const next = new Map(selectedItems);
    if (next.has(item.id)) {
      next.delete(item.id);
    } else {
      next.set(item.id, {
        id: item.id,
        vaultId: item.id,
        title: item.title,
        type: item.type,
        targetDate: "",
        ...(item.meta ? { meta: item.meta } : {}),
        ...(item.url && /^https?:\/\//i.test(item.url) ? { url: item.url } : {}),
        ...(item.hasUploadedFile ? { hasUploadedFile: true } : {}),
        ...(item.fileName ? { fileName: item.fileName } : {}),
        ...(item.articleContent ? { articleContent: item.articleContent } : {}),
      });
    }
    setSelectedItems(next);
  }

  function updateItemDate(id: string, date: string) {
    const next = new Map(selectedItems);
    const item = next.get(id);
    if (item) { next.set(id, { ...item, targetDate: date }); setSelectedItems(next); }
  }

  function removeItem(id: string) {
    const next = new Map(selectedItems);
    next.delete(id);
    setSelectedItems(next);
  }

  async function sendRoadmap() {
    if (!wizardLearner) return;
    if (wizardLearner.status !== "awaiting-interview") {
      showToast(
        wizardLearner.status === "awaiting-feedback"
          ? "Save feedback and complete the interview first."
          : "Roadmap can only be assigned once."
      );
      return;
    }
    if (!hasCompletedInterview(wizardLearner.id)) {
      showToast("Complete an online interview first before assigning the roadmap.");
      return;
    }
    const hasPastItemDate = Array.from(selectedItems.values()).some(
      (item) => item.targetDate && item.targetDate < todayInputStr
    );
    if (hasPastItemDate || (rmTargetDate && rmTargetDate < todayInputStr)) {
      showToast("Target dates cannot be in the past.");
      return;
    }
    setSending(true);
    try {
      const batch = writeBatch(db);
      const itemsList = Array.from(selectedItems.values()).map((item) => ({
        ...item,
        status: "todo" as const,
        addedByMentorId: user!.uid,
        addedByMentorName: user!.displayName ?? "Mentor",
      }));
      batch.set(doc(db, "roadmaps", wizardLearner.id), {
        learnerId: wizardLearner.id,
        learnerName: `${wizardLearner.firstName} ${wizardLearner.lastName}`,
        mentorId: user!.uid,
        mentorName: user!.displayName,
        feedback: feedback.trim(),
        items: itemsList,
        notes: rmNotes,
        targetDate: rmTargetDate,
        createdAt: serverTimestamp(),
        status: "active",
      });
      batch.update(doc(db, "learners", wizardLearner.id), {
        status: "roadmap",
        mentorId: user!.uid,
        mentorName: user!.displayName,
        mentorFeedback: feedback.trim(),
        progress: 0,
        currentItem: itemsList.length > 0 ? itemsList[0].title : "",
      });
      batch.set(
        doc(collection(db, "notifications")),
        buildNotificationPayload({
          userId: wizardLearner.id,
          fromId: user!.uid,
          type: "review_done",
          title: "Roadmap ready",
          message: "Your assessment was reviewed and your roadmap is ready",
          refType: "roadmap",
          refId: wizardLearner.id,
        })
      );
      await batch.commit();
      setSent(true);
      showToast(`Roadmap sent to ${wizardLearner.firstName}!`);
      loadData();
    } catch (e) {
      console.error(e);
      showToast("Could not send roadmap. Please try again.");
    }
    setSending(false);
  }

  async function connectLearner(learner: Learner) {
    try {
      const ref = doc(db, "learners", learner.id);
      const mentorLabel = user!.displayName ?? "Your mentor";
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (snap.data()?.mentorId) throw new Error("already-taken");
        tx.update(ref, { mentorId: user!.uid, mentorName: user!.displayName, status: "awaiting-feedback" });
        const notifRef = doc(collection(db, "notifications"));
        tx.set(
          notifRef,
          buildNotificationPayload({
            userId: learner.id,
            fromId: user!.uid,
            type: "mentor_connected",
            title: "Mentor connected",
            message: `Mentor ${mentorLabel} connected with you`,
            refType: "mentor",
            refId: user!.uid,
          })
        );
      });
      showToast(`Connected with ${learner.firstName}!`);
      loadData();
    } catch (e) {
      console.error(e);
      showToast((e as Error).message === "already-taken" ? "Another mentor already connected with this learner" : "Could not connect. Try again.");
      loadData();
    }
  }

  function activeInterviewFor(learnerId: string): Interview | undefined {
    return interviews.find(
      (iv) => iv.learnerId === learnerId && iv.mentorId === user?.uid && (iv.status === "scheduled" || iv.status === "rescheduled")
    );
  }

  function hasCompletedInterview(learnerOrId: string | Learner): boolean {
    const target = typeof learnerOrId === "string"
      ? allLearners.find((x) => x.id === learnerOrId)
      : learnerOrId;
    const learnerId = typeof learnerOrId === "string" ? learnerOrId : learnerOrId.id;
    const subMs = toDateSafe(target?.submittedAt)?.getTime() ?? 0;
    return interviews.some((iv) => {
      if (iv.learnerId !== learnerId || iv.status !== "completed") return false;
      if (!subMs) return true;
      const ivMs = toDateSafe(iv.updatedAt)?.getTime() ?? toDateSafe(iv.scheduledAt)?.getTime() ?? 0;
      return ivMs >= subMs;
    });
  }

  function canScheduleForLearner(learner: Learner): boolean {
    if (learner.status === "onboarding" || learner.status === "awaiting-mentor") return false;
    if (learner.status === "awaiting-feedback" && learner.mentorId === user?.uid) return false;
    return true;
  }

  async function markAllNotificationsRead() {
    const unread = notifications.filter((n) => !n.read);
    if (unread.length === 0) return;
    try {
      await Promise.all(unread.map((n) => updateDoc(doc(db, "notifications", n.id), { read: true })));
      showToast("All notifications marked as read");
    } catch (e) {
      console.error(e);
    }
  }

  async function handleSaveInterview(data: {
    platform: InterviewPlatform;
    link: string;
    scheduledAt: Date;
    durationMin: InterviewDuration;
    notes: string;
  }) {
    if (!interviewModalTarget || !user) return;
    const { learner, existing } = interviewModalTarget;
    if (!existing && activeInterviewFor(learner.id)) {
      showToast("This learner already has an active interview.");
      return;
    }

    setInterviewSaving(true);
    try {
      const batch = writeBatch(db);
      const { formatted } = formatInterviewTime(data.scheduledAt);
      const platName = platformLabel(data.platform);
      const learnerFullName = `${learner.firstName} ${learner.lastName}`.trim();

      if (existing) {
        const ivRef = doc(db, "interviews", existing.id);
        batch.update(ivRef, {
          platform: data.platform,
          link: data.link,
          scheduledAt: Timestamp.fromDate(data.scheduledAt),
          durationMin: data.durationMin,
          notes: data.notes,
          status: "rescheduled",
          learnerConfirmed: false,
          learnerConfirmedAt: null,
          updatedAt: serverTimestamp(),
        });
        batch.set(
          doc(collection(db, "notifications")),
          buildNotificationPayload({
            userId: learner.id,
            fromId: user.uid,
            type: "interview_rescheduled",
            title: "Interview rescheduled",
            message: `Interview rescheduled: ${formatted} on ${platName} — ${data.link}`,
            refType: "interview",
            refId: existing.id,
          })
        );
      } else {
        const ivRef = doc(collection(db, "interviews"));
        batch.set(ivRef, {
          learnerId: learner.id,
          learnerName: learnerFullName,
          mentorId: user.uid,
          mentorName: user.displayName ?? "Mentor",
          platform: data.platform,
          link: data.link,
          scheduledAt: Timestamp.fromDate(data.scheduledAt),
          durationMin: data.durationMin,
          notes: data.notes,
          status: "scheduled",
          learnerConfirmed: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(
          doc(collection(db, "notifications")),
          buildNotificationPayload({
            userId: learner.id,
            fromId: user.uid,
            type: "interview_scheduled",
            title: "Interview scheduled",
            message: `Interview scheduled: ${formatted} on ${platName}`,
            refType: "interview",
            refId: ivRef.id,
          })
        );
      }

      await batch.commit();
      setInterviewModalTarget(null);
      showToast(existing ? `Interview rescheduled for ${learner.firstName}!` : `Interview scheduled for ${learner.firstName}!`);
      await loadData();
    } catch (e) {
      console.error(e);
      showToast("Could not save interview. Please try again.");
    }
    setInterviewSaving(false);
  }

  async function handleCancelInterview(iv: Interview) {
    if (!user) return;
    setInterviewActionId(iv.id);
    try {
      const batch = writeBatch(db);
      const { formatted } = formatInterviewTime(iv.scheduledAt);
      batch.update(doc(db, "interviews", iv.id), {
        status: "cancelled",
        updatedAt: serverTimestamp(),
      });
      batch.set(
        doc(collection(db, "notifications")),
        buildNotificationPayload({
          userId: iv.learnerId,
          fromId: user.uid,
          type: "interview_cancelled",
          title: "Interview cancelled",
          message: `Your interview scheduled for ${formatted} was cancelled by ${user.displayName ?? "your mentor"}.`,
          refType: "interview",
          refId: iv.id,
        })
      );
      await batch.commit();
      setConfirmCancelId(null);
      showToast("Interview cancelled.");
      await loadData();
    } catch (e) {
      console.error(e);
      showToast("Could not cancel interview. Please try again.");
    }
    setInterviewActionId(null);
  }

  async function handleCompleteInterview(iv: Interview) {
    if (!user) return;
    setInterviewActionId(iv.id);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, "interviews", iv.id), {
        status: "completed",
        updatedAt: serverTimestamp(),
      });
      batch.set(
        doc(collection(db, "notifications")),
        buildNotificationPayload({
          userId: iv.learnerId,
          fromId: user.uid,
          type: "interview_completed",
          title: "Interview completed",
          message: `Your interview with ${user.displayName ?? "your mentor"} has been marked completed.`,
          refType: "interview",
          refId: iv.id,
        })
      );
      await batch.commit();
      showToast("Interview marked completed!");
      await loadData();
    } catch (e) {
      console.error(e);
      showToast("Could not mark interview completed. Please try again.");
    }
    setInterviewActionId(null);
  }

  // ── Stat counts ───────────────────────────────────────────────────────────
  const awaitingAction = myLearners.filter(l => l.status === "awaiting-feedback" || l.status === "awaiting-interview").length;
  const onRoadmap = myLearners.filter(l => l.status === "roadmap").length;
  const completed = myLearners.filter(l => l.status === "completed").length;

  // ── Sorted learners ───────────────────────────────────────────────────────
  const sortLearnerList = (list: Learner[]) =>
    [...list].sort((a, b) => {
      if (sortBy === "name") return `${a.firstName}${a.lastName}`.localeCompare(`${b.firstName}${b.lastName}`);
      if (sortBy === "prog") return b.progress - a.progress;
      const order: Record<string, number> = { "awaiting-feedback": 0, "awaiting-interview": 1, roadmap: 2, completed: 3 };
      return (order[a.status] ?? 4) - (order[b.status] ?? 4);
    });

  const sortedLearners = sortLearnerList(myLearners);
  const allActiveLearners = sortLearnerList(allLearners.filter((l) => l.status !== "onboarding"));
  const allProgressLearners = allLearners.filter((l) => l.status === "roadmap" || l.status === "completed");

  const filteredVault = vaultItems.filter(v => v.type === vaultTab);
  const filteredRmVault = vaultItems.filter(v => v.type === rmVaultTab);

  // ── Status badge helper ───────────────────────────────────────────────────
  function statusBadge(status: string, learnerId?: string) {
    if (status === "awaiting-feedback") return <Badge cls="b-wait">Awaiting Feedback</Badge>;
    if (status === "awaiting-interview") {
      return learnerId && hasCompletedInterview(learnerId)
        ? <Badge cls="b-wait">Ready for Roadmap</Badge>
        : <Badge cls="b-new">Awaiting Interview</Badge>;
    }
    if (status === "roadmap") return <Badge cls="b-rm">On Roadmap</Badge>;
    if (status === "completed") return <Badge cls="b-done">Completed</Badge>;
    return <Badge cls="b-grey">{status}</Badge>;
  }

  const tabTitles: Record<string, string> = { dashboard: "Dashboard", mylearners: "My Learners", interviews: "Interviews", notifications: "Notifications", alerts: "New Submissions", vault: "Content Vault" };
  const tabSubs: Record<string, string> = {
    dashboard: `Welcome back, ${user.displayName ?? "Mentor"}`,
    mylearners: "Your assigned learners & all learners progress",
    interviews: "Schedule and manage online interviews with any learner",
    notifications: "Resource completions and learner activity updates",
    alerts: "Learners awaiting a mentor — first to connect wins",
    vault: "Browse all available learning resources",
  };

  // ── Step validity ─────────────────────────────────────────────────────────
  const hasInvalidRoadmapDates = () => {
    if (rmTargetDate && rmTargetDate < todayInputStr) return true;
    return Array.from(selectedItems.values()).some(
      (item) => Boolean(item.targetDate && item.targetDate < todayInputStr)
    );
  };

  const canProceed = () => {
    if (wizStep === 3 && (!feedback.trim() || savingFeedback)) return false;
    if (wizStep === 4 && (!wizardLearner || !hasCompletedInterview(wizardLearner.id))) return false;
    if (wizStep === 5 && (selectedItems.size === 0 || hasInvalidRoadmapDates())) return false;
    return true;
  };

  async function handleWizardNext() {
    if (!canProceed()) return;
    if (wizStep === 3 && wizardLearner) {
      const needsSave =
        wizardLearner.status === "awaiting-feedback" ||
        feedback.trim() !== (wizardLearner.mentorFeedback ?? "").trim();
      if (needsSave) {
        const ok = await saveFeedback();
        if (!ok) return;
      }
      setWizStep(4);
      return;
    }
    setWizStep((s) => s + 1);
  }

  // ── Render wizard step content ────────────────────────────────────────────
  function WizardStepContent() {
    const l = wizardLearner!;
    const fullName = `${l.firstName} ${l.lastName}`;
    const learnerInterest = resolveCourseInterest(l.interest, l.goal, courses);
    const learnerCourse = getCourseTrack(learnerInterest, courses);

    if (wizStep === 1) return (
      <div>
        <div style={{ fontSize: 16, fontWeight: 700, color: "var(--navy)", marginBottom: 14 }}>Learner Profile</div>
        <div className="two-col-grid" style={{ gap: 14, marginBottom: 14 }}>
          {[
            ["Full Name", fullName],
            ["Career Goal", l.goal || "—"],
            ["Course Interest", l.courseTitle || learnerCourse.title],
            ["Username", `@${l.username}`],
            ["Email", l.email],
          ].map(([label, value]) => (
            <div key={label} style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--rs)", padding: "13px 14px" }}>
              <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".6px", color: "var(--g400)", marginBottom: 5 }}>{label}</div>
              <div style={{ fontSize: 15, color: "var(--g900)", fontWeight: 500 }}>{value}</div>
            </div>
          ))}
        </div>
        <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--rs)", padding: "13px 14px", marginBottom: 14 }}>
          <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".6px", color: "var(--g400)", marginBottom: 8 }}>Current Skills</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
            {(l.skills ?? []).length > 0
              ? l.skills.map(s => <span key={s} style={{ background: "var(--navy)", color: "var(--gold)", padding: "3px 9px", borderRadius: 10, fontSize: 13, fontWeight: 600 }}>{s}</span>)
              : <span style={{ color: "var(--g400)", fontSize: 14 }}>No skills listed</span>}
          </div>
        </div>
        <div style={{ background: "var(--infop)", border: "1px solid #bfdbfe", borderRadius: "var(--rs)", padding: "11px 13px", fontSize: 14, color: "var(--info)", display: "flex", alignItems: "center", gap: 8 }}>
          <i className="ti ti-info-circle" style={{ flexShrink: 0 }} />
          Review the learner&apos;s background carefully before proceeding to their assessment answers.
        </div>
      </div>
    );

    if (wizStep === 2) {
      const answerMap = new Map<string, AssessmentAnswer>();
      (l.assessmentAnswers ?? []).forEach((ans) => {
        if (ans && ans.questionId) answerMap.set(ans.questionId, ans);
      });
      const baseQuestions = filterQuestionsForInterest(questions, learnerInterest);
      const qIds = new Set(baseQuestions.map((q) => q.id));
      const extraAnswered: Question[] = (l.assessmentAnswers ?? [])
        .filter((ans) => ans.questionId && !qIds.has(ans.questionId))
        .map((ans, idx) => ({
          id: ans.questionId,
          type: ans.type === "mcq" ? "mcq" : "written",
          question: ans.question || "Assessment Question",
          interest: ans.interest || "general",
          order: 1000 + idx,
        }));
      const reviewQuestions = [...baseQuestions, ...extraAnswered];

      return (
      <div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: "var(--navy)" }}>Assessment Responses</div>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "4px 10px", borderRadius: 16, fontSize: 12, fontWeight: 700, background: learnerCourse.badgeBg, color: learnerCourse.badgeColor }}>
            <i className={`ti ${learnerCourse.icon}`} style={{ fontSize: 13 }} />
            {learnerCourse.title}
          </span>
        </div>
        <div style={{ display: "flex", gap: 12, marginBottom: 10, flexWrap: "wrap" }}>
          {[
            { bg: "var(--infop)", border: "var(--info)", label: "Learner's answer" },
            { bg: "var(--gp)", border: "var(--green)", label: "Correct answer" },
            { bg: "var(--gp)", border: "var(--green)", label: "Both match ✓" },
          ].map(leg => (
            <div key={leg.label} style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 13, color: "var(--g500)" }}>
              <div style={{ width: 11, height: 11, borderRadius: 3, background: leg.bg, border: `1.5px solid ${leg.border}`, flexShrink: 0 }} />
              {leg.label}
            </div>
          ))}
        </div>
        {reviewQuestions.length === 0 && <p style={{ color: "var(--g400)", fontSize: 15 }}>No assessment questions found.</p>}
        {reviewQuestions.map((q, qi) => {
          const recorded = answerMap.get(q.id);
          const qTrack = getCourseTrack(q.interest, courses);
          return (
          <div key={q.id} style={{ background: "var(--w)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "13px 14px", marginBottom: 10 }}>
            <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".7px", color: "var(--g400)", marginBottom: 4, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <span>{q.type === "mcq" ? "Multiple Choice" : "Written"} · Q{qi + 1}</span>
              <span style={{ padding: "1px 7px", borderRadius: 4, background: qTrack.badgeBg, color: qTrack.badgeColor }}>{qTrack.shortLabel}</span>
            </div>
            <div style={{ fontSize: 15, fontWeight: 600, color: "var(--g900)", lineHeight: 1.5, marginBottom: 8 }}>{q.question}</div>
            {q.type === "mcq" && q.choices && (
              <div className="two-col-grid" style={{ gap: 4 }}>
                {q.choices.map((ch, ci) => {
                  const isCorrect = ci === q.correctIndex;
                  const isLearnerChoice = typeof recorded?.answer === "number" && recorded.answer === ci;
                  const matched = isCorrect && isLearnerChoice;
                  const borderColor = matched || isCorrect ? "var(--green)" : isLearnerChoice ? "var(--info)" : "var(--g200)";
                  const bgColor = matched || isCorrect ? "var(--gp)" : isLearnerChoice ? "var(--infop)" : "transparent";
                  const textColor = matched || isCorrect ? "var(--green)" : isLearnerChoice ? "var(--info)" : "var(--g500)";
                  return (
                    <div key={ci} style={{ display: "flex", alignItems: "center", gap: 6, padding: "5px 9px", borderRadius: 5, fontSize: 14, border: `1.5px solid ${borderColor}`, background: bgColor, color: textColor, fontWeight: isCorrect || isLearnerChoice ? 600 : 400 }}>
                      <span style={{ fontSize: 12, fontWeight: 700 }}>{String.fromCharCode(65 + ci)}.</span>
                      <span>{ch}</span>
                      {(isCorrect || isLearnerChoice) && (
                        <span style={{ marginLeft: "auto", fontSize: 11, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 3 }}>
                          {matched ? "Match ✓" : isCorrect ? "Key ✓" : "Selected"}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {q.type === "written" && (
              <div style={{ background: recorded?.answer ? "var(--infop)" : "var(--g50)", border: `1px solid ${recorded?.answer ? "#bfdbfe" : "var(--g200)"}`, borderRadius: 5, padding: "9px 11px", fontSize: 14, color: "var(--g800)", lineHeight: 1.65, fontStyle: recorded?.answer ? "normal" : "italic" }}>
                {typeof recorded?.answer === "string" && recorded.answer.trim() ? recorded.answer : "No written response recorded yet."}
              </div>
            )}
          </div>
          );
        })}
      </div>
      );
    }

    if (wizStep === 3) {
      const feedbackSaved = wizardLearner?.status === "awaiting-interview";
      const interviewDone = hasCompletedInterview(l.id);
      const activeIv = activeInterviewFor(l.id);
      return (
        <div>
          <div style={{ fontSize: 16, fontWeight: 700, color: "var(--navy)", marginBottom: 14 }}>Write Your Feedback</div>
          <div style={{ background: "var(--w)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", overflow: "hidden" }}>
            <div style={{ padding: "11px 13px", background: "var(--g50)", borderBottom: "1px solid var(--g100)", fontSize: 13, fontWeight: 700, color: "var(--g700)", display: "flex", alignItems: "center", gap: 6 }}>
              <i className="ti ti-message-circle" style={{ color: "var(--navy)" }} />
              Mentor Feedback — visible to you and admin only.
            </div>
            <textarea
              value={feedback}
              onChange={e => setFeedback(e.target.value)}
              placeholder="e.g. Aditya has a strong technical background but needs to develop stakeholder communication skills..."
              style={{ width: "100%", padding: "12px 13px", border: "none", fontFamily: "'DM Sans',sans-serif", fontSize: 16, color: "var(--g900)", resize: "vertical", minHeight: 120, outline: "none", background: "var(--w)" }}
            />
          </div>

          <div style={{ marginTop: 12, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", background: feedbackSaved ? "var(--gp)" : "var(--infop)", border: `1px solid ${feedbackSaved ? "#bbf7d0" : "#bfdbfe"}`, borderRadius: "var(--rs)", padding: "10px 13px" }}>
            <div style={{ fontSize: 13, color: feedbackSaved ? "var(--green)" : "var(--info)", fontWeight: 600 }}>
              {feedbackSaved
                ? interviewDone
                  ? "Feedback saved and interview completed — proceed to Interview / Roadmap."
                  : activeIv
                    ? "Feedback saved. Proceed to Step 4 (Interview) to manage your scheduled session."
                    : "Feedback saved! Click Next → to schedule the online interview in Step 4."
                : "Write your feedback, then click Save Feedback or Next → to unlock Step 4 (Online Interview)."}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                disabled={!feedback.trim() || savingFeedback}
                onClick={() => void saveFeedback()}
                style={{ background: !feedback.trim() || savingFeedback ? "var(--g300)" : "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "6px 13px", fontSize: 13, fontWeight: 700, cursor: !feedback.trim() || savingFeedback ? "not-allowed" : "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}
              >
                <i className="ti ti-check" style={{ fontSize: 13 }} />
                {savingFeedback ? "Saving…" : feedbackSaved ? "Update Feedback" : "Save Feedback"}
              </button>
              {feedbackSaved && !interviewDone && (
                <button
                  type="button"
                  onClick={() => setWizStep(4)}
                  style={{ background: "var(--gold)", color: "var(--navy)", border: "none", borderRadius: "var(--rs)", padding: "6px 13px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}
                >
                  <i className="ti ti-video" style={{ fontSize: 13 }} />
                  {activeIv ? "View Interview Step" : "Go to Interview"}
                </button>
              )}
            </div>
          </div>

          <div style={{ background: "var(--gold-p)", border: "1px solid #f0d070", borderRadius: "var(--rs)", padding: "13px 14px", marginTop: 14 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: "var(--am)", marginBottom: 7, display: "flex", alignItems: "center", gap: 5 }}>
              <i className="ti ti-bulb" style={{ color: "var(--am)" }} />What to cover in feedback
            </div>
            {["Note the learner's strengths based on their assessment", "Identify specific skill gaps you observed", "Set expectations for the roadmap ahead", "Note any concerns about time commitment or focus areas"].map(tip => (
              <div key={tip} style={{ fontSize: 14, color: "var(--g700)", padding: "3px 0", display: "flex", alignItems: "flex-start", gap: 6, lineHeight: 1.5 }}>
                <span style={{ width: 5, height: 5, borderRadius: "50%", background: "var(--gold-d)", flexShrink: 0, marginTop: 5 }} />
                {tip}
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (wizStep === 4) {
      const activeIv = activeInterviewFor(l.id);
      const completedIv = interviews.find((iv) => iv.learnerId === l.id && iv.status === "completed");
      const validActiveLink = activeIv ? validateMeetingLink(activeIv.platform, activeIv.link) : null;
      return (
        <div>
          <div style={{ fontSize: 16, fontWeight: 700, color: "var(--navy)", marginBottom: 4 }}>Online Interview</div>
          <div style={{ fontSize: 14, color: "var(--g500)", marginBottom: 14 }}>
            Schedule and complete a 1-on-1 online interview with {l.firstName} before building their one-time roadmap.
          </div>

          {completedIv ? (
            <div style={{ background: "var(--gp)", border: "1.5px solid #86efac", borderRadius: "var(--r)", padding: "18px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <i className="ti ti-circle-check" style={{ fontSize: 28, color: "var(--green)", flexShrink: 0 }} />
                <div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: "var(--green)" }}>Online Interview Completed ✓</div>
                  <div style={{ fontSize: 14, color: "var(--g700)", marginTop: 3 }}>
                    {platformLabel(completedIv.platform)} · {formatInterviewTime(completedIv.scheduledAt).formatted} · {completedIv.durationMin} min
                  </div>
                  <div style={{ fontSize: 13, color: "var(--g600)", marginTop: 4 }}>
                    Click <b>Next →</b> below to build and send the roadmap.
                  </div>
                </div>
              </div>
              {!activeIv && (
                <button
                  type="button"
                  onClick={() => setInterviewModalTarget({ learner: l })}
                  style={{ background: "var(--w)", color: "var(--navy)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "7px 13px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}
                >
                  <i className="ti ti-video" style={{ fontSize: 14 }} />
                  Schedule Follow-up Interview
                </button>
              )}
            </div>
          ) : activeIv ? (
            <div style={{ background: "var(--w)", border: "1.5px solid var(--navy)", borderRadius: "var(--r)", padding: "18px" }}>
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <Badge cls="b-new">{platformLabel(activeIv.platform)}</Badge>
                    <Badge cls={activeIv.status === "rescheduled" ? "b-wait" : "b-rm"}>
                      {activeIv.status === "rescheduled" ? "Rescheduled" : "Scheduled"}
                    </Badge>
                    <span style={{ fontSize: 13, fontWeight: 600, color: activeIv.learnerConfirmed ? "var(--green)" : "var(--g500)" }}>
                      {activeIv.learnerConfirmed ? "Learner confirmed ✓" : "Awaiting learner confirmation"}
                    </span>
                  </div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: "var(--navy)", marginTop: 8, display: "flex", alignItems: "center", gap: 6 }}>
                    <i className="ti ti-calendar-event" style={{ fontSize: 16 }} />
                    {formatInterviewTime(activeIv.scheduledAt).formatted} · {activeIv.durationMin} min
                  </div>
                  {activeIv.notes && (
                    <div style={{ marginTop: 8, fontSize: 14, color: "var(--g700)", background: "var(--g50)", border: "1px solid var(--g200)", borderRadius: "var(--rs)", padding: "8px 11px" }}>
                      {activeIv.notes}
                    </div>
                  )}
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  {validActiveLink?.valid && validActiveLink.normalized && (
                    <a
                      href={validActiveLink.normalized}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ background: "var(--navy)", color: "#fff", borderRadius: "var(--rs)", padding: "7px 13px", fontSize: 13, fontWeight: 700, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 5 }}
                    >
                      <i className="ti ti-external-link" style={{ fontSize: 13 }} />Join Meeting
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setInterviewModalTarget({ learner: l, existing: activeIv })}
                    style={{ background: "var(--gold-p)", color: "var(--navy)", border: "1.5px solid var(--gold)", borderRadius: "var(--rs)", padding: "7px 13px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}
                  >
                    <i className="ti ti-calendar-repeat" style={{ fontSize: 13 }} />Reschedule
                  </button>
                  <button
                    type="button"
                    disabled={interviewActionId === activeIv.id}
                    onClick={() => void handleCompleteInterview(activeIv)}
                    style={{ background: "var(--green)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "7px 14px", fontSize: 13, fontWeight: 700, cursor: interviewActionId === activeIv.id ? "wait" : "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}
                  >
                    <i className="ti ti-circle-check" style={{ fontSize: 14 }} />
                    {interviewActionId === activeIv.id ? "Completing…" : "Mark Completed"}
                  </button>
                </div>
              </div>
              <div style={{ marginTop: 12, fontSize: 13, color: "var(--am)", fontWeight: 600 }}>
                After completing the session with {l.firstName}, click &quot;Mark Completed&quot; to unlock Step 5 (Roadmap).
              </div>
            </div>
          ) : (
            <div style={{ background: "var(--amp)", border: "1.5px solid #fcd34d", borderRadius: "var(--r)", padding: "20px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <i className="ti ti-video" style={{ fontSize: 30, color: "var(--am)", flexShrink: 0 }} />
                <div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: "var(--navy)" }}>Schedule an Online Interview</div>
                  <div style={{ fontSize: 14, color: "var(--g700)", marginTop: 3 }}>
                    Pick Google Meet or Zoom and choose a date &amp; time. {l.firstName} will be notified immediately.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInterviewModalTarget({ learner: l })}
                style={{ background: "var(--gold)", color: "var(--navy)", border: "none", borderRadius: "var(--rs)", padding: "9px 16px", fontSize: 14, fontWeight: 700, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <i className="ti ti-video" style={{ fontSize: 15 }} />Schedule Interview
              </button>
            </div>
          )}
        </div>
      );
    }

    if (wizStep === 5) {
      const rmItems = Array.from(selectedItems.values());
      const interviewDone = hasCompletedInterview(l.id);
      const activeIv = activeInterviewFor(l.id);
      if (!interviewDone) {
        return (
          <div style={{ background: "var(--amp)", border: "1.5px solid #fcd34d", borderRadius: "var(--r)", padding: "20px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <i className="ti ti-video" style={{ fontSize: 28, color: "var(--am)", flexShrink: 0 }} />
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: "var(--navy)" }}>Online interview required before building roadmap</div>
                <div style={{ fontSize: 14, color: "var(--g700)", marginTop: 3 }}>
                  {activeIv
                    ? "Your interview is scheduled. Complete it in Step 4 to unlock roadmap assignment."
                    : "Schedule and complete the online interview with this learner before assigning their one-time roadmap."}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setWizStep(4)}
              style={{ background: "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "8px 14px", fontSize: 14, fontWeight: 700, cursor: "pointer" }}
            >
              Go to Step 4 (Interview)
            </button>
          </div>
        );
      }
      return (
        <div>
          <div style={{ fontSize: 16, fontWeight: 700, color: "var(--navy)", marginBottom: 4 }}>Build the Roadmap</div>
          <div style={{ fontSize: 14, color: "var(--g500)", marginBottom: 14 }}>Select resources from the vault and set a target date for each item.</div>
          <div className="two-col-grid" style={{ gap: 14 }}>
            {/* Left: vault picker */}
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: "var(--g700)", marginBottom: 8, display: "flex", alignItems: "center", gap: 5 }}>
                <i className="ti ti-database" style={{ color: "var(--navy)" }} />Pick from Vault
              </div>
              <div style={{ display: "flex", gap: 2, background: "var(--g100)", padding: 2, borderRadius: 6, marginBottom: 8 }}>
                {(["video", "link", "pdf", "article"] as const).map(t => (
                  <button key={t} onClick={() => setRmVaultTab(t)} style={{ flex: 1, padding: "5px 4px", borderRadius: 4, border: "none", fontFamily: "'DM Sans',sans-serif", fontSize: 13, fontWeight: 600, cursor: "pointer", transition: "all .14s", color: rmVaultTab === t ? "var(--navy)" : "var(--g500)", background: rmVaultTab === t ? "var(--w)" : "transparent", boxShadow: rmVaultTab === t ? "var(--sh1)" : "none", display: "flex", alignItems: "center", justifyContent: "center", gap: 3 }}>
                    <i className={`ti ${vaultIcon[t]}`} style={{ fontSize: 12 }} />
                    {t === "video" ? "Video" : t === "link" ? "Links" : t === "pdf" ? "PDF" : "Article"}
                  </button>
                ))}
              </div>
              <div style={{ border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", background: "var(--w)", maxHeight: 220, overflowY: "auto" }}>
                {filteredRmVault.length === 0 && <div style={{ padding: 16, textAlign: "center", color: "var(--g400)", fontSize: 14 }}>No items</div>}
                {filteredRmVault.map(item => {
                  const sel = selectedItems.has(item.id);
                  const ic = vaultIconColor[item.type];
                  return (
                    <div key={item.id} onClick={() => toggleVaultItem(item)} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 11px", borderBottom: "1px solid var(--g100)", cursor: "pointer", transition: "background .1s", background: sel ? "rgba(10,37,64,.05)" : "transparent", borderLeft: sel ? "3px solid var(--navy)" : "3px solid transparent" }}>
                      <div style={{ width: 26, height: 26, borderRadius: 5, background: ic.bg, color: ic.color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, flexShrink: 0 }}>
                        <i className={`ti ${vaultIcon[item.type]}`} />
                      </div>
                      <span style={{ fontSize: 14, fontWeight: 600, color: "var(--g900)", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.title}</span>
                      {(item.type === "pdf" || item.type === "article" || item.hasUploadedFile || Boolean(item.articleContent)) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void openResourcePreview({
                              id: item.id,
                              vaultId: item.id,
                              title: item.title,
                              type: item.type,
                              url: item.url,
                              articleContent: item.articleContent,
                              hasUploadedFile: item.hasUploadedFile,
                              fileName: item.fileName,
                            });
                          }}
                          style={{ background: "transparent", color: "var(--navy)", border: "1px solid var(--g200)", borderRadius: 4, padding: "2px 6px", fontSize: 12, fontWeight: 600, cursor: "pointer", flexShrink: 0 }}
                        >
                          View
                        </button>
                      )}
                      {sel && <i className="ti ti-check" style={{ color: "var(--navy)", fontSize: 14, flexShrink: 0 }} />}
                    </div>
                  );
                })}
              </div>
            </div>
            {/* Right: selected */}
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: "var(--g700)", marginBottom: 8, display: "flex", alignItems: "center", gap: 5 }}>
                <i className="ti ti-map" style={{ color: "var(--navy)" }} />
                Roadmap Items <span style={{ color: "var(--g400)", fontWeight: 400 }}>({rmItems.length} items)</span>
              </div>
              {rmItems.length === 0 && (
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 28, color: "var(--g400)", textAlign: "center", border: "2px dashed var(--g200)", borderRadius: "var(--rs)" }}>
                  <i className="ti ti-map-2" style={{ fontSize: 28, color: "var(--g300)", marginBottom: 8 }} />
                  <p style={{ fontSize: 14, lineHeight: 1.6 }}>Select resources from the vault on the left to build the roadmap</p>
                </div>
              )}
              {rmItems.map(item => {
                const ic = vaultIconColor[item.type];
                return (
                  <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", background: "var(--g50)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", marginBottom: 6, flexWrap: "wrap" }}>
                    <div style={{ width: 24, height: 24, borderRadius: 5, background: ic?.bg, color: ic?.color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, flexShrink: 0 }}>
                      <i className={`ti ${vaultIcon[item.type] ?? "ti-file"}`} />
                    </div>
                    <span style={{ fontSize: 14, fontWeight: 600, color: "var(--g900)", flex: 1, minWidth: 120, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.title}</span>
                    <input type="date" min={todayInputStr} value={item.targetDate} onChange={e => updateItemDate(item.id, e.target.value)} style={{ padding: "4px 8px", border: `1.5px solid ${item.targetDate && item.targetDate < todayInputStr ? "var(--red)" : "var(--g200)"}`, borderRadius: 5, fontFamily: "'DM Sans',sans-serif", fontSize: 16, color: "var(--g700)", background: "var(--w)", outline: "none", minWidth: 160, width: "auto", flexShrink: 0 }} />
                    <button onClick={() => removeItem(item.id)} style={{ background: "none", border: "none", color: "var(--g300)", cursor: "pointer", fontSize: 16, padding: 2 }}>
                      <i className="ti ti-trash" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
          {/* Notes + overall date */}
          <div style={{ marginTop: 14 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: "var(--g700)", marginBottom: 8, display: "flex", alignItems: "center", gap: 5 }}>
              <i className="ti ti-notes" style={{ color: "var(--navy)" }} />Mentor Guidance Note <span style={{ fontWeight: 400, color: "var(--g400)" }}>(shown to learner)</span>
            </div>
            <textarea value={rmNotes} onChange={e => setRmNotes(e.target.value)} placeholder="e.g. Start with the PM video first — it covers the core concepts..." style={{ width: "100%", padding: "12px 13px", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", fontFamily: "'DM Sans',sans-serif", fontSize: 16, color: "var(--g900)", resize: "vertical", minHeight: 80, outline: "none", background: "var(--w)" }} />
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, background: "var(--w)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "9px 12px", flexWrap: "wrap" }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: "var(--g700)", whiteSpace: "nowrap" }}><i className="ti ti-calendar-due" style={{ color: "var(--navy)" }} /> Target Completion Date</span>
              <input type="date" min={todayInputStr} value={rmTargetDate} onChange={e => setRmTargetDate(e.target.value)} style={{ padding: "4px 8px", border: `1.5px solid ${rmTargetDate && rmTargetDate < todayInputStr ? "var(--red)" : "var(--g200)"}`, borderRadius: 5, fontFamily: "'DM Sans',sans-serif", fontSize: 16, color: "var(--g700)", background: "var(--w)", outline: "none", minWidth: 165, width: "auto" }} />
              <span style={{ fontSize: 13, color: "var(--g400)" }}>Shown on learner&apos;s roadmap</span>
            </div>
            {hasInvalidRoadmapDates() && (
              <div style={{ marginTop: 8, fontSize: 13, fontWeight: 600, color: "var(--red)" }}>
                Target dates must be today or in the future.
              </div>
            )}
          </div>
        </div>
      );
    }

    if (wizStep === 6) {
      const rmItems = Array.from(selectedItems.values());
      const interviewDone = hasCompletedInterview(l.id);
      const completedIv = interviews.find((iv) => iv.learnerId === l.id && iv.status === "completed");
      const activeIv = activeInterviewFor(l.id);
      return (
        <div>
          <div style={{ fontSize: 16, fontWeight: 700, color: "var(--navy)", marginBottom: 14 }}>Review & Send Roadmap</div>
          {/* Learner */}
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 14, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".6px", color: "var(--g400)", marginBottom: 8, paddingBottom: 5, borderBottom: "1px solid var(--g200)" }}>Learner</div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 13px", background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--rs)" }}>
              <Avatar name={fullName} idx={0} />
              <div>
                <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>{fullName}</div>
                <div style={{ fontSize: 14, color: "var(--g500)" }}>{l.goal}</div>
              </div>
            </div>
          </div>
          {/* Feedback */}
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 14, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".6px", color: "var(--g400)", marginBottom: 8, paddingBottom: 5, borderBottom: "1px solid var(--g200)" }}>Feedback written</div>
            <div style={{ background: "var(--g50)", border: "1px solid var(--g200)", borderRadius: "var(--rs)", padding: "10px 12px", fontSize: 14, color: "var(--g700)", lineHeight: 1.65, fontStyle: "italic" }}>
              {feedback || "—"}
            </div>
          </div>
          {/* Online Interview */}
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 14, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".6px", color: "var(--g400)", marginBottom: 8, paddingBottom: 5, borderBottom: "1px solid var(--g200)" }}>Online Interview</div>
            <div style={{ background: completedIv ? "var(--gp)" : "var(--amp)", border: `1px solid ${completedIv ? "#bbf7d0" : "#fcd34d"}`, borderRadius: "var(--rs)", padding: "10px 12px", fontSize: 14, color: completedIv ? "var(--green)" : "var(--am)", fontWeight: 600 }}>
              {completedIv
                ? `Completed ✓ — ${platformLabel(completedIv.platform)} (${formatInterviewTime(completedIv.scheduledAt).formatted})`
                : activeIv
                  ? `Scheduled (${platformLabel(activeIv.platform)}) — complete in Step 4 before sending`
                  : "Not scheduled yet — complete Step 4 first"}
            </div>
          </div>
          {/* Roadmap items */}
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 14, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".6px", color: "var(--g400)", marginBottom: 8, paddingBottom: 5, borderBottom: "1px solid var(--g200)" }}>
              Roadmap items — {rmItems.length} resources
            </div>
            {rmItems.map(item => {
              const ic = vaultIconColor[item.type];
              return (
                <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 11px", background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--rs)", marginBottom: 6 }}>
                  <div style={{ width: 24, height: 24, borderRadius: 5, background: ic?.bg, color: ic?.color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11 }}>
                    <i className={`ti ${vaultIcon[item.type] ?? "ti-file"}`} />
                  </div>
                  <span style={{ fontSize: 14, fontWeight: 600, color: "var(--g900)", flex: 1 }}>{item.title}</span>
                  {item.targetDate && <span style={{ fontSize: 13, color: "var(--g400)" }}>{formatDateOnly(item.targetDate)}</span>}
                </div>
              );
            })}
            {rmNotes && <div style={{ background: "var(--gold-p)", border: "1px solid #f0d070", borderRadius: "var(--rs)", padding: "10px 12px", marginTop: 8, fontSize: 14, color: "var(--g700)", lineHeight: 1.65 }}>{rmNotes}</div>}
            {rmTargetDate && <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 7, fontSize: 13, color: "var(--g500)" }}><i className="ti ti-calendar" style={{ color: "var(--navy)" }} />Target completion: <b style={{ color: "var(--navy)" }}>{formatDateOnly(rmTargetDate)}</b></div>}
          </div>
          {!sent && !interviewDone ? (
            <div style={{ background: "var(--amp)", border: "1.5px solid #fcd34d", borderRadius: "var(--r)", padding: "15px 17px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 16, flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
                <i className="ti ti-video" style={{ fontSize: 26, color: "var(--am)", flexShrink: 0 }} />
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: "var(--navy)" }}>Complete the online interview first</div>
                  <div style={{ fontSize: 13, color: "var(--g700)", marginTop: 2 }}>
                    {activeIv
                      ? "An interview is scheduled. Mark it completed in the Interviews tab before assigning the roadmap (one-time assignment)."
                      : "Schedule and complete an online interview with this learner before assigning their roadmap."}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWizStep(4)}
                style={{ background: "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "7px 13px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}
              >
                Go to Step 4 (Interview)
              </button>
            </div>
          ) : !sent ? (
            <div style={{ background: "linear-gradient(135deg,var(--navy),var(--navy-m))", borderRadius: "var(--r)", padding: "16px 18px", display: "flex", alignItems: "center", gap: 13, marginTop: 16 }}>
              <i className="ti ti-send" style={{ fontSize: 28, color: "var(--gold)" }} />
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: "#fff" }}>Ready to assign this roadmap?</div>
                <div style={{ fontSize: 14, color: "rgba(255,255,255,.55)", marginTop: 2 }}>Roadmaps are assigned once. The learner will be notified immediately and you can track completion progress live.</div>
              </div>
            </div>
          ) : (
            <div style={{ background: "var(--gp)", border: "1px solid var(--green)", borderRadius: "var(--r)", padding: "16px 18px", display: "flex", alignItems: "center", gap: 13, marginTop: 16 }}>
              <i className="ti ti-circle-check" style={{ fontSize: 28, color: "var(--green)" }} />
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: "var(--green)" }}>Roadmap sent successfully!</div>
                <div style={{ fontSize: 14, color: "var(--g600)", marginTop: 2 }}>The learner can now view their roadmap in-app.</div>
              </div>
            </div>
          )}
        </div>
      );
    }
    return null;
  }

  // ── Stepper ───────────────────────────────────────────────────────────────
  const STEPS = ["Profile", "Assessment", "Feedback", "Interview", "Roadmap", "Send"];

  // ── Main render ───────────────────────────────────────────────────────────
  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: "100dvh" }}>
      {/* Top bar */}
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
          <button
            type="button"
            onClick={() => navigateTab("notifications")}
            aria-label="Open notifications"
            title="Notifications"
            style={{ position: "relative", minWidth: 34, minHeight: 34, padding: "0 10px", background: "var(--infop)", border: "1.5px solid #bfdbfe", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", gap: 5, cursor: "pointer", color: "var(--navy)", fontSize: 13, fontWeight: 700 }}
          >
            <i className="ti ti-bell-ringing" style={{ fontSize: 15, color: "var(--info)" }} />
            {unreadNotifCount > 0 && (
              <span style={{ background: "var(--red)", color: "#fff", fontSize: 11, fontWeight: 700, borderRadius: 9, padding: "0 6px", lineHeight: "16px" }}>
                {unreadNotifCount}
              </span>
            )}
          </button>
          <button onClick={() => navigateTab("alerts")} aria-label="Open new submissions" title="New Submissions" style={{ position: "relative", minWidth: 34, minHeight: 34, width: 34, height: 34, background: "var(--amp)", border: "1.5px solid #fcd34d", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
            <i className="ti ti-bell" style={{ fontSize: 16, color: "var(--am)" }} />
            {alertLearners.length > 0 && <span style={{ position: "absolute", top: 3, right: 3, width: 7, height: 7, background: "var(--red)", borderRadius: "50%", border: "1.5px solid var(--w)" }} />}
          </button>
        </div>
      </div>

      {/* Content */}
      <div style={{ flex: 1, padding: 18, overflowY: "auto" }}>
        {dataLoading ? (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: 60 }}>
            <div style={{ textAlign: "center" }}>
              <div style={{ width: 32, height: 32, border: "3px solid var(--g200)", borderTopColor: "var(--navy)", borderRadius: "50%", animation: "spin 0.8s linear infinite", margin: "0 auto 12px" }} />
              <p style={{ fontSize: 15, color: "var(--g400)" }}>Loading…</p>
            </div>
          </div>
        ) : (
          <>
            {/* ── DASHBOARD TAB ── */}
            {activeTab === "dashboard" && (
              <div>
                {/* Stat cards */}
                <div className="stat-grid-4">
                  {[
                    { icon: "ti-users", n: myLearners.length, label: "My Learners", detail: "Active mentoring", detailColor: "var(--green)" },
                    { icon: "ti-bell-ringing", n: awaitingAction, label: "Awaiting Action", detail: "Needs your review", detailColor: "var(--am)", nColor: awaitingAction > 0 ? "var(--am)" : undefined },
                    { icon: "ti-map", n: onRoadmap, label: "On Roadmap", detail: "Actively learning", detailColor: "var(--green)" },
                    { icon: "ti-trophy", n: completed, label: "Completed", detail: "This month", detailColor: "var(--purple)", nColor: completed > 0 ? "var(--purple)" : undefined },
                  ].map(card => (
                    <div key={card.label} style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", padding: 14, position: "relative", overflow: "hidden", boxShadow: "var(--sh1)" }}>
                      <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 3, background: "var(--gold)" }} />
                      <div style={{ width: 30, height: 30, background: "var(--gold-p)", borderRadius: 7, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 8 }}>
                        <i className={`ti ${card.icon}`} style={{ fontSize: 15, color: "var(--gold)" }} />
                      </div>
                      <div style={{ fontSize: 22, fontWeight: 700, color: card.nColor ?? "var(--navy)", lineHeight: 1, marginBottom: 2 }}>{card.n}</div>
                      <div style={{ fontSize: 13, color: "var(--g400)" }}>{card.label}</div>
                      <div style={{ fontSize: 12, fontWeight: 600, marginTop: 3, color: card.detailColor }}>{card.detail}</div>
                    </div>
                  ))}
                </div>

                {/* Alert section */}
                {alertLearners.length > 0 && (
                  <>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, paddingBottom: 6, borderBottom: "1.5px solid var(--g200)", marginBottom: 0 }}>
                      <span style={{ fontSize: 13, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".8px", color: "var(--info)", display: "flex", alignItems: "center", gap: 4 }}><i className="ti ti-bell-ringing" style={{ fontSize: 12 }} /> New Submissions</span>
                      <span style={{ fontSize: 13, fontWeight: 700, padding: "1px 7px", borderRadius: 9, background: "var(--infop)", color: "var(--info)" }}>{alertLearners.length}</span>
                    </div>
                    <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden", marginBottom: 14, borderTopLeftRadius: 0, borderTopRightRadius: 0 }}>
                      {alertLearners.map((l, i) => (
                        <div key={l.id} style={{ display: "flex", alignItems: "center", gap: 11, padding: "11px 16px", borderBottom: i < alertLearners.length - 1 ? "1px solid var(--g100)" : "none" }}>
                          <Avatar name={`${l.firstName} ${l.lastName}`} idx={i} />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>{l.firstName} {l.lastName}</div>
                            <div style={{ fontSize: 13, color: "var(--g500)", marginTop: 1 }}>{l.goal}</div>
                          </div>
                          <Badge cls="b-new">New</Badge>
                          <button onClick={() => connectLearner(l)} style={{ background: "var(--gold)", color: "var(--navy)", border: "none", borderRadius: "var(--rs)", padding: "4px 9px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}>
                            <i className="ti ti-user-plus" style={{ fontSize: 12 }} />Connect
                          </button>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {/* My learners sort + list */}
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: "var(--g500)" }}>All Learners</div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <select value={sortBy} onChange={e => setSortBy(e.target.value)} style={{ padding: "5px 10px", border: "1.5px solid var(--g200)", borderRadius: 6, fontFamily: "'DM Sans',sans-serif", fontSize: 16, color: "var(--g700)", background: "var(--w)", outline: "none", cursor: "pointer" }}>
                      <option value="status">Sort by Status</option>
                      <option value="name">Sort by Name</option>
                      <option value="prog">Sort by Progress %</option>
                    </select>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, paddingBottom: 6, borderBottom: "1.5px solid var(--g200)", marginBottom: 0 }}>
                  <span style={{ fontSize: 13, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".8px", color: "var(--navy)", display: "flex", alignItems: "center", gap: 4 }}><i className="ti ti-users" style={{ fontSize: 12 }} /> My Learners</span>
                  <span style={{ fontSize: 13, fontWeight: 700, padding: "1px 7px", borderRadius: 9, background: "var(--g100)", color: "var(--g500)" }}>{sortedLearners.length}</span>
                </div>
                <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden", borderTopLeftRadius: 0, borderTopRightRadius: 0 }}>
                  {sortedLearners.length === 0 && <div style={{ padding: 24, textAlign: "center", color: "var(--g400)", fontSize: 15 }}>No learners assigned yet</div>}
                  {sortedLearners.map((l, i) => (
                    <div key={l.id} onClick={() => openLearnerAction(l)} style={{ display: "flex", alignItems: "center", gap: 11, padding: "11px 16px", borderBottom: i < sortedLearners.length - 1 ? "1px solid var(--g100)" : "none", cursor: "pointer", transition: "background .12s", flexWrap: "wrap" }}
                      onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.background = "var(--g50)"; }}
                      onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.background = "transparent"; }}>
                      <Avatar name={`${l.firstName} ${l.lastName}`} idx={i} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>{l.firstName} {l.lastName}</div>
                        <div style={{ fontSize: 13, color: "var(--g500)", marginTop: 1, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          {l.goal}
                          {l.daysWaiting && l.daysWaiting > 0 ? <span style={{ fontSize: 12, fontWeight: 700, color: "var(--red)", background: "var(--rp)", padding: "2px 7px", borderRadius: 5, display: "inline-flex", alignItems: "center", gap: 3 }}><i className="ti ti-clock" style={{ fontSize: 10 }} />{l.daysWaiting}d waiting</span> : null}
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0, flexWrap: "wrap" }}>
                        {statusBadge(l.status, l.id)}
                        <ProgressBar pct={l.progress ?? 0} done={l.progress === 100} />
                        {(() => {
                          const existingIv = activeInterviewFor(l.id);
                          const canSchedule = canScheduleForLearner(l);
                          const disabledReason = "Save feedback first";
                          return (
                            <button
                              type="button"
                              disabled={!canSchedule}
                              title={canSchedule ? (existingIv ? "Reschedule interview" : "Schedule online interview") : disabledReason}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (canSchedule) setInterviewModalTarget({ learner: l, existing: existingIv });
                              }}
                              style={{
                                background: canSchedule ? "var(--gold-p)" : "var(--g100)",
                                color: canSchedule ? "var(--navy)" : "var(--g400)",
                                border: `1.5px solid ${canSchedule ? "var(--gold)" : "var(--g200)"}`,
                                borderRadius: "var(--rs)",
                                padding: "4px 9px",
                                fontSize: 13,
                                fontWeight: 700,
                                cursor: canSchedule ? "pointer" : "not-allowed",
                                display: "flex",
                                alignItems: "center",
                                gap: 4,
                                opacity: canSchedule ? 1 : 0.7,
                              }}
                            >
                              <i className="ti ti-video" style={{ fontSize: 12 }} />
                              {existingIv ? "Reschedule" : "Schedule interview"}
                            </button>
                          );
                        })()}
                        {l.status === "awaiting-feedback" || l.status === "awaiting-interview" ? (
                          <button
                            type="button"
                            onClick={e => { e.stopPropagation(); openLearnerAction(l); }}
                            title={
                              l.status === "awaiting-feedback"
                                ? "Review profile, assessment, and save feedback"
                                : hasCompletedInterview(l.id)
                                  ? "Assign one-time roadmap"
                                  : "Complete interview first to send roadmap"
                            }
                            style={{ background: "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "4px 9px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}
                          >
                            <i className="ti ti-arrow-right" style={{ fontSize: 11 }} />
                            {l.status === "awaiting-interview" && hasCompletedInterview(l.id) ? "Assign Roadmap" : "Review"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={e => { e.stopPropagation(); openLearnerAction(l); }}
                            style={{ background: "transparent", color: "var(--navy)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "4px 9px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}
                          >
                            <i className="ti ti-eye" style={{ fontSize: 12 }} />View Progress
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* All learners roadmap progress */}
                {allProgressLearners.length > 0 && (
                  <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden", marginTop: 14 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "13px 17px", borderBottom: "1px solid var(--g100)", gap: 8, flexWrap: "wrap" }}>
                      <div>
                        <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>Roadmap Progress (All Learners)</div>
                        <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>Track every learner&apos;s completion, add resources, or schedule an interview</div>
                      </div>
                      <Badge cls="b-rm">{allProgressLearners.length} learners</Badge>
                    </div>
                    {allProgressLearners.map((l, i, arr) => {
                      const existingIv = activeInterviewFor(l.id);
                      return (
                        <div key={l.id} onClick={() => setProgressModalLearner(l)} style={{ display: "flex", alignItems: "center", gap: 11, padding: "11px 16px", borderBottom: i < arr.length - 1 ? "1px solid var(--g100)" : "none", cursor: "pointer", transition: "background .12s", flexWrap: "wrap" }}
                          onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.background = "var(--g50)"; }}
                          onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.background = "transparent"; }}>
                          <Avatar name={`${l.firstName} ${l.lastName}`} idx={i} />
                          <div style={{ flex: 1, minWidth: 180 }}>
                            <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                              {l.firstName} {l.lastName}
                              {l.mentorName && (
                                <span style={{ fontSize: 12, fontWeight: 600, color: "var(--g500)", background: "var(--g100)", borderRadius: 8, padding: "1px 7px" }}>
                                  Mentor: {l.mentorName}
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 2, display: "flex", alignItems: "center", gap: 4 }}>
                              <i className={`ti ${l.status === "completed" ? "ti-circle-check" : "ti-player-play"}`} style={{ fontSize: 12, color: "var(--green)" }} />
                              {l.status === "completed" ? "All roadmap items completed" : `Currently: ${l.currentItem || "—"}`}
                            </div>
                          </div>
                          <ProgressBar pct={l.progress ?? 0} done={l.progress === 100 || l.status === "completed"} />
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setInterviewModalTarget({ learner: l, existing: existingIv });
                              }}
                              style={{ background: "var(--gold-p)", color: "var(--navy)", border: "1.5px solid var(--gold)", borderRadius: "var(--rs)", padding: "4px 9px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}
                            >
                              <i className="ti ti-video" style={{ fontSize: 12 }} />
                              {existingIv ? "Reschedule" : "Schedule interview"}
                            </button>
                            <button type="button" onClick={e => { e.stopPropagation(); setProgressModalLearner(l); }} style={{ background: "transparent", color: "var(--g600)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "4px 9px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}>
                              <i className="ti ti-eye" style={{ fontSize: 12 }} />View
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ── MY LEARNERS TAB ── */}
            {activeTab === "mylearners" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "13px 17px", borderBottom: "1px solid var(--g100)" }}>
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>My Learners</div>
                    <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>All learners assigned to you</div>
                  </div>
                </div>
                {myLearners.length === 0 && <div style={{ padding: 28, textAlign: "center", color: "var(--g400)", fontSize: 15 }}>No learners assigned yet</div>}
                {myLearners.map((l, i) => (
                  <div key={l.id} onClick={() => openLearnerAction(l)} style={{ display: "flex", alignItems: "center", gap: 11, padding: "11px 16px", borderBottom: i < myLearners.length - 1 ? "1px solid var(--g100)" : "none", cursor: "pointer", flexWrap: "wrap" }}
                    onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.background = "var(--g50)"; }}
                    onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.background = "transparent"; }}>
                    <Avatar name={`${l.firstName} ${l.lastName}`} idx={i} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>{l.firstName} {l.lastName}</div>
                      <div style={{ fontSize: 13, color: "var(--g500)", marginTop: 1 }}>{l.goal}</div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 5 }}>
                        {(l.skills ?? []).slice(0, 4).map(s => <span key={s} style={{ background: "var(--navy)", color: "var(--gold)", padding: "2px 8px", borderRadius: 10, fontSize: 12, fontWeight: 600 }}>{s}</span>)}
                        {(l.skills ?? []).length > 4 && <span style={{ fontSize: 13, color: "var(--g400)" }}>+{l.skills.length - 4}</span>}
                      </div>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6, marginLeft: "auto" }}>
                      {statusBadge(l.status, l.id)}
                      <ProgressBar pct={l.progress ?? 0} done={l.progress === 100} />
                    </div>
                    {(() => {
                      const existingIv = activeInterviewFor(l.id);
                      const canSchedule = canScheduleForLearner(l);
                      const disabledReason = "Save feedback first";
                      return (
                        <button
                          type="button"
                          disabled={!canSchedule}
                          title={canSchedule ? (existingIv ? "Reschedule interview" : "Schedule online interview") : disabledReason}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (canSchedule) setInterviewModalTarget({ learner: l, existing: existingIv });
                          }}
                          style={{
                            background: canSchedule ? "var(--gold-p)" : "var(--g100)",
                            color: canSchedule ? "var(--navy)" : "var(--g400)",
                            border: `1.5px solid ${canSchedule ? "var(--gold)" : "var(--g200)"}`,
                            borderRadius: "var(--rs)",
                            padding: "4px 9px",
                            fontSize: 13,
                            fontWeight: 700,
                            cursor: canSchedule ? "pointer" : "not-allowed",
                            display: "flex",
                            alignItems: "center",
                            gap: 4,
                            marginLeft: 8,
                            opacity: canSchedule ? 1 : 0.7,
                          }}
                        >
                          <i className="ti ti-video" style={{ fontSize: 12 }} />
                          {existingIv ? "Reschedule" : "Schedule interview"}
                        </button>
                      );
                    })()}
                    {l.status === "awaiting-feedback" || l.status === "awaiting-interview" ? (
                      <button
                        type="button"
                        onClick={e => { e.stopPropagation(); openLearnerAction(l); }}
                        title={
                          l.status === "awaiting-feedback"
                            ? "Review profile, assessment, and save feedback"
                            : hasCompletedInterview(l.id)
                              ? "Assign one-time roadmap"
                              : "Complete interview first to send roadmap"
                        }
                        style={{ background: "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "4px 9px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 4, marginLeft: 4 }}
                      >
                        <i className="ti ti-arrow-right" style={{ fontSize: 11 }} />
                        {l.status === "awaiting-interview" && hasCompletedInterview(l.id) ? "Assign Roadmap" : "Open"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={e => { e.stopPropagation(); openLearnerAction(l); }}
                        style={{ background: "transparent", color: "var(--navy)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "4px 9px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 4, marginLeft: 4 }}
                      >
                        <i className="ti ti-eye" style={{ fontSize: 12 }} />View Progress
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* All learners visible to every mentor */}
              <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "13px 17px", borderBottom: "1px solid var(--g100)", gap: 8, flexWrap: "wrap" }}>
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>All Learners Progress</div>
                    <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>View every learner&apos;s progress, add resources after roadmap assignment, or schedule interviews</div>
                  </div>
                  <Badge cls="b-new">{allActiveLearners.length} learners</Badge>
                </div>
                {allActiveLearners.length === 0 && <div style={{ padding: 28, textAlign: "center", color: "var(--g400)", fontSize: 15 }}>No active learners yet</div>}
                {allActiveLearners.map((l, i) => {
                  const existingIv = activeInterviewFor(l.id);
                  const canSchedule = canScheduleForLearner(l);
                  const hasRoadmap = l.status === "roadmap" || l.status === "completed";
                  return (
                    <div key={l.id} style={{ display: "flex", alignItems: "center", gap: 11, padding: "11px 16px", borderBottom: i < allActiveLearners.length - 1 ? "1px solid var(--g100)" : "none", flexWrap: "wrap" }}>
                      <Avatar name={`${l.firstName} ${l.lastName}`} idx={i} />
                      <div style={{ flex: 1, minWidth: 180 }}>
                        <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          {l.firstName} {l.lastName}
                          {l.mentorName && (
                            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--g600)", background: "var(--g100)", borderRadius: 8, padding: "1px 7px" }}>
                              Mentor: {l.mentorName}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 13, color: "var(--g500)", marginTop: 1 }}>{l.goal}</div>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6, marginLeft: "auto" }}>
                        {statusBadge(l.status, l.id)}
                        <ProgressBar pct={l.progress ?? 0} done={l.progress === 100} />
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          disabled={!canSchedule}
                          title={canSchedule ? (existingIv ? "Reschedule interview" : "Schedule online interview") : "Save feedback first"}
                          onClick={() => canSchedule && setInterviewModalTarget({ learner: l, existing: existingIv })}
                          style={{
                            background: canSchedule ? "var(--gold-p)" : "var(--g100)",
                            color: canSchedule ? "var(--navy)" : "var(--g400)",
                            border: `1.5px solid ${canSchedule ? "var(--gold)" : "var(--g200)"}`,
                            borderRadius: "var(--rs)",
                            padding: "4px 9px",
                            fontSize: 13,
                            fontWeight: 700,
                            cursor: canSchedule ? "pointer" : "not-allowed",
                            display: "flex",
                            alignItems: "center",
                            gap: 4,
                            opacity: canSchedule ? 1 : 0.7,
                          }}
                        >
                          <i className="ti ti-video" style={{ fontSize: 12 }} />
                          {existingIv ? "Reschedule" : "Schedule interview"}
                        </button>
                        {hasRoadmap && (
                          <button
                            type="button"
                            onClick={() => setProgressModalLearner(l)}
                            style={{ background: "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "5px 10px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}
                          >
                            <i className="ti ti-eye" style={{ fontSize: 12 }} />View / Add Resource
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              </div>
            )}

            {/* ── INTERVIEWS TAB ── */}
            {activeTab === "interviews" && (
              <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "13px 17px", borderBottom: "1px solid var(--g100)" }}>
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>Online Interviews</div>
                    <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>Manage your scheduled interviews with learners</div>
                  </div>
                  <Badge cls="b-new">{myInterviews.filter(iv => iv.status === "scheduled" || iv.status === "rescheduled").length} active</Badge>
                </div>

                {myInterviews.length === 0 && (
                  <div style={{ padding: 40, textAlign: "center", color: "var(--g400)", fontSize: 15 }}>
                    <i className="ti ti-video-off" style={{ fontSize: 32, color: "var(--g300)", display: "block", marginBottom: 8 }} />
                    No interviews scheduled yet. Schedule one from My Learners or All Learners Progress.
                  </div>
                )}

                {myInterviews.map((iv, idx) => {
                  const { formatted } = formatInterviewTime(iv.scheduledAt);
                  const isActive = iv.status === "scheduled" || iv.status === "rescheduled";
                  const validLink = validateMeetingLink(iv.platform, iv.link);
                  const learnerObj = allLearners.find(l => l.id === iv.learnerId);
                  const statusCls = iv.status === "completed" ? "b-done" : iv.status === "cancelled" ? "b-grey" : iv.status === "rescheduled" ? "b-wait" : "b-rm";
                  const statusLabel = iv.status.charAt(0).toUpperCase() + iv.status.slice(1);
                  const busy = interviewActionId === iv.id;

                  return (
                    <div key={iv.id} style={{ padding: "14px 17px", borderBottom: idx < myInterviews.length - 1 ? "1px solid var(--g100)" : "none", display: "flex", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                      <Avatar name={iv.learnerName || "Learner"} idx={idx} />
                      <div style={{ flex: 1, minWidth: 220 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
                          <span style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>{iv.learnerName}</span>
                          <span style={{ fontSize: 12, fontWeight: 700, padding: "2px 8px", borderRadius: 9, background: "var(--infop)", color: "var(--info)" }}>
                            {platformLabel(iv.platform)}
                          </span>
                          <Badge cls={statusCls}>{statusLabel}</Badge>
                          {iv.learnerConfirmed ? (
                            <span style={{ fontSize: 12, fontWeight: 700, padding: "2px 8px", borderRadius: 9, background: "var(--gp)", color: "var(--green)", display: "inline-flex", alignItems: "center", gap: 3 }}>
                              <i className="ti ti-check" style={{ fontSize: 11 }} />Learner confirmed
                            </span>
                          ) : isActive ? (
                            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--g400)" }}>Awaiting confirmation</span>
                          ) : null}
                        </div>
                        <div style={{ fontSize: 14, color: "var(--g600)", marginTop: 4, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <span><i className="ti ti-calendar" style={{ marginRight: 4, color: "var(--navy)" }} />{formatted}</span>
                          <span>·</span>
                          <span>{iv.durationMin} min</span>
                        </div>
                        {iv.notes && (
                          <div style={{ fontSize: 14, color: "var(--g500)", marginTop: 5, background: "var(--g50)", border: "1px solid var(--g200)", borderRadius: 5, padding: "6px 9px" }}>
                            {iv.notes}
                          </div>
                        )}
                      </div>

                      {isActive && (
                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", flexShrink: 0 }}>
                          {validLink.valid && validLink.normalized && (
                            <a
                              href={validLink.normalized}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ background: "var(--navy)", color: "#fff", borderRadius: "var(--rs)", padding: "5px 10px", fontSize: 13, fontWeight: 700, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 4 }}
                            >
                              <i className="ti ti-external-link" style={{ fontSize: 12 }} />Join
                            </a>
                          )}
                          {learnerObj && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setInterviewModalTarget({ learner: learnerObj, existing: iv })}
                              style={{ background: "var(--gold-p)", color: "var(--navy)", border: "1.5px solid var(--gold)", borderRadius: "var(--rs)", padding: "4px 9px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}
                            >
                              Reschedule
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleCompleteInterview(iv)}
                            style={{ background: "var(--gp)", color: "var(--green)", border: "1.5px solid #bbf7d0", borderRadius: "var(--rs)", padding: "4px 9px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}
                          >
                            Mark completed
                          </button>
                          {confirmCancelId === iv.id ? (
                            <div style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "var(--rp)", padding: "3px 6px", borderRadius: "var(--rs)", border: "1px solid #fecaca" }}>
                              <span style={{ fontSize: 13, fontWeight: 700, color: "var(--red)" }}>Cancel?</span>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleCancelInterview(iv)}
                                style={{ background: "var(--red)", color: "#fff", border: "none", borderRadius: 4, padding: "3px 7px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmCancelId(null)}
                                style={{ background: "var(--w)", color: "var(--g600)", border: "1px solid var(--g200)", borderRadius: 4, padding: "3px 7px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
                              >
                                Keep
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setConfirmCancelId(iv.id)}
                              style={{ background: "var(--w)", color: "var(--red)", border: "1.5px solid #fecaca", borderRadius: "var(--rs)", padding: "4px 9px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* ── ALERTS TAB ── */}
            {activeTab === "alerts" && (
              <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "13px 17px", borderBottom: "1px solid var(--g100)" }}>
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>New Learner Submissions</div>
                    <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>First mentor to connect wins the learner</div>
                  </div>
                  <Badge cls="b-new">{alertLearners.length} new</Badge>
                </div>
                {alertLearners.length === 0 && (
                  <div style={{ padding: 40, textAlign: "center", color: "var(--g400)" }}>
                    <i className="ti ti-check" style={{ fontSize: 32, color: "var(--green)", display: "block", marginBottom: 10 }} />
                    All clear — no new submissions
                  </div>
                )}
                {alertLearners.map((l, i) => (
                  <div key={l.id} style={{ display: "flex", alignItems: "center", gap: 11, padding: "11px 16px", borderBottom: i < alertLearners.length - 1 ? "1px solid var(--g100)" : "none" }}>
                    <Avatar name={`${l.firstName} ${l.lastName}`} idx={i} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>
                        {l.firstName} {l.lastName}
                        <span style={{ marginLeft: 7, fontSize: 12, background: "var(--infop)", color: "var(--info)", padding: "1px 6px", borderRadius: 4, fontWeight: 700 }}>NEW</span>
                      </div>
                      <div style={{ fontSize: 13, color: "var(--g500)", marginTop: 1 }}>Goal: {l.goal}</div>
                    </div>
                    <button onClick={() => connectLearner(l)} style={{ background: "var(--gold)", color: "var(--navy)", border: "none", borderRadius: "var(--rs)", padding: "4px 9px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}>
                      <i className="ti ti-user-plus" style={{ fontSize: 12 }} />Connect
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* ── NOTIFICATIONS TAB ── */}
            {activeTab === "notifications" && (
              <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "13px 17px", borderBottom: "1px solid var(--g100)", gap: 8, flexWrap: "wrap" }}>
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>Mentor Notifications</div>
                    <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>Alerts when a learner completes a resource you added</div>
                  </div>
                  {unreadNotifCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void markAllNotificationsRead()}
                      style={{ background: "var(--infop)", color: "var(--info)", border: "1.5px solid #bfdbfe", borderRadius: "var(--rs)", padding: "5px 11px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}
                    >
                      Mark all read ({unreadNotifCount})
                    </button>
                  )}
                </div>
                {notifications.length === 0 && (
                  <div style={{ padding: 40, textAlign: "center", color: "var(--g400)", fontSize: 15 }}>
                    <i className="ti ti-bell-off" style={{ fontSize: 32, color: "var(--g300)", display: "block", marginBottom: 8 }} />
                    No notifications yet.
                  </div>
                )}
                {notifications.map((n, idx) => (
                  <div
                    key={n.id}
                    onClick={() => { if (!n.read) void updateDoc(doc(db, "notifications", n.id), { read: true }); }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 12,
                      padding: "12px 16px",
                      borderBottom: idx < notifications.length - 1 ? "1px solid var(--g100)" : "none",
                      background: n.read ? "var(--w)" : "rgba(10,37,64,.03)",
                      cursor: n.read ? "default" : "pointer",
                    }}
                  >
                    <div style={{ width: 34, height: 34, borderRadius: 8, background: "var(--gp)", color: "var(--green)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, flexShrink: 0 }}>
                      <i className="ti ti-circle-check" />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 700, color: "var(--g900)" }}>{n.title}</div>
                      <div style={{ fontSize: 14, color: "var(--g600)", marginTop: 2 }}>{n.message}</div>
                    </div>
                    {!n.read && <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--red)", flexShrink: 0 }} />}
                  </div>
                ))}
              </div>
            )}

            {/* ── VAULT TAB ── */}
            {activeTab === "vault" && (
              <div style={{ background: "var(--w)", border: "1px solid var(--g200)", borderRadius: "var(--r)", boxShadow: "var(--sh1)", overflow: "hidden" }}>
                <div style={{ padding: "13px 17px", borderBottom: "1px solid var(--g100)" }}>
                  <div style={{ fontSize: 15, fontWeight: 700, color: "var(--g900)" }}>Content Vault</div>
                  <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 1 }}>Browse all learning resources</div>
                </div>
                <div style={{ padding: 14 }}>
                  <div style={{ display: "flex", gap: 2, background: "var(--g100)", padding: 2, borderRadius: 6, marginBottom: 8 }}>
                    {(["video", "link", "pdf", "article"] as const).map(t => (
                      <button key={t} onClick={() => setVaultTab(t)} style={{ flex: 1, padding: "5px 4px", borderRadius: 4, border: "none", fontFamily: "'DM Sans',sans-serif", fontSize: 13, fontWeight: 600, cursor: "pointer", transition: "all .14s", color: vaultTab === t ? "var(--navy)" : "var(--g500)", background: vaultTab === t ? "var(--w)" : "transparent", boxShadow: vaultTab === t ? "var(--sh1)" : "none", display: "flex", alignItems: "center", justifyContent: "center", gap: 3 }}>
                        <i className={`ti ${vaultIcon[t]}`} style={{ fontSize: 12 }} />
                        {t === "video" ? "YouTube" : t === "link" ? "Links" : t === "pdf" ? "PDFs" : "Articles"}
                      </button>
                    ))}
                  </div>
                  {filteredVault.length === 0 && <div style={{ padding: 24, textAlign: "center", color: "var(--g400)", fontSize: 14 }}>No items in this category</div>}
                  {filteredVault.map((item, i) => {
                    const ic = vaultIconColor[item.type];
                    return (
                      <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 11px", borderBottom: i < filteredVault.length - 1 ? "1px solid var(--g100)" : "none" }}>
                        <div style={{ width: 32, height: 32, borderRadius: 7, background: ic.bg, color: ic.color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, flexShrink: 0 }}>
                          <i className={`ti ${vaultIcon[item.type]}`} />
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 15, fontWeight: 600, color: "var(--g900)" }}>{item.title}</div>
                          {item.meta && <div style={{ fontSize: 13, color: "var(--g400)", marginTop: 2 }}>{item.meta}</div>}
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                          {(item.type === "pdf" || item.type === "article" || item.hasUploadedFile || Boolean(item.articleContent)) && (
                            <button
                              type="button"
                              onClick={() => void openResourcePreview({
                                id: item.id,
                                vaultId: item.id,
                                title: item.title,
                                type: item.type,
                                url: item.url,
                                articleContent: item.articleContent,
                                hasUploadedFile: item.hasUploadedFile,
                                fileName: item.fileName,
                              })}
                              style={{ background: "transparent", color: "var(--navy)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "4px 9px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}
                            >
                              <i className="ti ti-eye" style={{ fontSize: 12 }} />View
                            </button>
                          )}
                          {item.url && /^https?:\/\//i.test(item.url) && (
                            <a href={item.url} target="_blank" rel="noopener noreferrer" style={{ background: "transparent", color: "var(--g500)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "4px 9px", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 4, textDecoration: "none" }}>
                              <i className="ti ti-external-link" style={{ fontSize: 11 }} />Open
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* ── ROADMAP WIZARD ── */}
      <div className="mentor-wizard" style={{ transform: wizardOpen ? "none" : "translateX(100%)" }}>
        {/* Wizard topbar */}
        <div style={{ background: "var(--navy)", padding: "0 24px", height: 54, display: "flex", alignItems: "center", gap: 14, flexShrink: 0 }}>
          <button onClick={closeWizard} style={{ background: "rgba(255,255,255,.1)", border: "none", borderRadius: 7, width: 32, height: 32, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "#fff" }}>
            <i className="ti ti-arrow-left" />
          </button>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: "#fff" }}>Learner Roadmap Setup</div>
            <div style={{ fontSize: 13, color: "rgba(255,255,255,.55)" }}>
              {wizardLearner ? `${wizardLearner.firstName} ${wizardLearner.lastName}` : "—"}
            </div>
          </div>
        </div>

        {/* Stepper */}
        <div className="mentor-wizard-stepper">
          {STEPS.map((label, idx) => {
            const stepNum = idx + 1;
            const isActive = wizStep === stepNum;
            const isDone = wizStep > stepNum;
            return (
              <div key={label} style={{ display: "flex", alignItems: "center" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div style={{ width: 28, height: 28, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11.5, fontWeight: 700, border: `2px solid ${isActive ? "var(--navy)" : isDone ? "var(--gold)" : "var(--g200)"}`, background: isActive ? "var(--navy)" : isDone ? "var(--gold)" : "var(--w)", color: isActive ? "#fff" : isDone ? "var(--navy)" : "var(--g400)", transition: "all .25s", flexShrink: 0 }}>
                    {isDone ? <i className="ti ti-check" style={{ fontSize: 12 }} /> : stepNum}
                  </div>
                  <div style={{ fontSize: 13, fontWeight: isActive ? 700 : 600, color: isActive ? "var(--navy)" : isDone ? "var(--gold-d)" : "var(--g400)", whiteSpace: "nowrap", transition: "color .25s" }}>{label}</div>
                </div>
                {idx < STEPS.length - 1 && <div style={{ width: 28, height: 2, background: isDone ? "var(--gold)" : "var(--g200)", margin: "0 4px", flexShrink: 0, transition: "background .3s" }} />}
              </div>
            );
          })}
        </div>

        {/* Wizard body */}
        <div style={{ flex: 1, overflowY: "auto", padding: "20px 24px" }}>
          {wizardLearner && WizardStepContent()}
        </div>

        {/* Wizard footer */}
        <div style={{ background: "var(--w)", borderTop: "1px solid var(--g200)", padding: "12px 24px", display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
          <div style={{ fontSize: 14, color: "var(--g400)" }}>Step <b style={{ color: "var(--navy)" }}>{wizStep}</b> of <b style={{ color: "var(--navy)" }}>6</b></div>
          <div style={{ display: "flex", gap: 8 }}>
            {wizStep > 1 && !sent && (
              <button onClick={() => setWizStep(s => s - 1)} style={{ background: "transparent", color: "var(--g500)", border: "1.5px solid var(--g200)", borderRadius: "var(--rs)", padding: "6px 13px", fontSize: 14, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 5 }}>
                <i className="ti ti-arrow-left" style={{ fontSize: 13 }} />Back
              </button>
            )}
            {wizStep < 6 && (
              <button onClick={() => void handleWizardNext()} disabled={!canProceed()} style={{ background: canProceed() ? "var(--navy)" : "var(--g300)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "6px 13px", fontSize: 14, fontWeight: 700, cursor: canProceed() ? "pointer" : "not-allowed", display: "flex", alignItems: "center", gap: 5 }}>
                Next <i className="ti ti-arrow-right" style={{ fontSize: 13 }} />
              </button>
            )}
            {wizStep === 6 && !sent && (
              <button
                onClick={sendRoadmap}
                disabled={sending || !wizardLearner || !hasCompletedInterview(wizardLearner.id)}
                title={wizardLearner && !hasCompletedInterview(wizardLearner.id) ? "Complete the online interview first" : "Assign roadmap to learner"}
                style={{
                  background: wizardLearner && hasCompletedInterview(wizardLearner.id) ? "var(--green)" : "var(--g300)",
                  color: "#fff",
                  border: "none",
                  borderRadius: "var(--rs)",
                  padding: "6px 13px",
                  fontSize: 14,
                  fontWeight: 700,
                  cursor: sending || !wizardLearner || !hasCompletedInterview(wizardLearner.id) ? "not-allowed" : "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 5,
                }}
              >
                <i className="ti ti-send" style={{ fontSize: 13 }} />{sending ? "Sending…" : "Send to Learner"}
              </button>
            )}
            {sent && (
              <button onClick={closeWizard} style={{ background: "var(--navy)", color: "#fff", border: "none", borderRadius: "var(--rs)", padding: "6px 13px", fontSize: 14, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 5 }}>
                <i className="ti ti-check" style={{ fontSize: 13 }} />Done
              </button>
            )}
          </div>
        </div>
      </div>

      {progressModalLearner && (
        <RoadmapProgressModal
          learner={progressModalLearner}
          vaultItems={vaultItems}
          todayInputStr={todayInputStr}
          currentUserId={user.uid}
          currentUserName={user.displayName ?? "Mentor"}
          onClose={() => setProgressModalLearner(null)}
          canScheduleInterview={canScheduleForLearner(progressModalLearner)}
          onScheduleInterview={() => {
            const target = progressModalLearner;
            setProgressModalLearner(null);
            setInterviewModalTarget({ learner: target, existing: activeInterviewFor(target.id) });
          }}
          onResourceAdded={(msg) => showToast(msg)}
        />
      )}

      {interviewModalTarget && (
        <ScheduleInterviewModal
          learner={interviewModalTarget.learner}
          existingInterview={interviewModalTarget.existing}
          saving={interviewSaving}
          onClose={() => setInterviewModalTarget(null)}
          onSubmit={handleSaveInterview}
        />
      )}

      {(viewerLoading || viewerPreview || viewerError) && (
        <ResourceViewerModal
          loading={viewerLoading}
          preview={viewerPreview}
          error={viewerError}
          onClose={closeResourcePreview}
        />
      )}

      <Toast msg={toastMsg} visible={toastVisible} />

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}

export default function MentorDashboardPage() {
  return (
    <Suspense fallback={null}>
      <MentorDashboard />
    </Suspense>
  );
}
