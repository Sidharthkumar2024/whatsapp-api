import {
  Bot,
  Inbox,
  Megaphone,
  ShieldCheck,
} from "lucide-react";
import { ProductExperience } from "./home/ProductExperience";

const flowNodes = [
  { label: "Keyword", icon: Inbox, color: "text-cyan-600" },
  { label: "AI Agent", icon: Bot, color: "text-violet-600" },
  { label: "Template", icon: Megaphone, color: "text-emerald-600" },
  { label: "Compliance", icon: ShieldCheck, color: "text-amber-600" },
];

export function HeroProductMockup() {
  return <ProductExperience />;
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
