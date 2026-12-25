import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { widgetForeground } from "./webchatWidget.service";

// =====================================================================
// Embeddable WhatsApp chat widget. The tenant configures a floating button;
// buildWidgetJs renders a self-contained <script> that injects it on any site
// and opens wa.me on click. widget.js is served publicly by id (CRUD is
// tenant-scoped). buildWaLink / buildWidgetJs are pure + unit-tested.
// =====================================================================

export interface WidgetConfig {
  id: string;
  name: string;
  phoneNumber: string;
  prefilledMessage: string | null;
  welcomeMessage: string | null;
  greetingDelay?: number;
  buttonShape?: string;
  buttonLabel: string;
  color: string;
  position: string;
  enabled: boolean;
  askConsent: boolean;
  consentText: string | null;
}

/** Added to the prefilled message when the visitor ticks the consent box. */
export const WIDGET_OPT_IN_MARKER = "#optin-web";
export const DEFAULT_CONSENT_TEXT = "Send me updates on WhatsApp";

interface WidgetRow extends WidgetConfig {
  createdAt: Date;
  updatedAt: Date;
}

export interface WidgetPublic extends WidgetConfig {
  createdAt: string;
  updatedAt: string;
}

/** Pure: keep only digits (E.164 without +) so wa.me links are well-formed. */
export function sanitizePhone(raw: string): string {
  return (raw || "").replace(/[^0-9]/g, "");
}

/** Pure: a safe CSS color (hex), else the WhatsApp green default. */
export function sanitizeColor(raw: string | null | undefined): string {
  return raw && /^#[0-9a-fA-F]{3,8}$/.test(raw) ? raw : "#25D366";
}

/** Black or white, whichever reads better on the chosen button color. */
function buttonText(color: string): string {
  return widgetForeground(color.length < 7 ? `#${[...color.slice(1, 4)].map((digit) => digit + digit).join("")}` : color);
}

/** Pure: build a wa.me click-to-chat link with an optional prefilled message. */
export function buildWaLink(phoneNumber: string, prefilled?: string | null): string {
  const phone = sanitizePhone(phoneNumber);
  const base = `https://wa.me/${phone}`;
  return prefilled ? `${base}?text=${encodeURIComponent(prefilled)}` : base;
}

/** Pure: a self-contained IIFE that injects the floating WhatsApp button. */
export function buildWidgetJs(w: WidgetConfig): string {
  const cfg = {
    href: buildWaLink(w.phoneNumber, w.prefilledMessage),
    label: w.buttonLabel || "Chat with us",
    greeting: w.welcomeMessage || "Hi! How can we help?",
    delay: w.greetingDelay ?? 0,
    circle: w.buttonShape === "circle",
    color: sanitizeColor(w.color),
    text: buttonText(sanitizeColor(w.color)),
    side: w.position === "left" ? "left" : "right",
    // Consent box: ticking it adds the opt-in marker to the message, so the
    // chat records a "website chat button" opt-in when it arrives.
    consent: w.askConsent ? (w.consentText || DEFAULT_CONSENT_TEXT) : "",
    optinHref: w.askConsent
      ? buildWaLink(w.phoneNumber, `${w.prefilledMessage ? `${w.prefilledMessage} ` : ""}${WIDGET_OPT_IN_MARKER}`)
      : "",
  };
  // Strings are embedded via JSON.stringify and applied with textContent, so
  // tenant-supplied text cannot break out of the script or inject markup.
  return `(function(){
  var c=${JSON.stringify(cfg)};
  if(document.getElementById('nx-chat-widget'))return;
  function mount(){
    var w=document.createElement('div');w.id='nx-chat-widget';
    w.style.cssText='position:fixed;bottom:20px;'+c.side+':20px;z-index:2147483000;font-family:-apple-system,Segoe UI,Roboto,sans-serif';
    var a=document.createElement('a');a.href=c.href;a.target='_blank';a.rel='noopener';
    if(c.greeting)a.title=c.greeting;
    a.style.cssText='display:flex;align-items:center;gap:8px;background:'+c.color+';color:'+c.text+';padding:12px 16px;border-radius:999px;box-shadow:0 4px 14px rgba(0,0,0,.25);text-decoration:none;font-weight:600;font-size:14px;cursor:pointer';
    a.innerHTML='<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15l-1.4 5 5.1-1.3A10 10 0 1 0 12 2zm0 18a8 8 0 0 1-4.1-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8 8 0 1 1 12 20zm4.4-6c-.2-.1-1.4-.7-1.6-.8-.2-.1-.4-.1-.6.1-.2.2-.6.8-.8 1-.1.1-.3.2-.5 0-.7-.3-1.4-.6-2-1.3-.5-.5-.8-1-.9-1.2-.1-.2 0-.4.1-.5l.4-.4.2-.3v-.4c0-.1-.6-1.4-.8-1.9-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4 0-.6.3-.2.2-.8.8-.8 2s.8 2.3.9 2.4c.1.2 1.7 2.6 4 3.5 1.6.6 2 .5 2.4.5.5 0 1.4-.6 1.6-1.1.2-.5.2-1 .1-1.1z"/></svg>';
    a.setAttribute('aria-label',c.label);
    if(c.circle){a.style.width='48px';a.style.height='48px';a.style.padding='0';a.style.justifyContent='center';}
    if(!c.circle&&c.label){var s=document.createElement('span');s.textContent=c.label;a.appendChild(s);}
    if(c.consent){
      var box=document.createElement('label');
      box.style.cssText='display:flex;align-items:center;gap:6px;margin-bottom:8px;background:#fff;color:#111;padding:6px 10px;border-radius:10px;box-shadow:0 2px 8px rgba(0,0,0,.15);font-size:12px;cursor:pointer';
      var cb=document.createElement('input');cb.type='checkbox';
      var t=document.createElement('span');t.textContent=c.consent;
      box.appendChild(cb);box.appendChild(t);w.appendChild(box);
      cb.addEventListener('change',function(){a.href=cb.checked?c.optinHref:c.href;});
    }
    if(c.delay>0){
      var greeting=document.createElement('div');
      greeting.hidden=true;
      greeting.style.cssText='max-width:260px;margin-bottom:8px;background:#fff;color:#111;padding:10px 12px;border-radius:12px;box-shadow:0 2px 8px rgba(0,0,0,.15)';
      var message=document.createElement('span');message.textContent=c.greeting;
      var close=document.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label','Close greeting');close.style.marginLeft='8px';
      close.addEventListener('click',function(){greeting.hidden=true;});
      greeting.appendChild(message);greeting.appendChild(close);w.insertBefore(greeting,w.firstChild);
      setTimeout(function(){greeting.hidden=false;},c.delay*1000);
    }
    w.appendChild(a);document.body.appendChild(w);
  }
  if(document.body)mount();else document.addEventListener('DOMContentLoaded',mount);
})();`;
}

