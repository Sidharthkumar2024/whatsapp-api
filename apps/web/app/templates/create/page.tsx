"use client";

// Guided WhatsApp Template builder (2-step wizard), modeled on Meta's
// own template composer:
//
//   Step 1 — pick a category (Marketing / Utility / Authentication) and a
//            template type, with a live preview of what each produces.
//   Step 2 — compose the components (header, body with formatting + variables,
//            footer, typed buttons) against a live phone preview, then submit.
//
// Posts to POST /api/v1/templates with the richer component fields
// (headerType / headerMediaUrl / buttons) the backend now accepts. The
// inline quick-create form on /templates still exists for power users; this
// is the friendly, preview-driven path.

import { useEffect, useId, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { hasGroupedTemplateButtons, WA_TEMPLATE_BUTTON_LIMITS } from "@nexaflow/shared";
import Link from "next/link";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, ChevronDown, ClipboardCopy, GalleryHorizontal, GripVertical, KeyRound, LayoutTemplate, Link2, MapPin, MessageSquare, Phone, Plus, Receipt, ShoppingBag, Timer, Trash2, Upload, Workflow, type LucideIcon } from "lucide-react";
import { useAuth } from "../../../src/hooks/useAuth";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { API_BASE, api, ApiClientError, getBrowserAccessToken } from "../../../src/lib/api";
import { TEMPLATE_STARTERS, type TemplateStarter } from "../templateStarters";
import { TemplatePhoneFrame } from "../TemplatePhoneFrame";
import { takeAiDraft } from "../../../src/lib/aiDraftHandoff";

type Category = "MARKETING" | "UTILITY" | "AUTHENTICATION";
type TemplateType = "CUSTOM" | "CATALOGUE" | "FLOWS" | "ORDER_DETAILS" | "CAROUSEL" | "LIMITED_TIME_OFFER" | "OTP";
type HeaderType = "NONE" | "TEXT" | "IMAGE" | "VIDEO" | "DOCUMENT" | "LOCATION" | "GIF";
type ButtonType =
  | "QUICK_REPLY"
  | "URL"
  | "PHONE_NUMBER"
  | "COPY_CODE"
  | "FLOW"
  | "CATALOG"
  | "MPM"
  | "ORDER_DETAILS"
  | "OTP";
type OtpType = "COPY_CODE" | "ONE_TAP" | "ZERO_TAP";

interface DraftButton {
  id: number;
  type: ButtonType;
  text: string;
  url?: string;
  phoneNumber?: string;
  offerCode?: string;
  flowId?: string;
  otpType?: OtpType;
}

interface CarouselCardDraft {
  id: number;
  headerType: HeaderType; // NONE | IMAGE | VIDEO for carousel cards
  headerMediaUrl: string;
  bodyText: string;
  buttons: DraftButton[];
  samples: Record<string, string>; // example values for this card's {{n}}
}

function reorderButtons(buttons: DraftButton[], sourceId: number, targetId: number, isOffer = false): DraftButton[] {
  const from = buttons.findIndex((button) => button.id === sourceId);
  const to = buttons.findIndex((button) => button.id === targetId);
  if (from < 0 || to < 0 || from === to) return buttons;
  const reordered = [...buttons];
  const [moved] = reordered.splice(from, 1);
  reordered.splice(to, 0, moved);
  const validOfferOrder = !isOffer || reordered.length < 2 || reordered[0].type === "COPY_CODE";
  return validOfferOrder && hasGroupedTemplateButtons(reordered) ? reordered : buttons;
}

function moveButton(buttons: DraftButton[], id: number, offset: -1 | 1, isOffer = false): DraftButton[] {
  const from = buttons.findIndex((button) => button.id === id);
  const neighbor = from >= 0 ? buttons[from + offset] : undefined;
  return neighbor ? reorderButtons(buttons, id, neighbor.id, isOffer) : buttons;
}

const BUTTON_DRAG_TYPE = "application/x-nexaflow-template-button";

function buttonDragType(listId: string) {
  return `${BUTTON_DRAG_TYPE}.${listId}`;
}

/** Map a draft button to the API payload shape (only its type-specific field). */
function buttonToPayload(b: DraftButton): Record<string, unknown> {
  const base: Record<string, unknown> = { type: b.type, text: b.text.trim() };
  if (b.type === "URL") base.url = b.url?.trim();
  if (b.type === "PHONE_NUMBER") base.phoneNumber = b.phoneNumber?.trim();
  if (b.type === "COPY_CODE") base.offerCode = b.offerCode?.trim();
  if (b.type === "FLOW" && b.flowId?.trim()) base.flowId = b.flowId.trim();
  if (b.type === "OTP") base.otpType = b.otpType ?? "COPY_CODE";
  return base;
}

const CATEGORIES = {
  MARKETING: { label: "Marketing", description: "Offers, promotions and product announcements.", icon: ShoppingBag, tone: "bg-[var(--nx-brand-soft)] text-[#5b21b6] [[data-portal-appearance=dark]_&]:text-[#ddd6fe]" },
  UTILITY: { label: "Utility", description: "Order updates, appointment reminders and receipts.", icon: Receipt, tone: "bg-[var(--nx-live-soft)] text-[#126248]" },
  AUTHENTICATION: { label: "Authentication", description: "Verification codes for sign-in and account security.", icon: KeyRound, tone: "bg-[var(--nx-warning-soft)] text-amber-800" },
} satisfies Record<Category, { label: string; description: string; icon: typeof MessageSquare; tone: string }>;
const COMPONENT_CARD = "rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 sm:p-5";
const FIELD_LABEL = "text-sm font-semibold text-[var(--nx-text)]";

const TEMPLATE_TYPES: Record<Category, readonly TemplateType[]> = {
  MARKETING: ["CUSTOM", "CATALOGUE", "FLOWS", "ORDER_DETAILS", "CAROUSEL", "LIMITED_TIME_OFFER"],
  UTILITY: ["CUSTOM", "CATALOGUE", "FLOWS", "ORDER_DETAILS", "CAROUSEL"],
  AUTHENTICATION: ["OTP"],
};

const FORMATS = {
  CUSTOM: { label: "Standard", description: "A flexible message with optional media and action buttons.", icon: MessageSquare, goodFor: "Personalised offers, reminders, and notifications", customize: "Header, body, footer, and buttons" },
  CATALOGUE: { label: "Catalogue", description: "Let customers browse your catalogue or a selection of products.", icon: ShoppingBag, goodFor: "Helping customers discover products", customize: "Full catalogue or multi-product layout, body, and footer" },
  FLOWS: { label: "Flows", description: "Open a WhatsApp Flow from the message.", icon: Workflow, goodFor: "Feedback, registrations, and bookings", customize: "Message components and the linked WhatsApp Flow" },
  ORDER_DETAILS: { label: "Order Details", description: "Send an itemised order with a review and payment button.", icon: Receipt, goodFor: "Sharing an order with a customer", customize: "Body, footer, and the review button label" },
  CAROUSEL: { label: "Carousel", description: "Share a message with up to 10 swipeable cards.", icon: GalleryHorizontal, goodFor: "Showing several products or offers", customize: "Message body, card media, card text, and card buttons" },
  LIMITED_TIME_OFFER: { label: "Limited-time offer", description: "Highlight an offer and give customers a code to copy.", icon: Timer, goodFor: "Time-sensitive promotions", customize: "Offer line, optional countdown, and action buttons" },
  OTP: { label: "One-time passcode", description: "Send a verification code in a fixed message format.", icon: KeyRound, goodFor: "Account sign-in and verification", customize: "Delivery method, security notice, and expiry" },
} satisfies Record<TemplateType, { label: string; description: string; icon: typeof MessageSquare; goodFor: string; customize: string }>;

const LANGUAGES = [
  { code: "en_US", label: "English (US)" },
  { code: "en_GB", label: "English (UK)" },
  { code: "hi", label: "Hindi" },
  { code: "gu", label: "Gujarati" },
  { code: "es_ES", label: "Spanish (Spain)" },
  { code: "es", label: "Spanish" },
  { code: "pt_BR", label: "Portuguese (Brazil)" },
  { code: "ar", label: "Arabic" },
  { code: "fr", label: "French" },
  { code: "de", label: "German" },
  { code: "id", label: "Indonesian" },
  { code: "ms", label: "Malay" },
  { code: "ta", label: "Tamil" },
];

const HEADER_OPTIONS: Array<{ value: HeaderType; label: string }> = [
  { value: "NONE", label: "None" },
  { value: "TEXT", label: "Text" },
  { value: "IMAGE", label: "Image" },
  { value: "VIDEO", label: "Video" },
  { value: "DOCUMENT", label: "Document" },
  { value: "LOCATION", label: "Location" },
  { value: "GIF", label: "GIF" },
];

const TEMPLATE_MEDIA = {
  IMAGE: { kind: "image", label: "Image", mime: ["image/jpeg", "image/png"], formats: "JPEG or PNG", maxMb: 5, maxBytes: 5 * 1024 * 1024 },
  VIDEO: { kind: "video", label: "Video", mime: ["video/mp4"], formats: "MP4", maxMb: 16, maxBytes: 16 * 1024 * 1024 },
  DOCUMENT: { kind: "document", label: "Document", mime: ["application/pdf"], formats: "PDF", maxMb: 20, maxBytes: 20 * 1024 * 1024 },
  GIF: { kind: "gif", label: "GIF", mime: ["video/mp4"], formats: "MP4", maxMb: 3.5, maxBytes: 3_500_000 },
} as const;
type MediaHeaderType = keyof typeof TEMPLATE_MEDIA;

function isMediaHeader(type: HeaderType): type is MediaHeaderType {
  return type in TEMPLATE_MEDIA;
}

const BUTTON_ICONS: Record<ButtonType, LucideIcon> = {
  QUICK_REPLY: MessageSquare, URL: Link2, PHONE_NUMBER: Phone, COPY_CODE: ClipboardCopy,
  FLOW: Workflow, CATALOG: ShoppingBag, MPM: ShoppingBag, ORDER_DETAILS: Receipt, OTP: KeyRound,
};

const BUTTON_MENU: Array<{ type: ButtonType; label: string; defaultText: string }> = [
  { type: "QUICK_REPLY", label: "Custom (quick reply)", defaultText: "Stop promotions" },
  { type: "URL", label: "Visit website", defaultText: "Visit website" },
  { type: "PHONE_NUMBER", label: "Call phone number", defaultText: "Call us" },
  { type: "COPY_CODE", label: "Copy offer code", defaultText: "Copy code" },
  { type: "FLOW", label: "Complete flow", defaultText: "Get started" },
];

function buttonLimitReason(buttons: DraftButton[], type: ButtonType, max: number, isOffer = false): string | undefined {
  if (buttons.length >= max) return `Up to ${max} buttons`;
  const limits: Partial<Record<ButtonType, number>> = WA_TEMPLATE_BUTTON_LIMITS;
  const limit = isOffer && type === "URL" ? 1 : limits[type];
  if (limit && buttons.filter((button) => button.type === type).length >= limit) {
    return limit === 1 ? "Limit of 1 reached" : `Limit of ${limit} reached`;
  }
}

