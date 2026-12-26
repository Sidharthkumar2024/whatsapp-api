import { STARTER_INDUSTRIES, TEMPLATE_STARTERS, type TemplateStarter } from "../../app/templates/templateStarters";

export const TEMPLATE_LANGUAGE_NAMES: Record<TemplateStarter["language"], string> = { en_US: "English", hi: "Hindi", gu: "Gujarati" };
const CATEGORY_NAMES: Record<TemplateStarter["category"], string> = { MARKETING: "Marketing", UTILITY: "Utility", AUTHENTICATION: "Login code" };

const familyId = (template: TemplateStarter) => template.language === "en_US" ? template.id : template.id.replace(new RegExp(`-${template.language}$`), "");
const byId = new Map(TEMPLATE_STARTERS.map(template => [template.id, template]));
const englishTitles = new Set(TEMPLATE_STARTERS.filter(template => template.language === "en_US").map(template => template.title));

/** The English name of a template, so a Hindi page can also be found in English. */
export function templateEnglishName(template: TemplateStarter): string {
  if (template.language === "en_US") return template.title;
  const original = byId.get(familyId(template))?.title;
  if (original) return original;
  const words = familyId(template).replace(/-/g, " ");
  const name = words.charAt(0).toUpperCase() + words.slice(1);
  return englishTitles.has(name) ? `${name} (second version)` : name;
}

/** The message with its sample values filled in. */
export function templatePreview(template: TemplateStarter): string {
  return template.body.replace(/\{\{(\d+)\}\}/g, (_, n: string) => template.samples[n] ?? `[value ${n}]`);
}

export function templatePageTitle(template: TemplateStarter): string {
  const title = `${templateEnglishName(template)}: WhatsApp template`;
  return template.language === "en_US" ? title : `${title} in ${TEMPLATE_LANGUAGE_NAMES[template.language]}`;
}

export function templatePageDescription(template: TemplateStarter): string {
  const start = `${CATEGORY_NAMES[template.category]} WhatsApp template in ${TEMPLATE_LANGUAGE_NAMES[template.language]} for ${STARTER_INDUSTRIES[template.industry]}: ${templateEnglishName(template)}. `;
  const message = templatePreview(template).replace(/\s+/g, " ").trim();
  const room = 157 - start.length;
  if (message.length <= room) return `${start}“${message}”`;
  const cut = message.slice(0, room - 1);
  return `${start}“${cut.slice(0, Math.max(cut.lastIndexOf(" "), room - 20))}…”`;
}

/** The same template in the other languages we have it in. */
export function templateTranslations(template: TemplateStarter): TemplateStarter[] {
  return TEMPLATE_STARTERS.filter(other => other.id !== template.id && familyId(other) === familyId(template));
}

/** The next templates for the same business, in a circle, so every page is linked from another one. */
export function relatedTemplates(template: TemplateStarter, count = 6): TemplateStarter[] {
  const group = TEMPLATE_STARTERS.filter(other => other.industry === template.industry);
  const at = group.indexOf(template);
  return [...group.slice(at + 1), ...group.slice(0, at)].slice(0, count);
}

const repeated = new Set<string>();
const seen = new Set<string>();
for (const template of TEMPLATE_STARTERS) {
  const wording = `${template.language} ${template.body.replace(/\{\{\d+\}\}/g, "#").trim()}`;
  if (seen.has(wording)) repeated.add(template.id);
  seen.add(wording);
}

/** True when an earlier template has the same wording. Search engines are asked to list only the first. */
export function repeatsAnotherTemplate(template: TemplateStarter): boolean {
  return repeated.has(template.id);
}
