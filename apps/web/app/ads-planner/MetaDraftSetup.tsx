"use client";

import { MetaTargetingPicker, type MetaTarget } from "./MetaTargetingPicker";

export const metaPlacements = {
  FEED: { label: "Facebook and Instagram Feed", ratio: "4:5", pixels: "1440 × 1800", preview: "4 / 5" },
  STORY: { label: "Facebook and Instagram Stories", ratio: "9:16", pixels: "1440 × 2560", preview: "9 / 16" },
  REELS: { label: "Reels", ratio: "9:16", pixels: "1440 × 2560", preview: "9 / 16" },
} as const;

export const metaObjectives = {
  AWARENESS: "Awareness",
  WEBSITE_TRAFFIC: "Traffic",
  ENGAGEMENT: "Engagement",
  LEAD_GENERATION: "Leads",
  APP_PROMOTION: "App promotion",
  SALES: "Sales",
  WHATSAPP_MESSAGES: "Click to WhatsApp",
} as const;

const destinations = {
  WEBSITE: "Website",
  INSTANT_FORM: "Meta instant form",
  WHATSAPP: "WhatsApp",
  MESSENGER: "Messenger",
  INSTAGRAM: "Instagram Direct",
  APP: "App",
  CATALOG: "Product catalog",
} as const;

type Destination = keyof typeof destinations;
const objectiveDestinations: Record<keyof typeof metaObjectives, readonly Destination[]> = {
  WHATSAPP_MESSAGES: ["WHATSAPP"],
  WEBSITE_TRAFFIC: ["WEBSITE"],
  LEAD_GENERATION: ["WEBSITE", "INSTANT_FORM", "WHATSAPP", "MESSENGER", "INSTAGRAM"],
  SALES: ["WEBSITE", "WHATSAPP", "CATALOG"],
  AWARENESS: ["WEBSITE"],
  ENGAGEMENT: ["WEBSITE", "WHATSAPP", "MESSENGER", "INSTAGRAM"],
  APP_PROMOTION: ["APP"],
};
const specialCategories = {
  NONE: "None",
  HOUSING: "Housing",
  EMPLOYMENT: "Employment",
  FINANCIAL_PRODUCTS_SERVICES: "Financial products and services",
  ISSUES_ELECTIONS_POLITICS: "Social issues, elections or politics",
  ONLINE_GAMBLING_AND_GAMING: "Online gambling and gaming",
} as const;

export type MetaDraft = {
  conversionLocation: Destination | null;
  audienceMode: "ADVANTAGE_PLUS" | "MANUAL";
  placementMode: "ADVANTAGE_PLUS" | "MANUAL";
  startDate: string | null;
  placement: keyof typeof metaPlacements;
  format: "IMAGE" | "VIDEO" | "CAROUSEL" | "COLLECTION";
  ageMin: number | null;
  ageMax: number | null;
  gender: "ALL" | "WOMEN" | "MEN";
  interests: string;
  location: string;
  specialCategory: keyof typeof specialCategories;
  conversionEvent: string;
  assetReference: string;
  followUp: string;
  targetingAccountId?: string;
  targetingSelections?: MetaTarget[];
};

export function metaDraftForObjective(objective: string): MetaDraft {
  const options = objectiveDestinations[objective as keyof typeof objectiveDestinations] ?? [];
  return {
    conversionLocation: ["AWARENESS", "ENGAGEMENT"].includes(objective) ? null : options[0] ?? null,
    audienceMode: "ADVANTAGE_PLUS",
    placementMode: "ADVANTAGE_PLUS",
    startDate: null,
    placement: "FEED",
    format: "IMAGE",
    ageMin: null, ageMax: null, gender: "ALL", interests: "", location: "",
    specialCategory: "NONE", conversionEvent: "", assetReference: "", followUp: "",
  };
}

type Fields = { meta: MetaDraft; update: (changes: Partial<MetaDraft>) => void };
const field = "nx-workspace-field min-h-11 w-full";
const label = "grid gap-1.5 text-sm font-medium";
const help = "text-xs font-normal leading-5 text-[var(--nx-muted)]";