function toPublic(row: WidgetRow): WidgetPublic {
  return {
    id: row.id,
    name: row.name,
    phoneNumber: row.phoneNumber,
    prefilledMessage: row.prefilledMessage,
    welcomeMessage: row.welcomeMessage,
    greetingDelay: row.greetingDelay ?? 0,
    buttonShape: row.buttonShape ?? "pill",
    buttonLabel: row.buttonLabel,
    color: row.color,
    position: row.position,
    enabled: row.enabled,
    askConsent: row.askConsent,
    consentText: row.consentText,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface WidgetInput {
  name: string;
  phoneNumber: string;
  prefilledMessage?: string | null;
  welcomeMessage?: string | null;
  greetingDelay?: number;
  buttonShape?: "pill" | "circle";
  buttonLabel?: string;
  color?: string;
  position?: string;
  enabled?: boolean;
  askConsent?: boolean;
  consentText?: string | null;
}

export async function listWidgets(tenantId: string): Promise<WidgetPublic[]> {
  const rows = await prisma.chatWidget.findMany({ where: { tenantId }, orderBy: { updatedAt: "desc" } });
  return rows.map(toPublic);
}

async function findScoped(tenantId: string, id: string): Promise<WidgetRow> {
  const row = await prisma.chatWidget.findFirst({ where: { id, tenantId } });
  if (!row) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Chat widget not found.");
  }
  return row;
}

export async function getWidget(tenantId: string, id: string): Promise<WidgetPublic> {
  return toPublic(await findScoped(tenantId, id));
}

/** Public lookup (no tenant scope) for serving widget.js; null if missing/disabled. */
export async function getPublicWidget(id: string): Promise<WidgetConfig | null> {
  const row = await prisma.chatWidget.findFirst({ where: { id, enabled: true } });
  return row ? toPublic(row) : null;
}

export async function createWidget(tenantId: string, input: WidgetInput): Promise<WidgetPublic> {
  const row = await prisma.chatWidget.create({
    data: {
      tenantId,
      name: input.name.trim(),
      phoneNumber: sanitizePhone(input.phoneNumber),
      prefilledMessage: input.prefilledMessage?.trim() || null,
      welcomeMessage: input.welcomeMessage?.trim() || null,
      greetingDelay: input.greetingDelay ?? 0,
      buttonShape: input.buttonShape ?? "pill",
      buttonLabel: input.buttonLabel?.trim() || "Chat with us",
      color: sanitizeColor(input.color),
      position: input.position === "left" ? "left" : "right",
      enabled: input.enabled ?? true,
      askConsent: input.askConsent ?? false,
      consentText: input.consentText?.trim() || null,
    },
  });
  return toPublic(row);
}

export async function updateWidget(
  tenantId: string,
  id: string,
  input: Partial<WidgetInput>,
): Promise<WidgetPublic> {
  await findScoped(tenantId, id);
  const data: Record<string, unknown> = {};
  if (input.name !== undefined) data.name = input.name.trim();
  if (input.phoneNumber !== undefined) data.phoneNumber = sanitizePhone(input.phoneNumber);
  if (input.prefilledMessage !== undefined) data.prefilledMessage = input.prefilledMessage?.trim() || null;
  if (input.welcomeMessage !== undefined) data.welcomeMessage = input.welcomeMessage?.trim() || null;
  if (input.greetingDelay !== undefined) data.greetingDelay = input.greetingDelay;
  if (input.buttonShape !== undefined) data.buttonShape = input.buttonShape;
  if (input.buttonLabel !== undefined) data.buttonLabel = input.buttonLabel?.trim() || "Chat with us";
  if (input.color !== undefined) data.color = sanitizeColor(input.color);
  if (input.position !== undefined) data.position = input.position === "left" ? "left" : "right";
  if (input.enabled !== undefined) data.enabled = input.enabled;
  if (input.askConsent !== undefined) data.askConsent = input.askConsent;
  if (input.consentText !== undefined) data.consentText = input.consentText?.trim() || null;
  const row = await prisma.chatWidget.update({ where: { id }, data });
  return toPublic(row);
}

export async function deleteWidget(tenantId: string, id: string): Promise<void> {
  await findScoped(tenantId, id);
  await prisma.chatWidget.delete({ where: { id } });
}
