export type CourseInterest =
  | "general"
  | "product-management"
  | "data-science"
  | "ux-design"
  | "business-analysis"
  | "software-engineering"
  | "marketing";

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
}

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
};

export const ALL_INTEREST_OPTIONS: CourseTrack[] = [GENERAL_TRACK, ...COURSE_TRACKS];

const TRACK_MAP: Record<CourseInterest, CourseTrack> = ALL_INTEREST_OPTIONS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<CourseInterest, CourseTrack>
);

export function normalizeInterest(value?: string | null): CourseInterest {
  if (!value) return "general";
  const cleaned = value.trim().toLowerCase() as CourseInterest;
  return cleaned in TRACK_MAP ? cleaned : "general";
}

export function getCourseTrack(value?: string | null): CourseTrack {
  return TRACK_MAP[normalizeInterest(value)];
}

export function resolveCourseInterest(interest?: string | null, goal?: string | null): CourseInterest {
  if (interest && interest.trim()) {
    const direct = normalizeInterest(interest);
    if (direct !== "general") return direct;
  }
  const text = (goal ?? "").trim().toLowerCase();
  if (!text) return "general";
  for (const track of COURSE_TRACKS) {
    if (track.keywords.some((kw) => text.includes(kw))) {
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
  // Present domain-specific questions first followed by general baseline questions
  return [...[...trackQuestions].sort(sortByOrder), ...[...coreQuestions].sort(sortByOrder)];
}
