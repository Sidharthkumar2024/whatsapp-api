import {
  Bot,
  Check,
  Inbox,
  Megaphone,
  MessageCircle,
  ShieldCheck,
} from "lucide-react";
import { PRODUCT_NAME } from "../../lib/brand";

const conversations = [
  { name: "Priya", message: "Need a hair spa slot tomorrow.", color: "bg-violet-100 text-violet-800" },
  { name: "Arjun", message: "Can you share bridal package pricing?", color: "bg-sky-100 text-sky-800" },
  { name: "Meera", message: "I want to reschedule my appointment.", color: "bg-amber-100 text-amber-800" },
];

const flowNodes = [
  { label: "Keyword", icon: Inbox, color: "text-cyan-600" },
  { label: "AI Agent", icon: Bot, color: "text-violet-600" },
  { label: "Template", icon: Megaphone, color: "text-emerald-600" },
  { label: "Compliance", icon: ShieldCheck, color: "text-amber-600" },
];

export function HeroProductMockup() {
  const activeConversation = conversations[0];

  return (
    <figure className="min-w-0 overflow-hidden rounded-[1.5rem] border border-[#dce6d5] bg-white shadow-[0_24px_68px_rgba(46,77,42,.14)]">
      <figcaption className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-[#e8e8ee] px-4 py-3.5 sm:px-5">
        <span className="flex items-center gap-2 text-sm font-bold text-[#232330]">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#eaf3e0] text-[#34571b]">
            <Inbox aria-hidden="true" className="h-4 w-4" />
          </span>
          {PRODUCT_NAME} Team Inbox
        </span>
        <span className="text-xs font-medium text-[#63636f]">Example workspace</span>
      </figcaption>

      <div className="grid min-h-[19rem] sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <div className="hidden border-e border-[#ececf3] bg-[#fbfbfe] p-3 sm:block">
          <p className="px-2 pb-2 text-xs font-semibold text-[#626274]">Conversations</p>
          <ul className="space-y-1">
            {conversations.map((conversation) => (
              <li key={conversation.name} className={`flex gap-2.5 rounded-xl px-2 py-3 ${conversation === activeConversation ? "bg-[#eaf3e0]" : ""}`}>
                <span aria-hidden="true" className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold ${conversation.color}`}>
                  {conversation.name[0]}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#232330]">{conversation.name}</p>
                  <p className="truncate text-xs leading-5 text-[#565663]">{conversation.message}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex min-w-0 flex-col bg-[#f6faf8]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e1ebe6] bg-white px-4 py-3">
            <div>
              <p className="text-sm font-bold text-[#232330]">{activeConversation.name}</p>
              <p className="mt-0.5 flex items-center gap-1 text-xs text-[#565663]">
                <MessageCircle aria-hidden="true" className="h-3 w-3 text-emerald-700" /> WhatsApp
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#eaf3e0] px-2.5 py-1 text-xs font-semibold text-[#34571b]">
              <Check aria-hidden="true" className="h-3 w-3" /> Assigned to Asha
            </span>
          </div>
          <div className="flex flex-1 flex-col justify-center gap-4 px-4 py-6 text-sm leading-6">
            <p className="max-w-[88%] self-start rounded-2xl rounded-ss-sm border border-[#e1ebe6] bg-white px-3 py-2 text-[#232330]">
              {activeConversation.message}
            </p>
            <p className="max-w-[88%] self-end rounded-2xl rounded-ee-sm bg-[#dff3e9] px-3 py-2 text-[#164435]">
              We have 11:30 AM and 4:00 PM available. Which time works for you?
            </p>
          </div>
          <p className="border-t border-[#e1ebe6] bg-white px-4 py-3 text-xs font-medium text-[#565663]">
            Booking enquiry
          </p>
        </div>
      </div>
    </figure>
  );
}

export function CompactProductPreview() {
  return (
    <div className="rounded-[20px] border border-[#e4e4eb] bg-white p-4 shadow-[0_24px_64px_rgba(25,25,45,.10)]">
      <div className="grid gap-3 sm:grid-cols-3">
        {flowNodes.slice(1).map((node) => (
          <div key={node.label} className="rounded-lg border border-slate-200 p-4">
            <node.icon className={`h-5 w-5 ${node.color}`} />
            <div className="mt-4 text-sm font-semibold text-slate-950">
              {node.label}
            </div>
            <div className="mt-1 text-xs leading-5 text-slate-500">
              Configured, tested, and tenant-scoped.
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
