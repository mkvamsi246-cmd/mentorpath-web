export type CourseInterest = string;

export interface CourseTrack {
  id: CourseInterest;
  title: string;
  shortLabel: string;
  defaultGoal: string;
  icon: string;
  badgeColor: string;
  badgeBg: string;
  level: string;
  duration: string;
  description: string;
  topics: string[];
  recommendedSkills: string[];
  keywords: string[];
  active?: boolean;
  order?: number;
}

export const COURSE_THEMES: { label: string; icon: string; badgeColor: string; badgeBg: string }[] = [
  { label: "Blue · Strategy", icon: "ti-compass", badgeColor: "#1d4ed8", badgeBg: "#eff6ff" },
  { label: "Emerald · Data", icon: "ti-chart-dots", badgeColor: "#047857", badgeBg: "#ecfdf5" },
  { label: "Violet · Design", icon: "ti-palette", badgeColor: "#7c3aed", badgeBg: "#f5f3ff" },
  { label: "Amber · Business", icon: "ti-briefcase", badgeColor: "#b45309", badgeBg: "#fef3c7" },
  { label: "Teal · Engineering", icon: "ti-code", badgeColor: "#0f766e", badgeBg: "#f0fdfa" },
  { label: "Pink · Growth", icon: "ti-speakerphone", badgeColor: "#be185d", badgeBg: "#fdf2f8" },
  { label: "Navy · Cloud", icon: "ti-cloud", badgeColor: "#0A2540", badgeBg: "#e2e8f0" },
];

export const COURSE_TRACKS: CourseTrack[] = [
  {
    id: "product-management",
    title: "Product Management",
    shortLabel: "Product Mgmt",
    defaultGoal: "Become a Product Manager",
    icon: "ti-compass",
    badgeColor: "#1d4ed8",
    badgeBg: "#eff6ff",
    level: "Beginner -> Job Ready",
    duration: "8–12 weeks",
    description: "Master discovery, PRDs, prioritization frameworks (RICE), metrics, and cross-functional leadership.",
    topics: ["Product Strategy", "PRDs & Roadmaps", "North Star Metrics", "Agile Execution"],
    recommendedSkills: ["Agile", "JIRA", "Stakeholder Mgmt", "Business Analysis", "Communication"],
    keywords: ["product", "pm", "roadmap", "prd"],
    active: true,
    order: 1,
  },
  {
    id: "data-science",
    title: "Data Science & Analytics",
    shortLabel: "Data Science",
    defaultGoal: "Become a Data Analyst",
    icon: "ti-chart-dots",
    badgeColor: "#047857",
    badgeBg: "#ecfdf5",
    level: "Foundations -> Applied",
    duration: "10–14 weeks",
    description: "Build fluency in SQL querying, Python analysis, experimentation, and executive data storytelling.",
    topics: ["SQL & Data Modeling", "Python & Pandas", "KPI Dashboards", "A/B Testing"],
    recommendedSkills: ["SQL", "Python", "Excel", "Tableau", "Data Analysis"],
    keywords: ["data", "analytics", "analyst", "science", "sql", "ml", "ai"],
    active: true,
    order: 2,
  },
  {
    id: "ux-design",
    title: "UX & Product Design",
    shortLabel: "UX Design",
    defaultGoal: "Become a UX Designer",
    icon: "ti-palette",
    badgeColor: "#7c3aed",
    badgeBg: "#f5f3ff",
    level: "Studio Track",
    duration: "8–10 weeks",
    description: "Learn user research, information architecture, Figma prototyping, accessibility, and usability testing.",
    topics: ["User Research", "Wireframing & Figma", "Design Systems", "Usability Testing"],
    recommendedSkills: ["Figma", "HTML / CSS", "Communication", "Data Analysis"],
    keywords: ["ux", "ui", "design", "designer", "figma", "research"],
    active: true,
    order: 3,
  },
  {
    id: "business-analysis",
    title: "Business Analysis",
    shortLabel: "Business Analysis",
    defaultGoal: "Transition to Business Analysis",
    icon: "ti-briefcase",
    badgeColor: "#b45309",
    badgeBg: "#fef3c7",
    level: "Core Track",
    duration: "6–10 weeks",
    description: "Translate business problems into clear workflows, As-Is/To-Be maps, SQL checks, and acceptance criteria.",
    topics: ["Process Mapping", "Stakeholder Interviews", "User Stories", "Reporting & SQL"],
    recommendedSkills: ["Business Analysis", "SQL", "Excel", "JIRA", "Stakeholder Mgmt"],
    keywords: ["business analysis", "ba ", "business analyst", "requirements"],
    active: true,
    order: 4,
  },
  {
    id: "software-engineering",
    title: "Software Engineering",
    shortLabel: "Software Eng",
    defaultGoal: "Become a Software Engineer",
    icon: "ti-code",
    badgeColor: "#0f766e",
    badgeBg: "#f0fdfa",
    level: "Builder Track",
    duration: "12–16 weeks",
    description: "Strengthen full-stack fundamentals, APIs, testing, code reviews, and production debugging skills.",
    topics: ["Full-Stack Web", "APIs & Databases", "Testing & Git", "System Design Basics"],
    recommendedSkills: ["React", "Java", "Python", "SQL", "HTML / CSS"],
    keywords: ["software", "engineer", "developer", "coding", "frontend", "backend", "full-stack", "react", "java"],
    active: true,
    order: 5,
  },
  {
    id: "marketing",
    title: "Growth & Digital Marketing",
    shortLabel: "Marketing",
    defaultGoal: "Move into Marketing",
    icon: "ti-speakerphone",
    badgeColor: "#be185d",
    badgeBg: "#fdf2f8",
    level: "Practical Track",
    duration: "6–8 weeks",
    description: "Design acquisition funnels, lifecycle campaigns, attribution tracking, and conversion experiments.",
    topics: ["Positioning & Messaging", "Acquisition Funnels", "Lifecycle & CRM", "Campaign Analytics"],
    recommendedSkills: ["Communication", "Data Analysis", "Excel", "Project Mgmt"],
    keywords: ["marketing", "growth", "seo", "brand", "campaign"],
    active: true,
    order: 6,
  },
];

