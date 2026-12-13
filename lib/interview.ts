import { serverTimestamp, type FieldValue } from "firebase/firestore";

export type InterviewPlatform = "meet" | "zoom";
export type InterviewStatus = "scheduled" | "rescheduled" | "completed" | "cancelled";
export type InterviewDuration = 15 | 30 | 45 | 60;

export type NotificationType =
  | "mentor_connected"
  | "review_done"
  | "resource_completed"
  | "interview_scheduled"
  | "interview_rescheduled"
  | "interview_cancelled"
  | "interview_completed";

export type NotificationRefType = "interview" | "roadmap" | "mentor";

export interface TimestampLike {
  toDate?: () => Date;
  seconds?: number;
}

export type DateInput = Date | TimestampLike | string | number | null | undefined;

export interface Interview {
  id: string;
  learnerId: string;
  learnerName: string;
  mentorId: string;
  mentorName: string;
  platform: InterviewPlatform;
  link: string;
  scheduledAt: DateInput;
  durationMin: InterviewDuration;
  notes: string;
  status: InterviewStatus;
  learnerConfirmed: boolean;
  learnerConfirmedAt?: DateInput;
  createdAt?: DateInput;
  updatedAt?: DateInput;
}

export interface AppNotification {
  id: string;
  userId: string;
  fromId: string;
  type: NotificationType;
  title: string;
  message: string;
  refType: NotificationRefType;
  refId: string;
  read: boolean;
  createdAt?: DateInput;
}

export interface NotificationPayload {
  userId: string;
  fromId: string;
  type: NotificationType;
  title: string;
  message: string;
  refType: NotificationRefType;
  refId: string;
  read: boolean;
  createdAt: FieldValue;
}

export interface LinkValidationResult {
  valid: boolean;
  error?: string;
  normalized?: string;
}

export interface JoinWindowResult {
  canJoin: boolean;
  state: "too_early" | "open" | "ended" | "inactive";
  label: string;
  msUntilStart: number;
  msUntilOpen: number;
}

export function toDateSafe(input: DateInput): Date | null {
  if (!input) return null;
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input;
  }
  if (typeof input === "string" || typeof input === "number") {
    const parsed = new Date(input);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (typeof input === "object") {
    if (typeof input.toDate === "function") {
      const d = input.toDate();
      return Number.isNaN(d.getTime()) ? null : d;
    }
    if (typeof input.seconds === "number") {
      const d = new Date(input.seconds * 1000);
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }
  return null;
}

const MEET_PATH_RE = /^\/[a-z]{3}-[a-z]{4}-[a-z]{3}\/?$/i;
const ZOOM_PATH_RE = /^\/j\/\d+\/?$/;

export function validateMeetingLink(
  platform: InterviewPlatform,
  rawUrl: string
): LinkValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: "Please enter a meeting link." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: "Please enter a valid HTTPS meeting URL." };
  }

  if (parsed.protocol !== "https:") {
    return { valid: false, error: "Meeting link must use https://." };
  }

  const host = parsed.hostname.toLowerCase();

  if (platform === "meet") {
    if (host !== "meet.google.com") {
      return {
        valid: false,
        error: "Google Meet link must use host meet.google.com.",
      };
    }
    if (!MEET_PATH_RE.test(parsed.pathname)) {
      return {
        valid: false,
        error: "Google Meet link must match https://meet.google.com/xxx-xxxx-xxx.",
      };
    }
    return { valid: true, normalized: parsed.toString() };
  }

  const isZoomHost = host === "zoom.us" || host.endsWith(".zoom.us");
  if (!isZoomHost) {
    return {
      valid: false,
      error: "Zoom link must use host zoom.us or *.zoom.us.",
    };
  }
  if (!ZOOM_PATH_RE.test(parsed.pathname)) {
    return {
      valid: false,
      error: "Zoom link must match https://zoom.us/j/<digits> (optional ?pwd=...).",
    };
  }

  return { valid: true, normalized: parsed.toString() };
}

export function toLocalDateInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${toLocalDateInputValue(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function parseLocalDateTimeInput(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const [, y, m, d, hh, mm] = match;
  const parsed = new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), 0, 0);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatDateOnly(dateStr?: string | null): string {
  if (!dateStr) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return dateStr;
  const [, y, m, d] = match;
  const local = new Date(Number(y), Number(m) - 1, Number(d));
  if (Number.isNaN(local.getTime())) return dateStr;
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(local);
}

export function formatInterviewTime(dateInput: DateInput): {
  formatted: string;
  timezone: string;
} {
  const date = toDateSafe(dateInput);
  if (!date) {
    return { formatted: "TBD", timezone: "" };
  }

  const formatter = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });

  const parts = formatter.formatToParts(date);
  const tzPart = parts.find((p) => p.type === "timeZoneName")?.value ?? "";
  const iana = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const timezone = tzPart || iana || "";

  return {
    formatted: formatter.format(date),
    timezone,
  };
}

function formatCountdown(ms: number): string {
  const totalMinutes = Math.max(1, Math.ceil(ms / 60_000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return hours > 0 ? `Starts in ${days}d ${hours}h` : `Starts in ${days}d`;
  }
  if (hours > 0) {
    return minutes > 0 ? `Starts in ${hours}h ${minutes}m` : `Starts in ${hours}h`;
  }
  return `Starts in ${minutes}m`;
}

export function getJoinWindow(interview: Interview, now: Date): JoinWindowResult {
  if (interview.status === "cancelled" || interview.status === "completed") {
    return {
      canJoin: false,
      state: "inactive",
      label: interview.status === "cancelled" ? "Cancelled" : "Completed",
      msUntilStart: 0,
      msUntilOpen: 0,
    };
  }

  const startDate = toDateSafe(interview.scheduledAt);
  if (!startDate) {
    return {
      canJoin: false,
      state: "inactive",
      label: "Unavailable",
      msUntilStart: 0,
      msUntilOpen: 0,
    };
  }

  const nowMs = now.getTime();
  const startMs = startDate.getTime();
  const openMs = startMs - 10 * 60_000;
  const closeMs = startMs + interview.durationMin * 60_000 + 30 * 60_000;
  const msUntilStart = startMs - nowMs;
  const msUntilOpen = openMs - nowMs;

  if (nowMs < openMs) {
    return {
      canJoin: false,
      state: "too_early",
      label: formatCountdown(msUntilStart),
      msUntilStart,
      msUntilOpen,
    };
  }

  if (nowMs <= closeMs) {
    return {
      canJoin: true,
      state: "open",
      label: "Join Interview",
      msUntilStart,
      msUntilOpen: 0,
    };
  }

  return {
    canJoin: false,
    state: "ended",
    label: "Session Ended",
    msUntilStart,
    msUntilOpen: 0,
  };
}

export function platformLabel(platform: InterviewPlatform): string {
  return platform === "meet" ? "Google Meet" : "Zoom";
}

export function buildNotificationPayload(params: {
  userId: string;
  fromId: string;
  type: NotificationType;
  title: string;
  message: string;
  refType: NotificationRefType;
  refId: string;
}): NotificationPayload {
  return {
    userId: params.userId,
    fromId: params.fromId,
    type: params.type,
    title: params.title,
    message: params.message,
    refType: params.refType,
    refId: params.refId,
    read: false,
    createdAt: serverTimestamp(),
  };
}
