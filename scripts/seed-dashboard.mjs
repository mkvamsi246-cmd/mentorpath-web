/**
 * Seeds dashboard-specific Firestore data (pairs, activityLog, config/dashboardStats).
 * Run: node scripts/seed-dashboard.mjs
 */

const BASE = "http://localhost:8080/v1/projects/mentorpath-dev/databases/(default)/documents";

async function patch(path, fields) {
  const res = await fetch(`${BASE}/${path}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: "Bearer owner" },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) throw new Error(`PATCH ${path} failed: ${await res.text()}`);
}

function str(v) { return { stringValue: v }; }
function int(v) { return { integerValue: String(v) }; }

const PAIRS = [
  { id: "pair_1", learnerName: "Aditya Kumar", initials: "AK", avatarColor: "#1E3A5F", goal: "Product Manager", mentorName: "Sarah Chen", progress: 65, status: "Active", order: 1 },
  { id: "pair_2", learnerName: "Priya Sharma",  initials: "PS", avatarColor: "#1B6B5E", goal: "Data Analyst",    mentorName: "Raj Patel",   progress: 40, status: "Active", order: 2 },
  { id: "pair_3", learnerName: "Ananya Singh",  initials: "AS", avatarColor: "#6B3FA0", goal: "Business Analyst",mentorName: "Sarah Chen", progress: 80, status: "Active", order: 3 },
  { id: "pair_4", learnerName: "Tom Brown",     initials: "TB", avatarColor: "#2E3E5C", goal: "UX Designer",     mentorName: "Unassigned",  progress: 0,  status: "Pending", order: 4 },
];

const ACTIVITY = [
  { id: "act_1", text: "Ananya Singh completed 4 items", timeAgo: "2 hours ago",  dotColor: "#22C55E", order: 1 },
  { id: "act_2", text: "Tom Brown submitted assessment",  timeAgo: "5 hours ago",  dotColor: "#F4B942", order: 2 },
  { id: "act_3", text: "Sarah Chen connected to Aditya", timeAgo: "Yesterday",    dotColor: "#3B82F6", order: 3 },
  { id: "act_4", text: "James Wilson deactivated",       timeAgo: "3 days ago",   dotColor: "#9CA3AF", order: 4 },
  { id: "act_5", text: "2 vault articles published",     timeAgo: "4 days ago",   dotColor: "#22C55E", order: 5 },
];

async function seed() {
  console.log("Seeding dashboard data...\n");

  // Pairs
  for (const p of PAIRS) {
    process.stdout.write(`  pairs/${p.id}... `);
    await patch(`pairs/${p.id}`, {
      learnerName: str(p.learnerName),
      initials:    str(p.initials),
      avatarColor: str(p.avatarColor),
      goal:        str(p.goal),
      mentorName:  str(p.mentorName),
      progress:    int(p.progress),
      status:      str(p.status),
      order:       int(p.order),
    });
    console.log("✓");
  }

  // Activity log
  for (const a of ACTIVITY) {
    process.stdout.write(`  activityLog/${a.id}... `);
    await patch(`activityLog/${a.id}`, {
      text:     str(a.text),
      timeAgo:  str(a.timeAgo),
      dotColor: str(a.dotColor),
      order:    int(a.order),
    });
    console.log("✓");
  }

  // Dashboard stats (for totals that can't be derived from pairs alone)
  process.stdout.write(`  config/dashboardStats... `);
  await patch("config/dashboardStats", {
    totalMentors:    int(4),
    totalLearners:   int(5),
    activePairs:     int(3),
    pendingReview:   int(1),
    mentorsDelta:    str("+1 this month"),
    learnersDelta:   str("+2 this month"),
    activePairsNote: str("1 awaiting match"),
    pendingNote:     str("Awaiting mentor"),
  });
  console.log("✓");

  console.log("\nDashboard data seeded successfully.");
}

seed().catch((e) => { console.error(e); process.exit(1); });