function makeDraftButton(type: ButtonType, id: number, buttons: DraftButton[]): DraftButton {
  const { defaultText } = BUTTON_MENU.find((option) => option.type === type)!;
  const used = new Set(buttons.map((button) => button.text.trim()));
  let text = defaultText;
  for (let suffix = 2; used.has(text); suffix++) text = `${defaultText} ${suffix}`;
  return { id, type, text };
}

const VARIABLE_SUGGESTIONS = [
  { label: "First name", sample: "Asha" },
  { label: "Last name", sample: "Sharma" },
] as const;
type VariableSuggestion = (typeof VARIABLE_SUGGESTIONS)[number];

const OTP_COPY = {
  en: { body: "{{1}} is your verification code.", security: "For your security, do not share this code.", expiry: (minutes: number) => `This code expires in ${minutes} minutes.` },
  hi: { body: "आपका सत्यापन कोड {{1}} है।", security: "अपनी सुरक्षा के लिए यह कोड किसी के साथ साझा न करें।", expiry: (minutes: number) => `यह कोड ${minutes} मिनट में समाप्त होगा।` },
  gu: { body: "તમારો ચકાસણી કોડ {{1}} છે.", security: "તમારી સુરક્ષા માટે આ કોડ કોઈની સાથે શેર કરશો નહીં.", expiry: (minutes: number) => `આ કોડ ${minutes} મિનિટમાં સમાપ્ત થશે.` },
};

function presetBody(category: Category, type: TemplateType): string {
  if (category === "AUTHENTICATION" || type === "OTP") {
    return "{{1}} is your verification code. For your security, do not share this code.";
  }
  if (type === "CATALOGUE") return category === "UTILITY"
    ? "Hi {{1}}, here is the catalogue you requested. Tap below to browse the products."
    : "Hi {{1}}, our latest collection is here. Browse the catalogue to see what’s new.";
  if (type === "FLOWS") return category === "UTILITY"
    ? "Hi {{1}}, please tap below to complete your appointment details."
    : "Hi {{1}}, interested in our new collection? Tell us what you’d like to see.";
  if (type === "ORDER_DETAILS") return "Hi {{1}}, your order #{{2}} is ready for review. Tap below to see the details.";
  if (type === "CAROUSEL") return category === "UTILITY"
    ? "Hi {{1}}, swipe through the options you requested."
    : "Hi {{1}}, swipe to explore a few favourites from our new collection.";
  if (type === "LIMITED_TIME_OFFER") return "Hi {{1}}, take 10% off your next order with code SAVE10.";
  if (category === "UTILITY") {
    return "Hi {{1}}, your order #{{2}} has been confirmed and will be delivered by {{3}}.";
  }
  return "Hi {{1}}, we're running a special offer just for you. Use code {{2}} for 20% off this week!";
}

/** Distinct {{n}} placeholders found in a string, ascending. */
function placeholders(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)) found.add(String(Number(m[1])));
  return [...found].sort((a, b) => Number(a) - Number(b));
}

function sampleMediaUrl(value: string) {
  const url = value.trim();
  try {
    const parsed = new URL(url);
    return /^https?:\/\/\S+$/.test(url) && !parsed.username && !parsed.password ? url : undefined;
  } catch {
    return undefined;
  }
}