export const GENERAL_TRACK: CourseTrack = {
  id: "general",
  title: "General Career Foundations",
  shortLabel: "General (All)",
  defaultGoal: "Explore career paths with a mentor",
  icon: "ti-sparkles",
  badgeColor: "#0A2540",
  badgeBg: "#e2e8f0",
  level: "Core Baseline",
  duration: "Included in all tracks",
  description: "Baseline questions included across every learner assessment regardless of specialization.",
  topics: ["Experience", "Learning Style", "Weekly Availability", "Career Objectives"],
  recommendedSkills: ["Communication", "Project Mgmt"],
  keywords: [],
  active: true,
  order: 0,
};

export const ALL_INTEREST_OPTIONS: CourseTrack[] = [GENERAL_TRACK, ...COURSE_TRACKS];

export function slugifyCourseId(title: string): string {
  const base = title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base || `course-${Date.now().toString(36)}`;
}

export function normalizeCourseDoc(id: string, raw: Record<string, unknown>): CourseTrack {
  const title = String(raw.title ?? id).trim() || id;
  const themeFallback = COURSE_THEMES[0];
  const keywords = Array.isArray(raw.keywords)
    ? raw.keywords.map((k) => String(k).toLowerCase()).filter(Boolean)
    : title.toLowerCase().split(/\s+/).filter((w) => w.length >= 2);
  return {
    id,
    title,
    shortLabel: String(raw.shortLabel ?? title).slice(0, 22),
    defaultGoal: String(raw.defaultGoal ?? `Learn ${title}`),
    icon: typeof raw.icon === "string" && raw.icon.trim() ? raw.icon : themeFallback.icon,
    badgeColor: typeof raw.badgeColor === "string" && raw.badgeColor.trim() ? raw.badgeColor : themeFallback.badgeColor,
    badgeBg: typeof raw.badgeBg === "string" && raw.badgeBg.trim() ? raw.badgeBg : themeFallback.badgeBg,
    level: String(raw.level ?? "Mentored Track"),
    duration: String(raw.duration ?? "8–12 weeks"),
    description: String(raw.description ?? ""),
    topics: Array.isArray(raw.topics) ? raw.topics.map((t) => String(t)).filter(Boolean) : [],
    recommendedSkills: Array.isArray(raw.recommendedSkills)
      ? raw.recommendedSkills.map((s) => String(s)).filter(Boolean)
      : [],
    keywords,
    active: typeof raw.active === "boolean" ? raw.active : raw.status !== "inactive",
    order: typeof raw.order === "number" ? raw.order : 99,
  };
}

export function normalizeInterest(value?: string | null): CourseInterest {
  if (!value) return "general";
  const cleaned = value.trim().toLowerCase();
  return cleaned || "general";
}

export function getCourseTrack(value?: string | null, customTracks?: CourseTrack[]): CourseTrack {
  const id = normalizeInterest(value);
  if (id === "general") return GENERAL_TRACK;
  const pool = customTracks && customTracks.length > 0 ? customTracks : COURSE_TRACKS;
  const found = pool.find((t) => t.id.toLowerCase() === id) ?? COURSE_TRACKS.find((t) => t.id === id);
  if (found) return found;
  return {
    id,
    title: id.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    shortLabel: id.slice(0, 18),
    defaultGoal: `Learn ${id.replace(/-/g, " ")}`,
    icon: "ti-book",
    badgeColor: "#0A2540",
    badgeBg: "#e2e8f0",
    level: "Mentored Track",
    duration: "8–12 weeks",
    description: "",
    topics: [],
    recommendedSkills: [],
    keywords: [],
  };
}

export function resolveCourseInterest(
  interest?: string | null,
  goal?: string | null,
  customTracks?: CourseTrack[]
): CourseInterest {
  const pool = customTracks && customTracks.length > 0 ? customTracks : COURSE_TRACKS;
  if (interest && interest.trim()) {
    const direct = normalizeInterest(interest);
    if (direct !== "general") return direct;
  }
  const text = (goal ?? "").trim().toLowerCase();
  if (!text) return "general";
  for (const track of pool) {
    if (track.title && text.includes(track.title.toLowerCase())) {
      return track.id;
    }
    if (track.defaultGoal && text.includes(track.defaultGoal.toLowerCase())) {
      return track.id;
    }
    if (track.keywords.some((kw) => kw && text.includes(kw))) {
      return track.id;
    }
  }
  return "general";
}

export function filterQuestionsForInterest<T extends { interest?: string; order?: number }>(
  allQuestions: T[],
  interest: CourseInterest
): T[] {
  const normalizedTarget = normalizeInterest(interest);
  const trackQuestions = allQuestions.filter(
    (q) => normalizeInterest(q.interest) === normalizedTarget && normalizedTarget !== "general"
  );
  const coreQuestions = allQuestions.filter((q) => normalizeInterest(q.interest) === "general");

  const sortByOrder = (a: T, b: T) => (a.order ?? 999) - (b.order ?? 999);
  if (normalizedTarget === "general") {
    return [...coreQuestions].sort(sortByOrder);
  }
  return [...[...trackQuestions].sort(sortByOrder), ...[...coreQuestions].sort(sortByOrder)];
}
