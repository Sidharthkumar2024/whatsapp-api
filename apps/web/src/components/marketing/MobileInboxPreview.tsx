"use client";

import Image from "next/image";
import { BatteryFull, CheckCheck, Send, Signal, Wifi } from "lucide-react";
import { useState, type FormEvent } from "react";

const hoodies = [
  {
    label: "Olive",
    name: "Olive Utility Hoodie",
    image: "/demo/sidhita/olive-utility-hoodie.png",
    productUrl: "https://sidhita.com/products/sidhita-olive-archive-utility-hoodie",
  },
  {
    label: "Charcoal",
    name: "Charcoal Travel Hoodie",
    image: "/demo/sidhita/charcoal-travel-hoodie.png",
    productUrl: "https://sidhita.com/products/sidhita-charcoal-transit-hoodie",
  },
];

export function MobileInboxPreview() {
  const [activeHoodie, setActiveHoodie] = useState(0);
  const [draft, setDraft] = useState("");
  const [reply, setReply] = useState("");
  const hoodie = hoodies[activeHoodie];

  function previewReply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!message) return;
    setReply(message);
    setDraft("");
  }

  return (
    <div id="phone-preview" className="mx-auto w-full max-w-[21rem] scroll-mt-24">
      <div className="relative rounded-[2.7rem] border border-[#66736c] bg-[#19201c] p-[0.55rem] shadow-[0_22px_58px_rgba(24,42,25,.27),inset_0_0_0_2px_#414b44]">
        <span aria-hidden="true" className="absolute -left-0.5 top-24 h-12 w-0.5 rounded-full bg-[#5a675f]" />
        <span aria-hidden="true" className="absolute -right-0.5 top-32 h-16 w-0.5 rounded-full bg-[#5a675f]" />
        <div className="relative overflow-hidden rounded-[2.15rem] bg-[#edf4ef] text-left text-[#17261d]">
          <div aria-hidden="true" className="relative flex h-10 items-center justify-between bg-white px-5 text-[11px] font-bold">
            <span>9:41</span>
            <span className="absolute left-1/2 top-2.5 h-[1.05rem] w-[4.1rem] -translate-x-1/2 rounded-full bg-[#19201c]" />
            <span className="flex items-center gap-1"><Signal size={12} /><Wifi size={12} /><BatteryFull size={15} /></span>
          </div>
          <div className="flex items-center justify-between gap-2 border-b border-[#dce8dd] bg-white px-3.5 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#e5eddb] text-sm font-bold text-[#34571b]">S</span>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold">Sidhita</p>
                <p className="text-[11px] text-[#51645a]">WhatsApp Inbox</p>
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-[#edf2e7] px-2 py-1 text-[10px] font-semibold text-[#34571b]">Demo chat</span>
          </div>

          <div className="space-y-2.5 bg-[radial-gradient(#d7e4d8_1px,transparent_1px)] bg-[size:14px_14px] px-3.5 py-3">
            <p className="w-fit max-w-[90%] rounded-xl rounded-ss-sm bg-white px-3 py-2 text-xs shadow-sm">Can you share a photo of the hoodie?</p>
            <div className="ms-auto max-w-[88%] rounded-xl rounded-ee-sm bg-[#dcedd5] p-1.5 shadow-sm">
              <div className="relative h-36 overflow-hidden rounded-lg bg-[radial-gradient(ellipse_at_top,#f8f7ed,#dfdfd1)] sm:h-44">
                <Image src={hoodie.image} alt={`${hoodie.name} front view`} fill sizes="240px" className="object-contain p-1.5" />
              </div>
              <p className="px-1.5 py-1 text-xs font-semibold" aria-live="polite">{hoodie.name}</p>
            </div>
            <div className="min-h-8" role="log" aria-label="Preview replies">
              {reply && (
                <p className="ms-auto flex w-fit max-w-[90%] items-end gap-1.5 rounded-xl rounded-ee-sm bg-[#dcedd5] px-3 py-2 text-xs shadow-sm">
                  <span className="min-w-0 break-words">{reply}</span>
                  <CheckCheck aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[#357952]" />
                </p>
              )}
            </div>
          </div>
          <form onSubmit={previewReply} className="flex items-center gap-2 border-t border-[#dce8dd] bg-white px-3 py-2.5">
            <input aria-label="Preview reply" placeholder="Type a sample reply" value={draft} maxLength={120} onChange={(event) => setDraft(event.target.value)} className="min-h-11 min-w-0 flex-1 rounded-full border border-[#dce8dd] bg-[#f5f8f4] px-3 text-xs placeholder:text-[#51645a] focus-visible:outline-2 focus-visible:outline-[#34571b]" />
            <button type="submit" aria-label="Send preview reply" disabled={!draft.trim()} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#34571b] text-white hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b] disabled:opacity-50">
              <Send aria-hidden="true" className="h-4 w-4" />
            </button>
          </form>
          <div aria-hidden="true" className="bg-white pb-2"><div className="mx-auto h-1 w-20 rounded-full bg-[#242b26]" /></div>
        </div>
      </div>
      <fieldset className="mt-4 text-center">
        <legend className="sr-only">Hoodie photo</legend>
        <div className="inline-flex gap-2">
          {hoodies.map((item, index) => (
            <button key={item.label} type="button" aria-pressed={index === activeHoodie} onClick={() => setActiveHoodie(index)} className="min-h-11 rounded-full border border-[#d6ded3] bg-white px-4 text-xs font-semibold text-[#34571b] hover:border-[#34571b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b] aria-pressed:border-[#34571b] aria-pressed:bg-[#e4efd9]">
              {item.label}
            </button>
          ))}
        </div>
      </fieldset>
      <p className="mt-2 text-center text-xs text-[#51645a]">
        Photos from <a href={hoodie.productUrl} target="_blank" rel="noreferrer" className="font-semibold underline">Sidhita&apos;s hoodie collection</a>
      </p>
    </div>
  );
}