async function uploadTemplateMedia(file: File, type: MediaHeaderType) {
  const { kind, mime, formats, maxMb, maxBytes } = TEMPLATE_MEDIA[type];
  if (!(mime as readonly string[]).includes(file.type)) throw new Error(`Supported formats: ${formats}.`);
  if (!file.size || file.size > maxBytes) throw new Error(`Choose a non-empty file up to ${maxMb} MB.`);
  const token = await getBrowserAccessToken();
  const query = new URLSearchParams({ kind, fileName: file.name });
  const response = await fetch(`${API_BASE}/api/v1/media/template-upload?${query}`, {
    method: "POST",
    headers: { "Content-Type": file.type, ...(token && { Authorization: `Bearer ${token}` }) },
    body: file,
  });
  const result = await response.json().catch(() => null) as { success?: boolean; data?: { url: string }; error?: { message?: string } } | null;
  if (!response.ok || !result?.success || !result.data?.url) throw new Error(result?.error?.message ?? "Could not upload the media sample.");
  const url = sampleMediaUrl(new URL(result.data.url, API_BASE || window.location.origin).href);
  if (!url) throw new Error("The upload did not return a usable media link.");
  return url;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Render WhatsApp-flavoured markdown (*bold* _italic_ ~strike~ ```mono```)
// to safe HTML, substituting sample values for {{n}} (or a chip when blank).
function renderWhatsApp(text: string, samples: Record<string, string>): string {
  let html = escapeHtml(text);
  html = html.replace(/```([\s\S]+?)```/g, '<code class="rounded bg-black/10 px-1 font-mono text-[11px]">$1</code>');
  html = html.replace(/\*(\S(?:[\s\S]*?\S)?)\*/g, "<strong>$1</strong>");
  html = html.replace(/_(\S(?:[\s\S]*?\S)?)_/g, "<em>$1</em>");
  html = html.replace(/~(\S(?:[\s\S]*?\S)?)~/g, "<del>$1</del>");
  html = html.replace(/\{\{\s*(\d+)\s*\}\}/g, (_match, n: string) => {
    const sample = samples[String(Number(n))]?.trim();
    return sample
      ? escapeHtml(sample)
      : `<span class="rounded bg-amber-100 px-1 text-[11px] font-medium text-amber-800">{{${n}}}</span>`;
  });
  return html.replace(/\n/g, "<br/>");
}

export default function CreateTemplatePage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN"],
  });
  const router = useRouter();

  const [step, setStep] = useState<1 | 2>(1);
  const [category, setCategory] = useState<Category>("MARKETING");
  const [templateType, setTemplateType] = useState<TemplateType>("CUSTOM");

  const [name, setName] = useState("");
  const [language, setLanguage] = useState("en_US");
  const [headerType, setHeaderType] = useState<HeaderType>("NONE");
  const [headerText, setHeaderText] = useState("");
  const [headerSample, setHeaderSample] = useState("");
  const [headerSampleLabel, setHeaderSampleLabel] = useState<string>();
  const [headerMediaUrl, setHeaderMediaUrl] = useState("");
  const [mediaUploading, setMediaUploading] = useState(false);
  const mediaUploadPending = useRef(false);
  const [bodyText, setBodyText] = useState("");
  const [footerText, setFooterText] = useState("");
  const [buttons, setButtons] = useState<DraftButton[]>([]);
  const [samples, setSamples] = useState<Record<string, string>>({});
  const [sampleLabels, setSampleLabels] = useState<Record<string, string>>({});
  const [catalogFormat, setCatalogFormat] = useState<"CATALOG_MESSAGE" | "MPM">("CATALOG_MESSAGE");
  const [orderButtonText, setOrderButtonText] = useState("Review and Pay");
  const [cards, setCards] = useState<CarouselCardDraft[]>([
    { id: 0, headerType: "IMAGE", headerMediaUrl: "", bodyText: "", buttons: [], samples: {} },
  ]);
  const [activeCard, setActiveCard] = useState(0);
  const nextCardId = useRef(1);
  // Authentication (OTP) composer state.
  const [otpDelivery, setOtpDelivery] = useState<OtpType>("COPY_CODE");
  const [otpButtonText, setOtpButtonText] = useState("Copy code");
  const [addSecurity, setAddSecurity] = useState(true);
  const [addExpiry, setAddExpiry] = useState(false);
  const [expiryMinutes, setExpiryMinutes] = useState(5);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [editLoading, setEditLoading] = useState(false);
  const [starterLoading, setStarterLoading] = useState(false);
  const [starterError, setStarterError] = useState<string | null>(null);

  // Per-type Step-2 layout: Catalogue and Order Details replace the header +
  // free-form buttons with a system-driven button; Carousel swaps the whole
  // component area for a card builder; Authentication is a fixed OTP composer;
  // everything else uses the standard builder.
  const isCatalogue = templateType === "CATALOGUE";
  const isOrderDetails = templateType === "ORDER_DETAILS";
  const isCarousel = templateType === "CAROUSEL";
  const isAuth = templateType === "OTP";
  const isStandard = !isCatalogue && !isOrderDetails && !isCarousel && !isAuth;

  // Authentication body/footer are composed from the fixed OTP format.
  const otpCopy = language === "hi" || language === "gu" ? OTP_COPY[language] : OTP_COPY.en;
  const authBody = addSecurity ? `${otpCopy.body} ${otpCopy.security}` : otpCopy.body;
  const authFooter = addExpiry ? otpCopy.expiry(expiryMinutes) : "";

  // Limited-time offer (ADR-075): a short offer line and an optional countdown.
  const [offerText, setOfferText] = useState("Ends soon!");
  const [offerCountdown, setOfferCountdown] = useState(true);
  const isOffer = templateType === "LIMITED_TIME_OFFER";

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [saveAttempted, setSaveAttempted] = useState(false);

  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const headerRef = useRef<HTMLInputElement | null>(null);
  const cardBodyRef = useRef<HTMLTextAreaElement | null>(null);
  const nextBtnId = useRef(1);

  useEffect(() => {
    const editId = new URLSearchParams(window.location.search).get("edit");
    if (!editId || !user) return;
    const request = new AbortController();
    setEditLoading(true);
    type SavedDraft = {
      id: string; name: string; language: string; category: Category; status: string;
      templateType: TemplateType | null; metaTemplateId: string | null; approvalReason: string | null;
      headerType: HeaderType | null; headerText: string | null; headerMediaUrl: string | null;
      bodyText: string; footerText: string | null; buttons: Omit<DraftButton, "id">[] | null;
      samples: { body?: string[]; header?: string } | null;
    };
    void api.get<SavedDraft[]>( "/api/v1/templates", { signal: request.signal }).then(items => {
      if (request.signal.aborted) return;
      const saved = items.find(item => item.id === editId);
      if (!saved || saved.status !== "DRAFT" || saved.metaTemplateId ||
        saved.approvalReason === "Meta submission is awaiting confirmation. Sync from Meta before retrying." ||
        (saved.templateType ?? "CUSTOM") !== "CUSTOM" || !["MARKETING", "UTILITY"].includes(saved.category)) {
        setEditError("This template cannot be edited.");
        return;
      }
      setName(saved.name);
      setLanguage(saved.language);
      setCategory(saved.category);
      setHeaderType(saved.headerType ?? (saved.headerText ? "TEXT" : "NONE"));
      setHeaderText(saved.headerText ?? "");
      setHeaderMediaUrl(saved.headerMediaUrl ?? "");
      setHeaderSample(saved.samples?.header ?? "");
      setBodyText(saved.bodyText);
      setFooterText(saved.footerText ?? "");
      setSamples(Object.fromEntries(placeholders(saved.bodyText).map((key, index) => [key, saved.samples?.body?.[index] ?? ""])));
      const savedButtons = (saved.buttons ?? []).map((button, index) => ({ ...button, id: index + 1 }));
      setButtons(savedButtons);
      nextBtnId.current = savedButtons.length + 1;
      setEditingId(saved.id);
      setStep(2);
    }).catch(error => {
      if (!request.signal.aborted) setEditError(error instanceof ApiClientError ? error.message : "Unable to load this draft.");
    }).finally(() => { if (!request.signal.aborted) setEditLoading(false); });
    return () => request.abort();
  }, [user?.id]);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const starterId = query.has("edit") ? null : query.get("starter");
    if (!starterId || !user) return;
    const controller = new AbortController();
    const applyStarter = (starter: TemplateStarter) => {
      setCategory(starter.category);
      setTemplateType(starter.category === "AUTHENTICATION" ? "OTP" : "CUSTOM");
      setName(starter.name);
      setLanguage(starter.language);
      setBodyText(starter.body);
      setFooterText(starter.footer ?? "");
      setSamples({ ...starter.samples });
      if (starter.category === "AUTHENTICATION") {
        const authentication = starter.authentication;
        setOtpButtonText(authentication?.buttonText ?? "Copy code");
        setAddSecurity(authentication?.addSecurityRecommendation ?? true);
        setAddExpiry(authentication?.codeExpirationMinutes !== undefined);
        setExpiryMinutes(authentication?.codeExpirationMinutes ?? 5);
      }
      const replies = starter.quickReplies ?? [];
      setButtons(replies.map((text, index) => ({ id: index + 1, type: "QUICK_REPLY", text })));
      nextBtnId.current = replies.length + 1;
      setStep(2);
    };
    const builtIn = TEMPLATE_STARTERS.find(({ id }) => id === starterId);
    if (builtIn) {
      applyStarter(builtIn);
      return;
    }
    setStarterLoading(true);
    void api.get<TemplateStarter[]>("/api/v1/templates/starters", { signal: controller.signal }).then((entries) => {
      if (controller.signal.aborted) return;
      const starter = entries.find(({ id }) => id === starterId);
      if (starter) applyStarter(starter);
      else setStarterError("This starter is no longer available.");
    }).catch(() => {
      if (!controller.signal.aborted) setStarterError("Unable to load this starter.");
    }).finally(() => {
      if (!controller.signal.aborted) setStarterLoading(false);
    });
    return () => controller.abort();
  }, [user]);

  // AI command bar handoff (ADR-094): open with the drafted template filled in.
  useEffect(() => {
    if (!user) return;
    const ai = takeAiDraft("template");
    if (!ai) return;
    setCategory(ai.category);
    setTemplateType("CUSTOM");
    if (ai.name) setName(ai.name);
    setBodyText(ai.body);
    setSamples(Object.fromEntries(ai.examples.map((value, index) => [String(index + 1), value])));
    setStep(2);
  }, [user]);

  const types = TEMPLATE_TYPES[category];

  function pickCategory(next: Category) {
    setCategory(next);
    const nextType = TEMPLATE_TYPES[next][0];
    setTemplateType(nextType);
    if (next === "AUTHENTICATION" || (next !== "MARKETING" && headerType === "GIF")) setHeaderType("NONE");
  }

  // --- Body formatting helpers (wrap selection, or append marker pair) ------
  function wrapSelection(marker: string, endMarker = marker) {
    const el = bodyRef.current;
    if (!el) {
      setBodyText((b) => b + marker + endMarker);
      return;
    }
    const start = el.selectionStart ?? bodyText.length;
    const end = el.selectionEnd ?? bodyText.length;
    const before = bodyText.slice(0, start);
    const sel = bodyText.slice(start, end) || "text";
    const after = bodyText.slice(end);
    const next = `${before}${marker}${sel}${endMarker}${after}`;
    setBodyText(next);
    // Restore a sensible caret/selection after React re-renders.
    requestAnimationFrame(() => {
      el.focus();
      el.selectionStart = start + marker.length;
      el.selectionEnd = start + marker.length + sel.length;
    });
  }

  function addVariable(suggestion?: VariableSuggestion) {
    const numbers = placeholders(bodyText);
    const next = Number(numbers.at(-1) ?? 0) + 1;
    const variable = `{{${next}}}`;
    if (!suggestion) {
      if (bodyText.length + variable.length <= 1024) setBodyText(`${bodyText}${variable}`);
      return;
    }

    const field = bodyRef.current;
    const start = field?.selectionStart ?? bodyText.length;
    const end = field?.selectionEnd ?? start;
    const body = `${bodyText.slice(0, start)}${variable}${bodyText.slice(end)}`;
    if (body.length > 1024) return;
    setBodyText(body);
    setSamples((current) => ({ ...current, [next]: suggestion.sample }));
    setSampleLabels((current) => ({ ...current, [next]: suggestion.label }));
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(start + variable.length, start + variable.length);
    });
  }

  function addHeaderVariable(suggestion?: VariableSuggestion) {
    if (placeholders(headerText).length) return;
    const field = headerRef.current;
    const start = field?.selectionStart ?? headerText.length;
    const end = field?.selectionEnd ?? start;
    const header = `${headerText.slice(0, start)}{{1}}${headerText.slice(end)}`;
    if (header.length > 60) return;
    setHeaderText(header);
    setHeaderSample(suggestion?.sample ?? "");
    setHeaderSampleLabel(suggestion?.label);
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(start + 5, start + 5);
    });
  }

  // --- Buttons --------------------------------------------------------------
  function addButton(type: ButtonType) {
    setErr(null);
    const reason = buttonLimitReason(buttons, type, WA_TEMPLATE_BUTTON_LIMITS.total, isOffer);
    if (reason) return setErr(reason);
    const button = makeDraftButton(type, nextBtnId.current++, buttons);
    setButtons((current) => {
      if (buttonLimitReason(current, type, WA_TEMPLATE_BUTTON_LIMITS.total, isOffer)) return current;
      if (isOffer && type === "COPY_CODE") return [button, ...current];
      const added = [...current, button];
      if (hasGroupedTemplateButtons(added)) return added;
      const firstOpposite = current.findIndex((item) => (item.type === "QUICK_REPLY") !== (type === "QUICK_REPLY"));
      return [...current.slice(0, firstOpposite), button, ...current.slice(firstOpposite)];
    });
  }

  function updateButton(id: number, patch: Partial<DraftButton>) {
    setButtons((bs) => bs.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  }

  function removeButton(id: number) {
    setButtons((bs) => bs.filter((b) => b.id !== id));
  }

  // --- Carousel cards -------------------------------------------------------
  function addCard() {
    setErr(null);
    if (cards.length >= 10) return setErr("A carousel can have at most 10 cards.");
    setCards((cs) => [
      ...cs,
      { id: nextCardId.current++, headerType: "IMAGE", headerMediaUrl: "", bodyText: "", buttons: [], samples: {} },
    ]);
    setActiveCard(cards.length);
  }

  function removeCard(idx: number) {
    setCards((cs) => (cs.length <= 1 ? cs : cs.filter((_, i) => i !== idx)));
    setActiveCard((a) => (a >= idx && a > 0 ? a - 1 : a));
  }

  function updateCard(idx: number, patch: Partial<CarouselCardDraft>) {
    setCards((cs) => cs.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  }

  function addCardButton(idx: number, type: ButtonType) {
    setErr(null);
    const list = cards[idx]?.buttons ?? [];
    const reason = buttonLimitReason(list, type, WA_TEMPLATE_BUTTON_LIMITS.carouselCard);
    if (reason) return setErr(reason);
    const button = makeDraftButton(type, nextBtnId.current++, list);
    setCards((current) => current.map((entry, index) => (
      index === idx && !buttonLimitReason(entry.buttons, type, WA_TEMPLATE_BUTTON_LIMITS.carouselCard)
        ? { ...entry, buttons: [...entry.buttons, button] }
        : entry
    )));
  }

  function updateCardButton(idx: number, bid: number, patch: Partial<DraftButton>) {
    setCards((cs) =>
      cs.map((c, i) =>
        i === idx ? { ...c, buttons: c.buttons.map((b) => (b.id === bid ? { ...b, ...patch } : b)) } : c,
      ),
    );
  }

  function removeCardButton(idx: number, bid: number) {
    setCards((cs) =>
      cs.map((c, i) => (i === idx ? { ...c, buttons: c.buttons.filter((b) => b.id !== bid) } : c)),
    );
  }

  // Wrap the selection in the active card's body (only that editor is mounted).
  function wrapCardSelection(marker: string, endMarker = marker) {
    const idx = Math.min(activeCard, cards.length - 1);
    const target = cards[idx];
    if (!target) return;
    const el = cardBodyRef.current;
    const body = target.bodyText;
    if (!el) {
      updateCard(idx, { bodyText: body + marker + endMarker });
      return;
    }
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const sel = body.slice(start, end) || "text";
    updateCard(idx, { bodyText: `${body.slice(0, start)}${marker}${sel}${endMarker}${body.slice(end)}` });
    requestAnimationFrame(() => {
      el.focus();
      el.selectionStart = start + marker.length;
      el.selectionEnd = start + marker.length + sel.length;
    });
  }

  const bodyVariables = placeholders(bodyText);
  const headerVariable = isStandard && headerType === "TEXT" ? placeholders(headerText)[0] : undefined;

  // Buttons as they appear on the message: Catalogue/Order Details synthesize a
  // single system button; standard templates use the builder's buttons.
  const previewButtons = useMemo<DraftButton[]>(() => {
    if (isCatalogue)
      return [
        {
          id: -1,
          type: catalogFormat === "MPM" ? "MPM" : "CATALOG",
          text: catalogFormat === "MPM" ? "View items" : "View catalog",
        },
      ];
    if (isOrderDetails)
      return [{ id: -2, type: "ORDER_DETAILS", text: orderButtonText.trim() || "Review and Pay" }];
    if (isAuth)
      // A button is always sent — even zero-tap keeps it as the backup method.
      return [
        {
          id: -3,
          type: "OTP",
          text: otpButtonText.trim() || (otpDelivery === "ONE_TAP" ? "Autofill" : "Copy code"),
          otpType: otpDelivery,
        },
      ];
    return buttons;
  }, [isCatalogue, isOrderDetails, isAuth, catalogFormat, orderButtonText, otpDelivery, otpButtonText, buttons]);

  // Clamp the active card index (it can dangle after a card is removed).
  const activeIdx = Math.min(activeCard, cards.length - 1);
  const card = cards[activeIdx];

  function draftIssues() {
    const issues: string[] = [];
    if (!/^[a-z0-9_]+$/.test(name.trim())) issues.push("Use lowercase letters, digits or underscores for the template name.");
    if (!isAuth) {
      if (!bodyText.trim()) issues.push("Add the message body.");
      else if (!bodyText.replace(/\{\{\s*\d+\s*\}\}/g, "").trim()) issues.push("Add text around the body variables.");
      if (/\{\{\s*\d+\s*\}\}\s*\{\{\s*\d+\s*\}\}/.test(bodyText)) issues.push("Separate consecutive body variables with text.");
      if (bodyVariables.some((value, index) => Number(value) !== index + 1)) issues.push("Number body variables starting with {{1}} without gaps.");
      if (!isCarousel && !isOffer && placeholders(footerText).length) issues.push("Remove variables from the footer.");
    }
    if (isOffer) {
      if (!offerText.trim()) issues.push("Add the offer line.");
      if (bodyText.length > 600) issues.push("Keep the offer message to 600 characters or fewer.");
      if (buttons.filter((b) => b.type === "URL").length !== 1) issues.push("Add exactly one website button to the offer.");
    }
    if (isStandard) {
      if (headerType === "TEXT" && !headerText.trim()) issues.push("Add header text or set the header to None.");
      if (headerType === "TEXT" && placeholders(headerText).length > 1) issues.push("Use at most one header variable.");
      if (isMediaHeader(headerType)) {
        if (!headerMediaUrl.trim()) issues.push("Upload a header media sample or enter its URL.");
        else if (!sampleMediaUrl(headerMediaUrl)) issues.push("Enter a valid HTTP(S) link for the header media.");
      }
    }
    if (isCarousel && cards.some((c) => !c.bodyText.trim())) issues.push("Add text to each carousel card.");
    if (isCarousel && cards.some((c) => isMediaHeader(c.headerType) && !sampleMediaUrl(c.headerMediaUrl)))
      issues.push("Upload a sample or enter a valid media URL for every carousel media header.");
    return issues;
  }

  const reviewIssues = [
    ...draftIssues(),
    ...(headerVariable && !headerSample.trim() ? ["Add an example for the header variable."] : []),
    ...(!isAuth && bodyVariables.some((value) => !samples[value]?.trim()) ? ["Add an example for each body variable."] : []),
  ];

  async function saveDraft() {
    if (busy || mediaUploadPending.current) return;
    setErr(null);
    if (reviewIssues.length) {
      setSaveAttempted(true);
      return;
    }
    const cleanName = name.trim();
    const effHeaderType: HeaderType = isStandard ? headerType : "NONE";
    let carouselPayload: Array<Record<string, unknown>> | undefined;
    if (isCarousel) {
      carouselPayload = cards.map((c) => {
        const cardSamples = placeholders(c.bodyText).map((n) => c.samples[n]?.trim() ?? "");
        return {
          headerType: c.headerType,
          headerMediaUrl:
            isMediaHeader(c.headerType) && c.headerMediaUrl.trim()
              ? c.headerMediaUrl.trim()
              : undefined,
          bodyText: c.bodyText.trim(),
          buttons: c.buttons.map(buttonToPayload),
          samples: cardSamples.some(Boolean) ? cardSamples : undefined,
        };
      });
    }

    const payloadButtons = previewButtons.map(buttonToPayload);

    // Example values Meta requires for variables: ordered by the body's (and
    // header's) {{n}} placeholders, pulled from the sample-values inputs.
    const effBody = isAuth ? authBody : bodyText;
    const bodySamples = isAuth ? [] : bodyVariables.map((n) => samples[n]?.trim() ?? "");
    const savedHeaderSample = headerVariable ? headerSample.trim() : "";
    const bodyHasSample = bodySamples.some(Boolean);
    const samplesPayload = isAuth
      ? { authentication: { addSecurityRecommendation: addSecurity, ...(addExpiry && { codeExpirationMinutes: expiryMinutes }) } }
      : bodyHasSample || savedHeaderSample
        ? {
            ...(bodyHasSample ? { body: bodySamples } : {}),
            ...(savedHeaderSample ? { header: savedHeaderSample } : {}),
          }
        : undefined;

    setBusy(true);
    try {
      const content = {
        headerType: effHeaderType,
        headerText: effHeaderType === "TEXT" ? headerText.trim() || undefined : undefined,
        headerMediaUrl: isMediaHeader(effHeaderType) && headerMediaUrl.trim() ? headerMediaUrl.trim() : undefined,
        bodyText: effBody.trim(),
        footerText: isAuth ? authFooter || undefined : isCarousel || isOffer ? undefined : footerText.trim() || undefined,
        buttons: isCarousel ? undefined : payloadButtons,
        samples: samplesPayload,
      };
      const draft = editingId
        ? await api.patch<{ id: string }>(`/api/v1/templates/${encodeURIComponent(editingId)}`, content)
        : await api.post<{ id: string }>("/api/v1/templates", {
        ...content,
        name: cleanName,
        category,
        templateType,
        catalogFormat: isCatalogue ? catalogFormat : undefined,
        language,
        carousel: carouselPayload && carouselPayload.length ? carouselPayload : undefined,
        offer: isOffer ? { text: offerText.trim(), hasExpiration: offerCountdown } : undefined,
      });
      router.push(`/templates?draft=${encodeURIComponent(draft.id)}`);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to create template.");
      setBusy(false);
    }
  }

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading...</div>;
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      {editLoading && <p role="status">Loading template draft…</p>}
      {editError && <p role="alert" className="nx-action-danger">{editError} <Link href="/templates">Back to templates</Link></p>}
      {starterLoading && <p role="status" className="mb-4 text-sm text-slate-600">Loading template starter…</p>}
      {starterError && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{starterError} <Link className="underline" href="/templates?view=library">Open the library</Link></p>}
      <div hidden={editLoading || Boolean(editError)} inert={starterLoading}>
      <header className="mb-5 flex min-w-0 flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <nav aria-label="Template navigation" className="mb-2 text-xs">
            <Link href="/templates" className="inline-flex items-center gap-1.5 font-semibold text-[var(--nx-muted)] hover:text-[var(--nx-text)]">
              <ArrowLeft size={14} aria-hidden="true" />
              WhatsApp templates
            </Link>{" "}
          </nav>
          <h1 className="break-words text-2xl font-bold tracking-tight text-[var(--nx-text)]">{step === 1 ? "New template" : name || "New template"}</h1>
          {step === 2 && <p className="mt-1 text-sm text-[var(--nx-muted)]">{LANGUAGES.find((item) => item.code === language)?.label ?? language} · {CATEGORIES[category].label} · {FORMATS[templateType].label}</p>}
        </div>
        {step === 1 ? <StepBadge step={step} /> : (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="rounded-full border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-3 py-1.5 text-xs font-semibold text-[var(--nx-muted)]">Draft</span>
            <span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${reviewIssues.length ? "bg-[var(--nx-warning-soft)] text-[var(--nx-warning)]" : "bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]"}`}>
              {reviewIssues.length ? `${reviewIssues.length} ${reviewIssues.length === 1 ? "issue" : "issues"}` : "Ready for review"}
            </span>
            {!editingId && <button type="button" disabled={busy || mediaUploading} onClick={() => setStep(1)} className="nx-workspace-button min-h-10 rounded-xl px-3"><ArrowLeft size={15} aria-hidden="true" /> Back</button>}
            <button type="button" disabled={busy || mediaUploading} onClick={() => void saveDraft()} className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4">{busy ? "Saving…" : editingId ? "Save changes" : "Save draft"}</button>
          </div>
        )}
      </header>

      {err && (
        <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {err}
        </div>
      )}

      {step === 1 ? (
        <Step1
          name={name}
          language={language}
          onName={setName}
          onLanguage={setLanguage}
          category={category}
          templateType={templateType}
          types={types}
          onCategory={pickCategory}
          onType={setTemplateType}
          onContinue={() => {
            // Flows lead with a "Complete flow" button; seed one if empty.
            if (templateType === "FLOWS" && buttons.length === 0) {
              setButtons([{ id: nextBtnId.current++, type: "FLOW", text: "View flow" }]);
            }
            if (templateType !== "CUSTOM" && (headerType === "LOCATION" || headerType === "GIF")) setHeaderType("NONE");
            // Offers: a coupon button, then one website button.
            if (templateType === "LIMITED_TIME_OFFER") {
              if (buttons.length === 0) {
                setButtons([
                  { id: nextBtnId.current++, type: "COPY_CODE", text: "Copy code", offerCode: "SAVE10" },
                  { id: nextBtnId.current++, type: "URL", text: "Shop now", url: "https://" },
                ]);
              }
              if (headerType === "TEXT" || headerType === "DOCUMENT") setHeaderType("NONE");
              setFooterText("");
            }
            setStep(2);
          }}
        />
      ) : (
        <div className="grid items-start gap-5 motion-safe:animate-fade-in lg:grid-cols-[minmax(0,1fr)_minmax(270px,0.6fr)]">
          <section aria-label="Message editor" className="min-w-0 space-y-4">
            <h2 className="sr-only">Message details · {LANGUAGES.find((item) => item.code === language)?.label ?? language} · {CATEGORIES[category].label} · {FORMATS[templateType].label}</h2>
            {reviewIssues.length > 0 && (
              <section aria-labelledby="template-readiness" role={saveAttempted ? "alert" : undefined}
                className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                <h3 id="template-readiness" className="font-semibold">Before saving this draft</h3>
                <ul className="mt-1.5 list-disc space-y-1 ps-5 text-xs leading-5">
                  {reviewIssues.map((issue) => <li key={issue}>{issue}</li>)}
                </ul>
              </section>
            )}

            {/* Catalog format (Catalogue templates only) */}
            {isCatalogue && (
              <div className={COMPONENT_CARD}>
                <span className={FIELD_LABEL}>Catalog format</span>
                <p className="text-[10px] text-slate-400">Choose the message format that best fits your needs.</p>
                <div className="mt-2 space-y-2">
                  {[
                    { id: "CATALOG_MESSAGE" as const, label: "Catalog Message", desc: "Include the entire catalog to give your users a comprehensive view of all your products." },
                    { id: "MPM" as const, label: "Multi-Product Message", desc: "Include up to 30 products from the catalog. You specify which products via the API." },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setCatalogFormat(f.id)}
                      className={`flex w-full items-start gap-2 rounded-lg border p-2.5 text-left transition ${
                        catalogFormat === f.id
                          ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] ring-1 ring-[var(--nx-control-selected-border)]"
                          : "border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      <span className={`mt-0.5 grid h-4 w-4 place-items-center rounded-full border ${catalogFormat === f.id ? "border-emerald-600" : "border-slate-300"}`}>
                        {catalogFormat === f.id && <span className="h-2 w-2 rounded-full bg-emerald-600" />}
                      </span>
                      <span className="flex-1">
                        <span className="block text-sm font-medium text-slate-800">{f.label}</span>
                        <span className="mt-0.5 block text-[11px] text-slate-500">{f.desc}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Header (standard templates only) */}
            {isStandard && (
            <div className={COMPONENT_CARD}>
              <div className="flex items-center justify-between">
                <span className={FIELD_LABEL}>Header</span>
                <span className="text-[10px] text-slate-400">Optional</span>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(140px,0.35fr)_minmax(0,1fr)]">
                <select
                  aria-label="Header type"
                  value={headerType}
                  disabled={mediaUploading || busy}
                  onChange={(e) => {
                    setHeaderType(e.target.value as HeaderType);
                    setHeaderMediaUrl("");
                  }}
                  className="nx-workspace-field nx-workspace-select min-h-10 w-full"
                >
                  {HEADER_OPTIONS.filter(({ value }) => {
                    if (isOffer) return value === "NONE" || value === "IMAGE" || value === "VIDEO";
                    if (value === "GIF") return templateType === "CUSTOM" && category === "MARKETING";
                    return value !== "LOCATION" || templateType === "CUSTOM";
                  }).map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                {headerType === "TEXT" && (
                  <div className="flex min-w-0 flex-wrap gap-2">
                    <input
                      ref={headerRef}
                      aria-label="Header text"
                      maxLength={60}
                      value={headerText}
                      onChange={(e) => setHeaderText(e.target.value)}
                      placeholder="Big news from {{1}}"
                      className="nx-workspace-field min-h-10 min-w-0 flex-1 basis-40"
                    />
                    <VariableMenu label="Add header variable" onAdd={addHeaderVariable} disabled={Boolean(headerVariable) || headerText.length > 55} includeCustom />
                  </div>
                )}
                {isMediaHeader(headerType) && (
                  <HeaderMediaInput key={headerType} type={headerType} label="Header sample media URL" value={headerMediaUrl}
                    onChange={setHeaderMediaUrl} busy={busy} uploading={mediaUploading}
                    uploadPendingRef={mediaUploadPending} onUploading={setMediaUploading} />
                )}
                {headerType === "LOCATION" && (
                  <div className="flex items-center gap-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-3 py-2.5 text-xs text-[var(--nx-muted)]">
                    <MapPin size={16} aria-hidden="true" className="shrink-0 text-[var(--ag-green-strong)]" />
                    Enter the location coordinates when creating a campaign.
                  </div>
                )}
              </div>
            </div>
            )}

            {/* Body (hidden for authentication — body is the fixed OTP format) */}
            {!isAuth && (
            <div className={COMPONENT_CARD}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={FIELD_LABEL}>Body</span>
                <div className="flex flex-wrap items-center gap-1">
                  <FmtBtn label="B" title="Bold" onClick={() => wrapSelection("*")} bold />
                  <FmtBtn label="I" title="Italic" onClick={() => wrapSelection("_")} italic />
                  <FmtBtn label="S" title="Strikethrough" onClick={() => wrapSelection("~")} strike />
                  <FmtBtn label="</>" title="Monospace" onClick={() => wrapSelection("```")} mono />
                  <button
                    type="button"
                    onClick={() => addVariable()}
                    className="nx-workspace-button min-h-8 text-xs"
                  >
                    + Add Variable
                  </button>
                  <VariableMenu label="Body variable suggestions" onAdd={addVariable} disabled={bodyText.length > 1018} iconOnly />
                </div>
              </div>
              <textarea
                aria-label="Template body"
                ref={bodyRef}
                rows={6}
                maxLength={1024}
                placeholder="Write your message…"
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                className="nx-workspace-field mt-1.5 w-full py-2.5"
              />
              <span className="mt-0.5 block text-right text-[10px] text-slate-400">
                {bodyText.length} / 1024
              </span>
            </div>
            )}

            {/* Authentication (OTP) composer — mirrors Meta's auth template flow */}
            {isAuth && (
              <div className={`${COMPONENT_CARD} space-y-5`}>
                {/* Code delivery setup */}
                <div>
                  <span className="text-sm font-semibold text-slate-800">Code delivery setup</span>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Choose how customers send the code from WhatsApp to your app. Edits to this section won&apos;t
                    require review or count towards edit limits.
                  </p>
                  <div className="mt-2 space-y-2">
                    {[
                      { id: "COPY_CODE" as OtpType, label: "Copy Code", desc: "Basic authentication with quick setup. Your customers copy and paste the code into your app." },
                      { id: "ONE_TAP" as OtpType, label: "One-tap autofill", desc: "Customer taps once to autofill the code (requires your app signature)." },
                      { id: "ZERO_TAP" as OtpType, label: "Zero-tap", desc: "Code is filled automatically; a button is kept as a backup (requires your app signature)." },
                    ].map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => {
                          setOtpDelivery(o.id);
                          setOtpButtonText(o.id === "ONE_TAP" ? "Autofill" : "Copy code");
                        }}
                        className={`flex w-full items-start gap-2 rounded-lg border p-2.5 text-left transition ${
                          otpDelivery === o.id ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] ring-1 ring-[var(--nx-control-selected-border)]" : "border-slate-200 hover:border-slate-300"
                        }`}
                      >
                        <span className={`mt-0.5 grid h-4 w-4 place-items-center rounded-full border ${otpDelivery === o.id ? "border-emerald-600" : "border-slate-300"}`}>
                          {otpDelivery === o.id && <span className="h-2 w-2 rounded-full bg-emerald-600" />}
                        </span>
                        <span className="flex-1">
                          <span className="block text-sm font-medium text-slate-800">{o.label}</span>
                          <span className="mt-0.5 block text-[11px] text-slate-500">{o.desc}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Content */}
                <div>
                  <span className="text-sm font-semibold text-slate-800">Content</span>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Content for authentication message templates can&apos;t be edited. You can add additional
                    content from the options below.
                  </p>
                  <div className="mt-2 space-y-2">
                    <label className="flex items-center gap-2 text-xs text-slate-700">
                      <input type="checkbox" checked={addSecurity} onChange={(e) => setAddSecurity(e.target.checked)} className="size-5 shrink-0 accent-emerald-700" />
                      Add security recommendation
                    </label>
                    <label className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
                      <input type="checkbox" checked={addExpiry} onChange={(e) => setAddExpiry(e.target.checked)} className="size-5 shrink-0 accent-emerald-700" />
                      Add expiry time for the code
                      {addExpiry && (
                        <span className="flex items-center gap-1">
                          <input
                            type="number"
                            min={1}
                            max={90}
                            value={expiryMinutes}
                            onChange={(e) => setExpiryMinutes(Math.max(1, Math.min(90, Number(e.target.value) || 1)))}
                            className="nx-workspace-field w-20"
                          />
                          <span className="text-[10px] text-slate-400">minutes</span>
                        </span>
                      )}
                    </label>
                  </div>
                </div>

                {/* Buttons */}
                <div>
                  <span className="text-sm font-semibold text-slate-800">Buttons</span>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    You can customise the button text for both auto-fill and copy code. Even when zero-tap is
                    turned on, buttons are still needed for the backup code delivery method.
                  </p>
                  <label className="mt-2 block text-[11px] font-medium text-slate-600">
                    {otpDelivery === "ONE_TAP" ? "Auto-fill" : "Copy code"}
                    <input
                      maxLength={25}
                      value={otpButtonText}
                      onChange={(e) => setOtpButtonText(e.target.value)}
                      className="nx-workspace-field mt-1.5 min-h-10 w-full"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* Carousel cards */}
            {isCarousel && card && (
              <div className={COMPONENT_CARD}>
                <div className="flex items-center justify-between">
                  <span className={FIELD_LABEL}>Carousel</span>
                  <span className="text-[10px] text-slate-400">{cards.length}/10 cards</span>
                </div>

                {/* Card tabs */}
                <div role="group" aria-label="Carousel cards" className="mt-2 flex flex-wrap items-center gap-2">
                  {cards.map((c, i) => (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={i === activeIdx}
                      disabled={mediaUploading}
                      onClick={() => setActiveCard(i)}
                      className="nx-workspace-button min-h-9 px-3 aria-pressed:!border-[var(--nx-control-selected-border)] aria-pressed:!bg-[var(--nx-control-selected)]"
                    >
                      Card {i + 1}
                    </button>
                  ))}
                  {cards.length < 10 && (
                    <button
                      type="button"
                      onClick={addCard}
                      disabled={mediaUploading}
                      className="nx-workspace-button min-h-9 border-dashed px-3"
                    >
                      + Add Card
                    </button>
                  )}
                  {cards.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeCard(activeIdx)}
                      disabled={mediaUploading}
                      className="nx-workspace-button min-h-9 px-3"
                      title="Remove this card"
                    >
                      ✕ Remove card
                    </button>
                  )}
                </div>

                {/* Active card editor */}
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <span className="text-[11px] font-semibold text-slate-600">Card header</span>
                    <select
                      aria-label="Card header"
                      value={card.headerType}
                      disabled={mediaUploading || busy}
                      onChange={(e) => updateCard(activeIdx, { headerType: e.target.value as HeaderType, headerMediaUrl: "" })}
                      className="nx-workspace-field nx-workspace-select mt-1.5 min-h-10 w-full"
                    >
                      {(["NONE", "IMAGE", "VIDEO"] as HeaderType[]).map((h) => (
                        <option key={h} value={h}>
                          {h === "NONE" ? "None" : h.charAt(0) + h.slice(1).toLowerCase()}
                        </option>
                      ))}
                    </select>
                    {isMediaHeader(card.headerType) && (
                      <div className="mt-2">
                        <HeaderMediaInput key={`${card.id}-${card.headerType}`} type={card.headerType} label="Card media URL" value={card.headerMediaUrl}
                          onChange={(headerMediaUrl) => setCards((current) => current.map((entry) => entry.id === card.id ? { ...entry, headerMediaUrl } : entry))}
                          busy={busy} uploading={mediaUploading} uploadPendingRef={mediaUploadPending} onUploading={setMediaUploading} />
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-slate-600">Card body</span>
                      <div className="flex items-center gap-1">
                        <FmtBtn label="B" title="Bold" onClick={() => wrapCardSelection("*")} bold />
                        <FmtBtn label="I" title="Italic" onClick={() => wrapCardSelection("_")} italic />
                        <FmtBtn label="S" title="Strikethrough" onClick={() => wrapCardSelection("~")} strike />
                        <FmtBtn label="</>" title="Monospace" onClick={() => wrapCardSelection("```")} mono />
                      </div>
                    </div>
                    <textarea
                      aria-label="Carousel card body"
                      ref={cardBodyRef}
                      rows={3}
                      maxLength={160}
                      value={card.bodyText}
                      onChange={(e) => updateCard(activeIdx, { bodyText: e.target.value })}
                      placeholder="Enter the text for this card"
                      className="nx-workspace-field mt-1.5 w-full py-2"
                    />
                    <span className="block text-right text-[10px] text-slate-400">{card.bodyText.length} / 160</span>
                  </div>
                </div>

                {/* Card sample values (for this card's body variables) */}
                {placeholders(card.bodyText).length > 0 && (
                  <div className="mt-2 rounded border border-[var(--nx-border)] bg-[var(--nx-surface)] p-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Card sample values
                    </span>
                    <div className="mt-1 grid gap-1.5 sm:grid-cols-2">
                      {placeholders(card.bodyText).map((n) => (
                        <label key={n} className="flex items-center gap-1.5 text-[11px] text-slate-600">
                          <span className="font-mono">{`Card {{${n}}}`}</span>
                          <input
                            value={card.samples[n] ?? ""}
                            onChange={(e) =>
                              updateCard(activeIdx, { samples: { ...card.samples, [n]: e.target.value } })
                            }
                            placeholder="sample"
                            className="nx-workspace-field flex-1"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {/* Card buttons (≤2) */}
                <div className="mt-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-600">Card buttons</span>
                    <AddButtonMenu
                      options={BUTTON_MENU.filter((item) => ["QUICK_REPLY", "URL", "PHONE_NUMBER"].includes(item.type))}
                      buttons={card.buttons} max={WA_TEMPLATE_BUTTON_LIMITS.carouselCard}
                      onAdd={(type) => addCardButton(activeIdx, type)}
                    />
                  </div>
                  {card.buttons.length > 0 && (
                    <ol aria-label="Carousel card button order" className="mt-1.5 space-y-1.5">
                      {card.buttons.map((b, index) => (
                        <ButtonOrderRow key={b.id} listId={`carousel-${card.id}`} buttonId={b.id} className="p-2.5"
                          onDropButton={(sourceId) => setCards((current) => current.map((entry) =>
                            entry.id === card.id ? { ...entry, buttons: reorderButtons(entry.buttons, sourceId, b.id) } : entry,
                          ))}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                              {BUTTON_MENU.find((m) => m.type === b.type)?.label ?? b.type.replaceAll("_", " ")}
                            </span>
                            <ButtonOrderActions listId={`carousel-${card.id}`} button={b} index={index} count={card.buttons.length}
                              onMove={(offset) => setCards((current) => current.map((entry) =>
                                entry.id === card.id ? { ...entry, buttons: moveButton(entry.buttons, b.id, offset) } : entry,
                              ))}
                              onRemove={() => removeCardButton(activeIdx, b.id)} />
                          </div>
                          <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
                            <input
                              aria-label="Card button label"
                              maxLength={25}
                              value={b.text}
                              onChange={(e) => updateCardButton(activeIdx, b.id, { text: e.target.value })}
                              placeholder="Button label"
                              className="nx-workspace-field w-full"
                            />
                            {b.type === "URL" && (
                              <input
                                value={b.url ?? ""}
                                onChange={(e) => updateCardButton(activeIdx, b.id, { url: e.target.value })}
                                placeholder="https://example.com"
                                className="nx-workspace-field w-full"
                              />
                            )}
                            {b.type === "PHONE_NUMBER" && (
                              <input
                                value={b.phoneNumber ?? ""}
                                onChange={(e) => updateCardButton(activeIdx, b.id, { phoneNumber: e.target.value })}
                                placeholder="+919812345678"
                                className="nx-workspace-field w-full"
                              />
                            )}
                          </div>
                        </ButtonOrderRow>
                      ))}
                    </ol>
                  )}
                </div>
              </div>
            )}

            {isOffer && (
              <div className="space-y-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3">
                <span className="text-xs font-semibold text-slate-700">Offer</span>
                <label className="block text-xs font-medium text-slate-700">
                  Offer line shown above the countdown
                  <input maxLength={16} value={offerText} onChange={(e) => setOfferText(e.target.value)} className="nx-workspace-field mt-1.5 min-h-10 w-full" />
                  <span className="mt-0.5 block text-right text-[10px] text-slate-400">{offerText.length} / 16</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input type="checkbox" checked={offerCountdown} onChange={(e) => setOfferCountdown(e.target.checked)} className="size-5 shrink-0 accent-emerald-700" />
                  Show a countdown (you pick the end time when you send)
                </label>
                <p className="text-[11px] text-slate-500">
                  Buttons: an optional copy-code button first, then exactly one website button with a fixed link. No footer.
                  The message can be up to 600 characters.
                </p>
              </div>
            )}

            {/* Footer (hidden for carousel, authentication and offers) */}
            {!isCarousel && !isAuth && !isOffer && (
            <label className={`block ${COMPONENT_CARD} ${FIELD_LABEL}`}>
              Footer <span className="font-normal text-slate-400">(optional)</span>
              <input
                maxLength={60}
                value={footerText}
                onChange={(e) => setFooterText(e.target.value)}
                placeholder="Reply STOP to opt out"
                className="nx-workspace-field mt-1.5 min-h-10 w-full"
              />
              <span className="mt-0.5 block text-right text-[10px] text-slate-400">
                {footerText.length} / 60
              </span>
            </label>
            )}

            {/* Catalogue: fixed system button (not editable) */}
            {isCatalogue && (
              <div className={COMPONENT_CARD}>
                <span className={FIELD_LABEL}>Button</span>
                <p className="mt-1 rounded bg-[var(--nx-surface-raised)] px-2 py-1.5 text-[11px] text-[var(--nx-muted)]">
                  💡 Only one button is supported for this type of template. The button text is not editable.
                </p>
                <div className="mt-2 text-xs text-slate-600">
                  Button text:{" "}
                  <span className="font-medium text-slate-800">
                    {catalogFormat === "MPM" ? "View items" : "View catalog"}
                  </span>
                </div>
              </div>
            )}

            {/* Order Details: action + editable button text */}
            {isOrderDetails && (
              <div className={COMPONENT_CARD}>
                <span className={FIELD_LABEL}>Button</span>
                <p className="mt-1 rounded bg-[var(--nx-surface-raised)] px-2 py-1.5 text-[11px] text-[var(--nx-muted)]">
                  💡 Only one button is supported for this type of template.
                </p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <label className="block text-[11px] font-medium text-slate-600">
                    Type of action
                    <select
                      disabled
                      value="OPEN_ORDER_DETAILS"
                      className="nx-workspace-field nx-workspace-select mt-1.5 min-h-10 w-full disabled:opacity-70"
                    >
                      <option value="OPEN_ORDER_DETAILS">Open order details</option>
                    </select>
                  </label>
                  <label className="block text-[11px] font-medium text-slate-600">
                    Button text
                    <input
                      maxLength={25}
                      value={orderButtonText}
                      onChange={(e) => setOrderButtonText(e.target.value)}
                      placeholder="Review and Pay"
                      className="nx-workspace-field mt-1.5 min-h-10 w-full"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* Buttons (standard templates only) */}
            {isStandard && (
            <div className={COMPONENT_CARD}>
              <div className="flex items-center justify-between">
                <span className={FIELD_LABEL}>Buttons</span>
                <AddButtonMenu options={isOffer ? BUTTON_MENU.filter(({ type }) => type === "URL" || type === "COPY_CODE") : BUTTON_MENU}
                  buttons={buttons} max={isOffer ? 2 : WA_TEMPLATE_BUTTON_LIMITS.total} isOffer={isOffer} onAdd={addButton} showCallingAvailability={!isOffer} />
              </div>

              {buttons.length === 0 ? (
                <p className="mt-2 text-[11px] text-slate-400">
                  {isOffer ? "Add a website button for this offer." : "No buttons yet."}
                </p>
              ) : (
                <>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-[var(--nx-muted)]">{buttons.length} / {isOffer ? 2 : WA_TEMPLATE_BUTTON_LIMITS.total} buttons. {isOffer ? "Place the offer code before the website link." : "Keep quick replies together."}</p>
                    {buttons.some((button) => button.type === "QUICK_REPLY") && buttons.some((button) => button.type !== "QUICK_REPLY") && (
                      <button type="button" className="nx-workspace-button min-h-8 px-2.5 text-xs"
                        onClick={() => setButtons((current) => {
                          const replies = current.filter((button) => button.type === "QUICK_REPLY");
                          const actions = current.filter((button) => button.type !== "QUICK_REPLY");
                          return current[0]?.type === "QUICK_REPLY" ? [...actions, ...replies] : [...replies, ...actions];
                        })}>
                        {buttons[0].type === "QUICK_REPLY" ? "Move quick replies last" : "Move quick replies first"}
                      </button>
                    )}
                  </div>
                  <ol aria-label="Template button order" className="mt-2 space-y-2">
                  {buttons.map((b, index) => (
                    <ButtonOrderRow key={b.id} listId="standard" buttonId={b.id} className="p-3"
                      onDropButton={(sourceId) => setButtons((current) => reorderButtons(current, sourceId, b.id, isOffer))}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--nx-text)]">
                          {BUTTON_MENU.find((m) => m.type === b.type)?.label ?? b.type.replaceAll("_", " ")}
                        </span>
                        <ButtonOrderActions listId="standard" button={b} index={index} count={buttons.length}
                          canMoveUp={moveButton(buttons, b.id, -1, isOffer) !== buttons}
                          canMoveDown={moveButton(buttons, b.id, 1, isOffer) !== buttons}
                          onMove={(offset) => setButtons((current) => moveButton(current, b.id, offset, isOffer))}
                          onRemove={() => removeButton(b.id)} />
                      </div>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <input
                          aria-label="Button label"
                          maxLength={25}
                          value={b.text}
                          onChange={(e) => updateButton(b.id, { text: e.target.value })}
                          placeholder="Button label"
                          className="nx-workspace-field w-full"
                        />
                        {b.type === "URL" && (
                          <input
                            aria-label="Website URL"
                            value={b.url ?? ""}
                            onChange={(e) => updateButton(b.id, { url: e.target.value })}
                            placeholder="https://example.com"
                            className="nx-workspace-field w-full"
                          />
                        )}
                        {b.type === "PHONE_NUMBER" && (
                          <input
                            aria-label="Phone number"
                            value={b.phoneNumber ?? ""}
                            onChange={(e) => updateButton(b.id, { phoneNumber: e.target.value })}
                            placeholder="+919812345678"
                            className="nx-workspace-field w-full"
                          />
                        )}
                        {b.type === "COPY_CODE" && (
                          <input
                            aria-label="Offer code"
                            maxLength={15}
                            value={b.offerCode ?? ""}
                            onChange={(e) => updateButton(b.id, { offerCode: e.target.value })}
                            placeholder="SAVE20"
                            className="nx-workspace-field w-full"
                          />
                        )}
                        {b.type === "FLOW" && (
                          <input
                            aria-label="WhatsApp Flow ID"
                            value={b.flowId ?? ""}
                            onChange={(e) => updateButton(b.id, { flowId: e.target.value })}
                            placeholder="Flow ID (optional)"
                            className="nx-workspace-field w-full"
                          />
                        )}
                      </div>
                    </ButtonOrderRow>
                  ))}
                </ol>
                </>
              )}
            </div>
            )}

            {/* Sample values for placeholders → drives the preview */}
            {!isAuth && (headerVariable || bodyVariables.length > 0) && (
              <div className={COMPONENT_CARD}>
                <span className={FIELD_LABEL}>Sample values</span>
                <p className="text-[10px] text-slate-400">
                  Saved as review examples. Enter the actual message values when creating a broadcast.
                </p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {headerVariable && (
                    <label className="grid min-w-0 gap-1.5 text-xs text-[var(--nx-muted)]">
                      <span>{headerSampleLabel && `${headerSampleLabel} · `}<span className="font-mono">{`Header {{${headerVariable}}}`}</span></span>
                      <input
                        aria-label={`Header {{${headerVariable}}}`}
                        value={headerSample}
                        onChange={(e) => setHeaderSample(e.target.value)}
                        maxLength={200}
                        placeholder="sample"
                        className="nx-workspace-field min-h-10 w-full"
                      />
                    </label>
                  )}
                  {bodyVariables.map((n) => (
                    <label key={n} className="grid min-w-0 gap-1.5 text-xs text-[var(--nx-muted)]">
                      <span>{sampleLabels[n] && `${sampleLabels[n]} · `}<span className="font-mono">{`Body {{${n}}}`}</span></span>
                      <input
                        aria-label={`Body {{${n}}}`}
                        value={samples[n] ?? ""}
                        onChange={(e) => setSamples((s) => ({ ...s, [n]: e.target.value }))}
                        placeholder="sample"
                        className="nx-workspace-field min-h-10 w-full"
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}

          </section>

          {/* Live phone preview */}
          <aside className="min-w-0 lg:sticky lg:top-20">
            <PhonePreview
              headerType={isStandard ? headerType : "NONE"}
              headerMediaUrl={headerMediaUrl}
              headerText={headerVariable && headerSample.trim()
                ? headerText.replace(/\{\{\s*\d+\s*\}\}/g, () => headerSample.trim())
                : headerText}
              bodyHtml={isAuth ? renderWhatsApp(authBody, { "1": samples["1"] ?? "482716" }) : renderWhatsApp(bodyText, samples)}
              footerText={isAuth ? authFooter : isCarousel || isOffer ? "" : footerText}
              buttons={isCarousel ? [] : previewButtons}
              cards={isCarousel ? cards : undefined}
            />
          </aside>
        </div>
      )}
      </div>
    </DashboardShell>
  );
}

const SETUP_PREVIEWS: Partial<Record<TemplateType, DraftButton[]>> = {
  CATALOGUE: [{ id: 1, type: "CATALOG", text: "View catalog" }],
  FLOWS: [{ id: 1, type: "FLOW", text: "View flow" }],
  ORDER_DETAILS: [{ id: 1, type: "ORDER_DETAILS", text: "Review and Pay" }],
  LIMITED_TIME_OFFER: [{ id: 1, type: "COPY_CODE", text: "Copy code" }, { id: 2, type: "URL", text: "Shop now" }],
  OTP: [{ id: 1, type: "OTP", text: "Copy code" }],
};
const SETUP_CAROUSEL: CarouselCardDraft[] = [
  { id: 1, headerType: "IMAGE", headerMediaUrl: "", bodyText: "Featured collection", buttons: [], samples: {} },
  { id: 2, headerType: "IMAGE", headerMediaUrl: "", bodyText: "New arrivals", buttons: [], samples: {} },
];

function Step1({
  name,
  language,
  onName,
  onLanguage,
  category,
  templateType,
  types,
  onCategory,
  onType,
  onContinue,
}: {
  name: string;
  language: string;
  onName: (name: string) => void;
  onLanguage: (language: string) => void;
  category: Category;
  templateType: TemplateType;
  types: readonly TemplateType[];
  onCategory: (category: Category) => void;
  onType: (type: TemplateType) => void;
  onContinue: () => void;
}) {
  const format = FORMATS[templateType];
  const samples: Record<string, string> = templateType === "OTP" ? { "1": "528416" } : {
    "1": "Asha", "2": category === "UTILITY" || templateType === "ORDER_DETAILS" ? "1048" : "SAVE20", "3": "Friday",
  };

  return (
    <div className="grid max-w-6xl items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(260px,0.72fr)] lg:gap-5">
      <section aria-label="Template basics" className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="sr-only">Basics</h2>
          <Link href="/templates?view=library" className="nx-workspace-button min-h-9">
            <LayoutTemplate size={15} aria-hidden="true" /> Browse ready templates
          </Link>
        </div>
        <div className={COMPONENT_CARD}>
          <label className={`grid gap-1.5 ${FIELD_LABEL}`}>
            Template name
            <input required value={name} maxLength={512} aria-describedby="template-name-help"
              onChange={(event) => onName(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_"))}
              placeholder="order_shipped" className="nx-workspace-field min-h-10 w-full font-mono" />
          </label>
          <p id="template-name-help" className="mt-2 text-xs text-[var(--nx-muted)]">Use lowercase letters, numbers and underscores.</p>
        </div>
        <div className={COMPONENT_CARD}>
          <label className={`grid gap-1.5 ${FIELD_LABEL}`}>
            Language
            <select value={language} onChange={(event) => onLanguage(event.target.value)} className="nx-workspace-field nx-workspace-select min-h-10 w-full">
              {LANGUAGES.map(({ code, label }) => <option key={code} value={code}>{label}</option>)}
            </select>
          </label>
        </div>
        <div className={COMPONENT_CARD}>
          <h3 id="template-category" className={FIELD_LABEL}>Category</h3>
          <div role="group" aria-labelledby="template-category" className="mt-3 grid gap-2 sm:grid-cols-3">
            {(Object.keys(CATEGORIES) as Category[]).map((id) => {
              const { label, description, icon: Icon, tone } = CATEGORIES[id];
              return <button
                key={id}
                type="button"
                aria-label={label}
                aria-describedby={`template-category-${id}`}
                aria-pressed={category === id}
                onClick={() => onCategory(id)}
                className="flex min-w-0 gap-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3 text-start transition-colors hover:bg-[var(--nx-surface-raised)] aria-pressed:border-[var(--nx-control-selected-border)] aria-pressed:bg-[var(--nx-control-selected)] sm:flex-col"
              >
                <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${tone}`}><Icon size={16} aria-hidden="true" /></span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-[var(--nx-text)]">{label}</span>
                  <span id={`template-category-${id}`} className="mt-1 block text-xs leading-4 text-[var(--nx-muted)]">{description}</span>
                </span>
              </button>;
            })}
          </div>
        </div>

        <div className={COMPONENT_CARD}>
        <h3 id="template-format" className={FIELD_LABEL}>Template type</h3>
        <div role="group" aria-labelledby="template-format" className="mt-3 grid gap-2">
          {types.map((id) => {
            const { label, description, icon: Icon } = FORMATS[id];
            const selected = id === templateType;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={selected}
                aria-label={label}
                aria-describedby={`template-format-${id}`}
                onClick={() => onType(id)}
                className="flex w-full items-center gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3 text-start transition-colors hover:border-[var(--nx-border-strong)] hover:bg-[var(--nx-surface-raised)] aria-pressed:border-[var(--nx-control-selected-border)] aria-pressed:bg-[var(--nx-control-selected)]"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--nx-surface-raised)] text-[var(--ag-green-strong)]">
                  <Icon size={17} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-[var(--nx-text)]">{label}</span>
                  <span id={`template-format-${id}`} className="mt-0.5 block text-xs leading-5 text-[var(--nx-muted)]">{description}</span>
                </span>
                <span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center rounded-full border ${selected ? "border-[var(--ag-green-strong)] text-[var(--ag-green-strong)]" : "border-[var(--nx-border-strong)]"}`}>
                  {selected && <Check size={13} />}
                </span>
              </button>
            );
          })}
        </div>
        </div>
      </section>

      <aside aria-label="Selected format preview" className="min-w-0 lg:sticky lg:top-20">
        <div key={templateType} className="motion-safe:animate-fade-in">
        <PhonePreview
          headerType="NONE"
          headerText=""
          bodyHtml={renderWhatsApp(presetBody(category, templateType), samples)}
          footerText=""
          buttons={SETUP_PREVIEWS[templateType] ?? []}
          cards={templateType === "CAROUSEL" ? SETUP_CAROUSEL : undefined}
          previewTitle={`${format.label} preview`}
          format={format}
        />
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <Link href="/templates" className="nx-workspace-button min-h-10 px-4">
            <ArrowLeft size={15} aria-hidden="true" /> Back
          </Link>
          <button type="button" onClick={onContinue} disabled={!/^[a-z0-9_]+$/.test(name)} className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4">
            Continue <ArrowRight size={15} aria-hidden="true" />
          </button>
        </div>
      </aside>
    </div>
  );
}

// ===========================================================================
// Shared pieces
// ===========================================================================
function VariableMenu({ label, onAdd, disabled, includeCustom, iconOnly }: {
  label: string;
  onAdd: (suggestion?: VariableSuggestion) => void;
  disabled: boolean;
  includeCustom?: boolean;
  iconOnly?: boolean;
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger aria-label={label} title={iconOnly ? label : undefined} disabled={disabled} className="nx-workspace-button nx-workspace-select min-h-9 text-xs">
        {!iconOnly && label} <ChevronDown size={14} aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content data-portal-appearance-overlay align="end" sideOffset={5} className="z-50 min-w-40 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-1.5 shadow-lg">
          {VARIABLE_SUGGESTIONS.map((suggestion) => (
            <DropdownMenu.Item key={suggestion.label} onSelect={() => onAdd(suggestion)} className="nx-popover-item flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm text-[var(--nx-text)] outline-none data-[highlighted]:bg-[var(--nx-control-selected)]">
              {suggestion.label}<span className="text-xs text-[var(--nx-muted)]">{suggestion.sample}</span>
            </DropdownMenu.Item>
          ))}
          {includeCustom && <DropdownMenu.Item onSelect={() => onAdd()} className="nx-popover-item cursor-pointer rounded-lg px-3 py-2 text-sm text-[var(--nx-text)] outline-none data-[highlighted]:bg-[var(--nx-control-selected)]">Custom variable</DropdownMenu.Item>}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function StepBadge({ step }: { step: 1 | 2 }) {
  return (
    <ol aria-label="Template creation steps" className="flex items-center gap-1 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-1 text-xs">
      {([1, 2] as const).map((s) => (
        <li key={s} aria-current={step === s ? "step" : undefined} className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 ${step === s ? "bg-[var(--nx-control-selected)] font-semibold text-[var(--nx-text)]" : "text-[var(--nx-muted)]"}`}>
          <span
            className={`grid size-5 place-items-center rounded-full text-[11px] font-semibold ${
              step >= s ? "bg-[#087456] text-white" : "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]"
            }`}
          >
            {step > s ? <Check size={12} aria-hidden="true" /> : s}
          </span>
          {s === 1 ? "Basics" : "Compose"}
        </li>
      ))}
    </ol>
  );
}

function TemplateButtonIcon({ type }: { type: ButtonType }) {
  const Icon = BUTTON_ICONS[type];
  return <Icon size={14} aria-hidden="true" className="shrink-0" />;
}

function ButtonOrderRow({ listId, buttonId, onDropButton, className, children }: {
  listId: string;
  buttonId: number;
  onDropButton: (sourceId: number) => void;
  className: string;
  children: ReactNode;
}) {
  const [over, setOver] = useState(false);
  const dragType = buttonDragType(listId);

  function accept(event: DragEvent<HTMLLIElement>) {
    if (!event.dataTransfer.types.includes(dragType)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setOver(true);
  }

  return (
    <li data-button-order-row={buttonId}
      className={`rounded-xl border bg-[var(--nx-surface)] ${over ? "border-[var(--nx-control-selected-border)] ring-1 ring-[var(--nx-control-selected-border)]" : "border-[var(--nx-border)]"} ${className}`}
      onDragOver={accept}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setOver(false);
      }}
      onDragEnd={() => setOver(false)}
      onDrop={(event) => {
        setOver(false);
        if (!event.dataTransfer.types.includes(dragType)) return;
        event.preventDefault();
        const value = event.dataTransfer.getData(dragType);
        const sourceId = Number(value);
        if (value && Number.isSafeInteger(sourceId) && sourceId !== buttonId) onDropButton(sourceId);
      }}>
      {children}
    </li>
  );
}

function ButtonOrderActions({ listId, button, index, count, canMoveUp = index > 0, canMoveDown = index < count - 1, onMove, onRemove }: {
  listId: string;
  button: DraftButton;
  index: number;
  count: number;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onMove: (offset: -1 | 1) => void;
  onRemove: () => void;
}) {
  const label = button.text.trim() || `button ${index + 1}`;
  const iconButton = "grid size-9 shrink-0 place-items-center rounded-lg border border-[var(--nx-border)] text-[var(--nx-muted)] transition-colors hover:bg-[var(--nx-surface-raised)] hover:text-[var(--nx-text)] disabled:opacity-40 disabled:hover:bg-transparent";
  return (
    <div className="flex items-center gap-1">
      {count > 1 && <>
        <span draggable aria-hidden="true" title={`Drag to reorder ${label}`}
          className={`${iconButton} cursor-grab active:cursor-grabbing`}
          onDragStart={(event) => {
            event.dataTransfer.setData(buttonDragType(listId), String(button.id));
            event.dataTransfer.effectAllowed = "move";
            const row = event.currentTarget.closest("li");
            if (row) event.dataTransfer.setDragImage(row, 18, 18);
          }}>
          <GripVertical size={16} aria-hidden="true" />
        </span>
        <button type="button" className={iconButton} aria-label={`Move ${label} up`} title="Move up"
          disabled={!canMoveUp} onClick={() => onMove(-1)}>
          <ArrowUp size={16} aria-hidden="true" />
        </button>
        <button type="button" className={iconButton} aria-label={`Move ${label} down`} title="Move down"
          disabled={!canMoveDown} onClick={() => onMove(1)}>
          <ArrowDown size={16} aria-hidden="true" />
        </button>
      </>}
      <button type="button" className="grid size-9 shrink-0 place-items-center rounded-lg text-[var(--nx-muted)] hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950 dark:hover:text-red-300"
        aria-label={`Remove ${label}`} title="Remove" onClick={onRemove}>
        <Trash2 size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

function AddButtonMenu({
  options,
  buttons,
  max = WA_TEMPLATE_BUTTON_LIMITS.total,
  isOffer = false,
  onAdd,
  showCallingAvailability = false,
}: {
  options: typeof BUTTON_MENU;
  buttons: DraftButton[];
  max?: number;
  isOffer?: boolean;
  onAdd: (type: ButtonType) => void;
  showCallingAvailability?: boolean;
}) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger type="button" className="nx-workspace-button min-h-9">
        <Plus size={15} aria-hidden="true" />
        Add a button
        <ChevronDown size={13} aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end" sideOffset={6} className="z-50 w-64 max-w-[calc(100vw-1.5rem)] rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-1.5 text-[var(--nx-text)] shadow-lg">
        {options.map((option) => {
          const reason = buttonLimitReason(buttons, option.type, max, isOffer);
          return <DropdownMenu.Item
            key={option.type}
            disabled={!!reason}
            onSelect={() => onAdd(option.type)}
            className="nx-popover-item flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-[var(--nx-control-selected)] data-[disabled]:cursor-default data-[disabled]:opacity-65"
          >
            <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]"><TemplateButtonIcon type={option.type} /></span>
            <span className="grid gap-0.5">{option.label}{reason && <span className="text-xs text-[var(--nx-muted)]">{reason}</span>}</span>
          </DropdownMenu.Item>;
        })}
        {showCallingAvailability && <>
          <DropdownMenu.Separator className="my-1 border-t border-[var(--nx-border)]" />
          <DropdownMenu.Item disabled className="flex items-start gap-2.5 rounded-lg px-2 py-1.5 text-[var(--nx-muted)]">
            <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-[var(--nx-surface-raised)]"><Phone size={14} aria-hidden="true" /></span>
            <span className="grid gap-0.5"><span className="text-sm font-medium">Call WhatsApp number</span><span className="text-xs">Requires a number with WhatsApp Calling enabled.</span></span>
          </DropdownMenu.Item>
        </>}
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  );
}

function FmtBtn({
  label,
  title,
  onClick,
  bold,
  italic,
  strike,
  mono,
}: {
  label: string;
  title: string;
  onClick: () => void;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  mono?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      aria-label={title}
      className={`nx-workspace-button min-h-8 min-w-8 px-1.5 text-xs ${
        bold ? "font-bold" : ""
      } ${italic ? "italic" : ""} ${strike ? "line-through" : ""} ${mono ? "font-mono" : ""}`}
    >
      {label}
    </button>
  );
}

function PhonePreview({
  headerType,
  headerMediaUrl,
  headerText,
  bodyHtml,
  footerText,
  buttons,
  cards,
  previewTitle = "Live preview",
  format,
}: {
  headerType: HeaderType;
  headerMediaUrl?: string;
  headerText: string;
  bodyHtml: string;
  footerText: string;
  buttons: DraftButton[];
  cards?: CarouselCardDraft[];
  previewTitle?: string;
  format?: { goodFor: string; customize: string };
}) {
  return (
    <section aria-label="Phone preview" className="nx-surface p-4 sm:p-5">
      <div className="mb-4 flex items-center gap-3">
        <span className="grid size-9 place-items-center rounded-xl bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]">
          <MessageSquare size={17} aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-sm font-semibold text-[var(--nx-text)]">{previewTitle}</h2>
          <p className="mt-0.5 text-xs text-[var(--nx-muted)]">Sample message</p>
        </div>
      </div>
      <TemplatePhoneFrame>
        <div className="rounded-lg rounded-tl-none bg-white p-2.5 shadow-sm">
          {headerType === "TEXT" && headerText.trim() && (
            <div className="mb-1 text-sm font-semibold text-slate-900">{headerText}</div>
          )}
          {isMediaHeader(headerType) && (
            <SampleMediaPreview type={headerType} url={headerMediaUrl} />
          )}
          {headerType === "LOCATION" && (
            <div className="mb-1.5 flex items-center gap-2 rounded-md bg-[var(--nx-surface-raised)] p-3 text-sm font-medium text-[var(--nx-text)]">
              <MapPin size={17} aria-hidden="true" className="text-[var(--ag-green-strong)]" />
              Location
            </div>
          )}
          <div
            className="whitespace-pre-wrap break-words text-[13px] leading-snug text-slate-800"
            dangerouslySetInnerHTML={{ __html: bodyHtml || "<span class='text-slate-300'>Body preview…</span>" }}
          />
          {footerText.trim() && (
            <div className="mt-1 text-[11px] text-slate-400">{footerText}</div>
          )}
          <div className="mt-1 text-right text-[10px] text-slate-500">12:30 PM</div>
        </div>
        {buttons.length > 0 && (
          <ol aria-label="Preview button order" className="mt-1.5 space-y-1">
            {buttons.map((b) => (
              <li
                key={b.id}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-white py-1.5 text-center text-[12px] font-medium text-blue-700 shadow-sm"
              >
                <TemplateButtonIcon type={b.type} />
                {b.text || "Button"}
              </li>
            ))}
          </ol>
        )}
        {cards && cards.length > 0 && (
          <div className="mt-1.5 flex gap-2 overflow-x-auto pb-1">
            {cards.map((c) => (
              <div key={c.id} className="w-40 shrink-0 rounded-lg bg-white p-2 shadow-sm">
                {c.headerType !== "NONE" && (
                  <SampleMediaPreview type={c.headerType} url={c.headerMediaUrl} compact />
                )}
                <div
                  className="break-words text-[11px] leading-snug text-slate-800"
                  dangerouslySetInnerHTML={{
                    __html: renderWhatsApp(c.bodyText, c.samples) || "<span class='text-slate-300'>Card body…</span>",
                  }}
                />
                {c.buttons.length > 0 && (
                  <ol aria-label="Carousel preview button order" className="mt-1 space-y-0.5">
                    {c.buttons.map((b) => (
                      <li key={b.id} className="flex items-center justify-center gap-1 rounded bg-slate-50 py-1 text-center text-[10px] font-medium text-blue-700">
                        <TemplateButtonIcon type={b.type} />
                        {b.text || "Button"}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            ))}
          </div>
        )}
      </TemplatePhoneFrame>
      {format && (
        <dl className="mt-4 space-y-3 border-t border-[var(--nx-border)] pt-4 text-xs leading-5">
          <div><dt className="font-semibold text-[var(--nx-text)]">Good for</dt><dd className="text-[var(--nx-muted)]">{format.goodFor}</dd></div>
          <div><dt className="font-semibold text-[var(--nx-text)]">Customisable</dt><dd className="text-[var(--nx-muted)]">{format.customize}</dd></div>
        </dl>
      )}
    </section>
  );
}

function HeaderMediaInput({ type, label, value, onChange, busy, uploading, uploadPendingRef, onUploading }: {
  type: MediaHeaderType;
  label: string;
  value: string;
  onChange: (value: string) => void;
  busy: boolean;
  uploading: boolean;
  uploadPendingRef: { current: boolean };
  onUploading: (value: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const linkFieldId = useId();
  const [showLink, setShowLink] = useState(false);
  const [filename, setFilename] = useState("");
  const [error, setError] = useState("");
  const media = TEMPLATE_MEDIA[type];

  async function chooseFile(file?: File) {
    if (!file || uploadPendingRef.current || busy) return;
    uploadPendingRef.current = true;
    setError("");
    onUploading(true);
    try {
      const url = await uploadTemplateMedia(file, type);
      onChange(url);
      setFilename(file.name);
      setShowLink(false);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not upload the media sample.");
    } finally {
      uploadPendingRef.current = false;
      onUploading(false);
    }
  }

  return (
    <div className="min-w-0 space-y-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <input ref={input} type="file" aria-label={`Choose ${media.label.toLowerCase()} file`} accept={media.mime.join(",")} hidden disabled={busy || uploading}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            void chooseFile(file);
          }} />
        <button type="button" disabled={busy || uploading} onClick={() => input.current?.click()} className="nx-workspace-button min-h-10">
          <Upload size={15} aria-hidden="true" /> {uploading ? "Uploading…" : `Upload ${media.label.toLowerCase()}`}
        </button>
        <button type="button" aria-expanded={showLink} aria-controls={linkFieldId} disabled={busy || uploading}
          onClick={() => setShowLink(!showLink)} className="nx-workspace-button min-h-10">
          <Link2 size={15} aria-hidden="true" /> {value && !filename ? "Edit media link" : "Use a link"}
        </button>
      </div>
      <p className="text-xs text-[var(--nx-muted)]">{media.formats} · up to {media.maxMb} MB</p>
      {filename && <p role="status" className="break-all text-xs text-[var(--ag-green-strong)]">Uploaded {filename}</p>}
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      <div id={linkFieldId} hidden={!showLink}>
        <label className="grid gap-1 text-xs font-medium text-[var(--nx-text)]">
          Public media link
          <input type="url" aria-label={label} value={value} maxLength={2000} disabled={busy || uploading}
            onChange={(event) => {
              setFilename("");
              setError("");
              onChange(event.target.value);
            }}
            placeholder="https://…" className="nx-workspace-field min-h-10 w-full" />
        </label>
      </div>
      {type === "GIF" && <p className="text-xs text-[var(--nx-muted)]">WhatsApp displays the MP4 as a looping GIF. Publishing requires Meta Marketing Messages.</p>}
    </div>
  );
}

function SampleMediaPreview({ type, url, compact }: { type: HeaderType; url?: string; compact?: boolean }) {
  const source = sampleMediaUrl(url ?? "");
  const [failedSource, setFailedSource] = useState<string>();
  const label = isMediaHeader(type) ? TEMPLATE_MEDIA[type].label : "Media";
  const failed = source && failedSource === source;
  return (
    <div className={`mb-1.5 grid place-items-center overflow-hidden rounded-md bg-[var(--nx-surface-raised)] text-center text-xs text-[var(--nx-muted)] ${compact ? "h-20" : "h-28"}`}>
      {type === "IMAGE" && source && !failed ? (
        // The URL is supplied by the author and may belong to any media host.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={source} alt="Sample image" referrerPolicy="no-referrer" className="h-full max-h-full w-full object-cover" onError={() => setFailedSource(source)} />
      ) : type === "GIF" && source && !failed ? (
        <video aria-label="Sample GIF" controls loop muted playsInline preload="metadata" src={source} className="h-full max-h-full w-full object-contain" onError={() => setFailedSource(source)} />
      ) : type === "VIDEO" && source && !failed ? (
        <video aria-label="Sample video" controls playsInline preload="metadata" src={source} className="h-full max-h-full w-full object-contain" onError={() => setFailedSource(source)} />
      ) : type === "DOCUMENT" && source ? (
        <a href={source} target="_blank" rel="noreferrer" className="nx-workspace-button px-2">Open sample document</a>
      ) : <span>{failed ? `${label} could not be loaded` : `${label} sample`}</span>}
    </div>
  );
}
