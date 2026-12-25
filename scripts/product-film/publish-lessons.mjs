// Puts the recorded lessons into the Learn hub: film, captions, poster and the list
// the pages read.  node publish-lessons.mjs <folder with one folder per lesson>
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { LESSONS } from "./lessons.mjs";

const from = process.argv[2];
const web = fileURLToPath(new URL("../../apps/web/", import.meta.url));
const out = `${web}public/demos/learn`;
mkdirSync(out, { recursive: true });

// Which guide each film belongs to (its own id unless listed) and where it is shown.
const GUIDE = { "create-account": "account", "connect-whatsapp": "meta-whatsapp-connect", "team-inbox": "first-conversation", "invite-team": "team", contacts: "contacts-and-audience", chatbot: "chatbot-builder", "ai-agent": "knowledge-base", catalog: "commerce", "plans-billing": "subscription", "developer-api": "api", "business-hours": "greetings-and-away", sms: "sms-marketing", email: "email-marketing", "social-posts": "social-publishing", youtube: "youtube-publishing", "whatsapp-calls": "whatsapp-calling" };
const GROUPS = [
  ["start", ["create-account", "connect-whatsapp", "invite-team", "security", "plans-billing", "support-ticket"]],
  ["inbox", ["team-inbox", "support-agent", "quick-replies", "business-hours", "whatsapp-calls", "contacts", "contact-groups", "bookings", "sales-pipeline", "reports"]],
  ["marketing", ["templates", "campaigns", "safe-sending", "drip-sequences", "sms", "email", "social-posts", "youtube", "comment-to-dm", "growth-tools", "lead-sources", "catalog", "payment-links"]],
  ["automation", ["chatbot", "whatsapp-forms", "ai-agent", "ai-receptionist", "vani", "ai-apps", "auto-reminders", "integrations", "developer-api"]],
  ["partners", ["partner-customers", "partner-pricing", "partner-support", "white-label", "white-label-domain"]],
];

const list = GROUPS.flatMap(([group, ids]) => ids.map((id) => {
  const lesson = LESSONS.find((item) => item.id === id);
  const folder = `${from}/${id}`;
  const timeline = JSON.parse(readFileSync(`${folder}/timeline.json`, "utf8"));
  copyFileSync(`${folder}/voice.mp4`, `${out}/${id}.mp4`);
  copyFileSync(`${folder}/captions.vtt`, `${out}/${id}.vtt`);
  const picture = timeline.shots.filter(({ t }) => t <= timeline.length * 0.55).pop();
  execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "70", "-Z", "960", `${folder}/${picture.file}`, "--out", `${out}/${id}.jpg`], { stdio: "ignore" });
  return { id, title: lesson.title, group, guideId: GUIDE[id] ?? id, seconds: Math.round(timeline.length) };
}));
if (list.length !== LESSONS.length) throw new Error("Every lesson needs a place in GROUPS");
writeFileSync(`${web}app/learn/lessonVideos.ts`, `// Written by scripts/product-film/publish-lessons.mjs. Run it again after recording.
export type LessonVideo = { id: string; title: string; group: "start" | "inbox" | "marketing" | "automation" | "partners"; guideId: string; seconds: number };

export const LESSON_VIDEOS: readonly LessonVideo[] = [
${list.map((item) => `  { id: ${JSON.stringify(item.id)}, title: ${JSON.stringify(item.title)}, group: "${item.group}", guideId: "${item.guideId}", seconds: ${item.seconds} },`).join("\n")}
];
`);
console.log(list.length, "lessons,", Math.round(list.reduce((sum, item) => sum + item.seconds, 0) / 60), "minutes");