export function MetaGoalFields({ objective, meta, update }: Fields & { objective: string }) {
  const choices = objectiveDestinations[objective as keyof typeof objectiveDestinations] ?? [];
  const salesWebsite = objective === "SALES" && meta.conversionLocation === "WEBSITE";
  const assetLabel = meta.conversionLocation === "INSTANT_FORM" ? "Meta instant form name or ID"
    : meta.conversionLocation === "CATALOG" ? "Meta product catalog name or ID"
      : meta.conversionLocation === "APP" ? "App name or ID"
        : salesWebsite ? "Meta dataset or Pixel ID" : null;
  return <>
    <label className={label}>Conversion location
      <select className={field} value={meta.conversionLocation ?? ""} onChange={e => update({
        conversionLocation: (e.target.value || null) as MetaDraft["conversionLocation"],
        assetReference: "",
        conversionEvent: "",
      })}>
        <option value="">Select a destination</option>
        {choices.map(choice => <option key={choice} value={choice}>{destinations[choice]}</option>)}
      </select>
    </label>
    {assetLabel && <label className={label}>{assetLabel}
      <input className={field} maxLength={160} value={meta.assetReference} onChange={e => update({ assetReference: e.target.value })} />
    </label>}
    {salesWebsite && <label className={label}>Conversion event
      <input className={field} maxLength={80} placeholder="e.g. Purchase" value={meta.conversionEvent} onChange={e => update({ conversionEvent: e.target.value })} />
    </label>}
    {objective === "LEAD_GENERATION" && <label className={label}>Lead follow-up
      <textarea className={field} maxLength={300} rows={2} value={meta.followUp} onChange={e => update({ followUp: e.target.value })} />
      <span className={help}>Describe who qualifies the lead and where the lead is recorded.</span>
    </label>}
    <label className={label}>Special Ad Category
      <select className={field} value={meta.specialCategory} onChange={e => update({
        specialCategory: e.target.value as MetaDraft["specialCategory"],
        ageMin: null, ageMax: null, gender: "ALL", interests: "",
        targetingSelections: meta.targetingSelections?.filter(option => option.kind === "LOCATION"),
      })}>
        {Object.entries(specialCategories).map(([value, title]) => <option key={value} value={value}>{title}</option>)}
      </select>
    </label>
  </>;
}

export function MetaAudienceFields({ meta, update }: Fields) {
  const suggested = meta.audienceMode === "ADVANTAGE_PLUS";
  return <section aria-label="Meta audience and placements" className="grid gap-4">
    <label className={label}>Audience approach
      <select className={field} value={meta.audienceMode} onChange={e => update({ audienceMode: e.target.value as MetaDraft["audienceMode"] })}>
        <option value="ADVANTAGE_PLUS">Advantage+ audience</option>
        <option value="MANUAL">Manual audience</option>
      </select>
      {suggested && <span className={help}>Age range, gender and interests below are suggestions. Meta can expand beyond them. Confirm audience controls in Ads Manager.</span>}
    </label>
    <label className={label}>Locations within selected countries
      <input className={field} maxLength={200} placeholder="e.g. Mumbai and Pune" value={meta.location} onChange={e => update({ location: e.target.value })} />
    </label>
    {meta.specialCategory === "NONE" ? <>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>Age range from
          <input type="number" className={field} min={18} max={65} value={meta.ageMin ?? ""} onChange={e => update({ ageMin: e.target.value ? Number(e.target.value) : null })} />
        </label>
        <label className={label}>Age range to
          <input type="number" className={field} min={18} max={65} value={meta.ageMax ?? ""} onChange={e => update({ ageMax: e.target.value ? Number(e.target.value) : null })} />
        </label>
      </div>
      <label className={label}>Gender
        <select className={field} value={meta.gender} onChange={e => update({ gender: e.target.value as MetaDraft["gender"] })}>
          <option value="ALL">All</option><option value="WOMEN">Women</option><option value="MEN">Men</option>
        </select>
      </label>
      <label className={label}>Interest notes
        <textarea className={field} maxLength={300} rows={2} value={meta.interests} onChange={e => update({ interests: e.target.value })} />
        <span className={help}>Add planning notes. Use Meta search below to attach actual targeting options.</span>
      </label>
    </> : <p role="status" className="nx-status-warning rounded-lg border p-3 text-sm">Confirm available targeting controls for this category in Meta Ads Manager.</p>}
    <MetaTargetingPicker key={meta.specialCategory} locationsOnly={meta.specialCategory !== "NONE"}
      chosen={meta.targetingSelections ?? []} accountId={meta.targetingAccountId}
      onChange={(targetingSelections, targetingAccountId) => update({ targetingSelections, targetingAccountId })} />
    <div className="grid gap-3 sm:grid-cols-2">
      <label className={label}>Placement approach
        <select className={field} value={meta.placementMode} onChange={e => update({ placementMode: e.target.value as MetaDraft["placementMode"] })}>
          <option value="ADVANTAGE_PLUS">Advantage+ placements</option>
          <option value="MANUAL">Manual placement</option>
        </select>
      </label>
      <label className={label}>Planned start date
        <input type="date" className={field} value={meta.startDate ?? ""} onChange={e => update({ startDate: e.target.value || null })} />
      </label>
    </div>
  </section>;
}

export function MetaPlacementFields({ meta, update }: Fields) {
  const placement = metaPlacements[meta.placement];
  return <div className="grid gap-3 sm:grid-cols-2">
    <label className={label}>Planned ad format
      <select className={field} value={meta.format} onChange={e => update({ format: e.target.value as MetaDraft["format"] })}>
        <option value="IMAGE">Single image</option><option value="VIDEO">Video</option>
        <option value="CAROUSEL">Carousel</option><option value="COLLECTION">Collection</option>
      </select>
    </label>
    <label className={label}>{meta.placementMode === "MANUAL" ? "Planned placement" : "Preview placement"}
      <select className={field} value={meta.placement} onChange={e => update({ placement: e.target.value as MetaDraft["placement"] })}>
        {Object.entries(metaPlacements).map(([value, profile]) => <option key={value} value={value}>{profile.label}</option>)}
      </select>
    </label>
    <p className={`${help} sm:col-span-2`}>Example image for this placement is {placement.pixels} px at {placement.ratio}. Check the provider requirements for the selected format and objective.</p>
  </div>;
}
