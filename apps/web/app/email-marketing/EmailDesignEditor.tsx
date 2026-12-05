"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { emailDesignSchema, emailPreviewDocument, renderEmailDesign, type EmailBlock, type EmailDesign } from "@nexaflow/shared";
import { API_BASE, ApiClientError, browserSessionIsCurrent, captureBrowserSession, uploadEmailImage } from "../../src/lib/api";

const button = "nx-workspace-button min-h-10 px-3 py-2 text-sm";
const field = "nx-workspace-field min-h-11 w-full min-w-0 px-3 py-2 text-sm";
const names = { HEADING: "Title Header", TEXT: "Body Text", IMAGE: "Image Card", BUTTON: "CTA Button", DIVIDER: "Horizontal Divider" } as const;
export function blankEmailDesign(): EmailDesign { return { version: 1, blocks: [{ id: crypto.randomUUID(), type: "TEXT", text: "" }] }; }

export function EmailDesignEditor({ value, onChange, disabled = false, onUploadingChange }: { value: EmailDesign; onChange: (value: EmailDesign) => void; disabled?: boolean; onUploadingChange?: (uploading: boolean) => void }) {
  const latest = useRef(value);
  const active = useRef<{ id: string; start: number; end: number } | null>(null);
  const mounted = useRef(true);
  const uploads = useRef(new Map<string, symbol>());
  const [uploading, setUploading] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  useLayoutEffect(() => { latest.current = value; }, [value]);
  useEffect(() => { const pending = uploads.current; mounted.current = true; return () => { mounted.current = false; pending.clear(); }; }, []);
  useEffect(() => { onUploadingChange?.(uploading.length > 0); }, [uploading.length, onUploadingChange]);
  useEffect(() => () => onUploadingChange?.(false), [onUploadingChange]);
  function edit(id: string, update: Partial<EmailBlock>) {
    onChange({ ...latest.current, blocks: latest.current.blocks.map(block => block.id === id ? { ...block, ...update } as EmailBlock : block) });
  }
  function add(type: EmailBlock["type"]) {
    const id = crypto.randomUUID();
    const block: EmailBlock = type === "DIVIDER" ? { id, type } : type === "IMAGE" ? { id, type, url: "", alt: "" } : type === "BUTTON" ? { id, type, text: "", url: "" } : { id, type, text: "" };
    onChange({ ...value, blocks: [...value.blocks, block] });
  }
  function move(index: number, delta: number) {
    const blocks = [...value.blocks];
    [blocks[index], blocks[index + delta]] = [blocks[index + delta], blocks[index]];
    onChange({ ...value, blocks });
  }
  function merge(block: EmailBlock, tag: string) {
    if (block.type === "DIVIDER") return;
    const content = block.type === "IMAGE" ? block.alt : block.text;
    const position = active.current?.id === block.id ? active.current : { start: content.length, end: content.length };
    const next = content.slice(0, position.start) + tag + content.slice(position.end);
    edit(block.id, block.type === "IMAGE" ? { alt: next } : { text: next });
    active.current = { id: block.id, start: position.start + tag.length, end: position.start + tag.length };
  }
  async function upload(blockId: string, file?: File) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) { setError("Choose a JPG, PNG or WebP image up to 5 MB."); return; }
    const request = Symbol(); uploads.current.set(blockId, request);
    const session = captureBrowserSession();
    setUploading(current => [...new Set([...current, blockId])]); setError(null);
    try {
      const saved = await uploadEmailImage(file);
      if (!mounted.current || !browserSessionIsCurrent(session) || uploads.current.get(blockId) !== request) return;
      if (latest.current.blocks.some(block => block.id === blockId && block.type === "IMAGE")) edit(blockId, { url: saved.url });
    } catch (failure) {
      if (mounted.current && browserSessionIsCurrent(session) && uploads.current.get(blockId) === request) setError(failure instanceof ApiClientError ? failure.message : "Image upload failed. Your design is still here.");
    } finally {
      if (mounted.current && uploads.current.get(blockId) === request) { uploads.current.delete(blockId); setUploading(current => current.filter(id => id !== blockId)); }
    }
  }
  function showPreview() {
    const parsed = emailDesignSchema.safeParse(value);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "Complete the email blocks before previewing."); return; }
    try { setError(null); setPreview(emailPreviewDocument(renderEmailDesign(parsed.data, { first_name: "Asha", email: "asha@example.test" }, { mediaBaseUrl: API_BASE, preview: true }).html, API_BASE)); }
    catch { setError("The uploaded image preview needs a valid API address. Configure public HTTPS storage before sending this email."); }
  }
  return <div className="min-w-0 space-y-3">
    <p className="text-xs text-[var(--nx-muted)]">Add modules, then reorder them. Merge tags use the recipient&apos;s first name and email. Use an uploaded workspace image or a public HTTPS image; buttons need HTTPS links.</p>
    {error && <p role="alert" className="nx-status-danger rounded-lg border p-3 text-sm">{error}</p>}
    <div className="flex flex-wrap gap-2" aria-label="Email modules">
      {(Object.keys(names) as EmailBlock["type"][]).map(type => <button key={type} type="button" className={button} disabled={disabled || value.blocks.length >= 40} onClick={() => add(type)}>Add {names[type]}</button>)}
    </div>
    <ol aria-label="Email design blocks" className="space-y-3">
      {value.blocks.map((block, index) => <li key={block.id} className="min-w-0 rounded-lg border border-[var(--nx-border)] p-3">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--nx-text)]">{index + 1}. {names[block.type]}</h3>
          <div className="flex flex-wrap gap-1">
            <button type="button" className={button} disabled={disabled || index === 0} aria-label={`Move ${names[block.type]} ${index + 1} up`} onClick={() => move(index, -1)}>Move up</button>
            <button type="button" className={button} disabled={disabled || index === value.blocks.length - 1} aria-label={`Move ${names[block.type]} ${index + 1} down`} onClick={() => move(index, 1)}>Move down</button>
            <button type="button" className={`${button} nx-button-danger`} disabled={disabled} aria-label={`Delete ${names[block.type]} ${index + 1}`} onClick={() => { uploads.current.delete(block.id); setUploading(current => current.filter(id => id !== block.id)); onChange({ ...value, blocks: value.blocks.filter(item => item.id !== block.id) }); }}>Delete</button>
          </div>
        </div>
        {block.type !== "DIVIDER" && <label className="grid gap-1 text-sm text-[var(--nx-text)]">{block.type === "IMAGE" ? "Image description" : block.type === "BUTTON" ? "Button label" : "Block text"} {index + 1}
          <textarea className={field} disabled={disabled} rows={block.type === "TEXT" ? 4 : 2} maxLength={block.type === "TEXT" ? 10000 : block.type === "BUTTON" ? 120 : 300}
            value={block.type === "IMAGE" ? block.alt : block.text}
            onSelect={event => { active.current = { id: block.id, start: event.currentTarget.selectionStart, end: event.currentTarget.selectionEnd }; }}
            onChange={event => edit(block.id, block.type === "IMAGE" ? { alt: event.target.value } : { text: event.target.value })} />
        </label>}
        {block.type !== "DIVIDER" && <div className="mt-2 flex flex-wrap gap-2">
          {(["first_name", "email"] as const).map(tag => <button type="button" key={tag} className={button} disabled={disabled} aria-label={`Insert ${tag} in block ${index + 1}`} onClick={() => merge(block, `{{${tag}}}`)}>{`{{${tag}}}`}</button>)}
        </div>}
        {(block.type === "IMAGE" || block.type === "BUTTON") && <label className="mt-3 grid gap-1 text-sm text-[var(--nx-text)]">{block.type === "IMAGE" ? "Image URL" : "Button URL"} {index + 1}
          <input type={block.type === "IMAGE" ? "text" : "url"} inputMode="url" maxLength={2048} disabled={disabled || uploading.includes(block.id)} className={field} value={block.url} onChange={event => edit(block.id, { url: event.target.value })} />
        </label>}
        {block.type === "IMAGE" && <label className="mt-3 grid gap-1 text-sm text-[var(--nx-text)]">Upload image {index + 1}
          <input type="file" accept="image/jpeg,image/png,image/webp" disabled={disabled || uploading.includes(block.id)} className="max-w-full text-sm" onChange={event => { void upload(block.id, event.target.files?.[0]); event.currentTarget.value = ""; }} />
          {uploading.includes(block.id) && <span role="status" className="text-xs text-[var(--nx-muted)]">Uploading image…</span>}
        </label>}
        {block.type === "DIVIDER" && <hr className="border-[var(--nx-border)]" />}
      </li>)}
    </ol>
    {value.blocks.length === 0 && <p role="status" className="text-sm text-[var(--nx-muted)]">Add a module to start your email.</p>}
    <button type="button" className={button} disabled={disabled || uploading.length > 0} onClick={showPreview}>Preview email</button>
    <Dialog.Root open={preview !== null} onOpenChange={open => { if (!open) setPreview(null); }}><Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/50" />
      <Dialog.Content data-portal-appearance-overlay className="nx-surface fixed inset-x-3 top-1/2 z-[61] mx-auto max-h-[90dvh] max-w-2xl -translate-y-1/2 overflow-y-auto rounded-xl p-4">
        <div className="mb-3 flex items-center justify-between gap-3"><Dialog.Title className="text-lg font-semibold text-[var(--nx-text)]">Email preview</Dialog.Title><Dialog.Close className={button}>Close preview</Dialog.Close></div>
        <Dialog.Description className="mb-3 text-xs text-[var(--nx-muted)]">Sample recipient: Asha, asha@example.test. The sent email includes an unsubscribe footer.</Dialog.Description>
        <iframe title="Rendered email preview" sandbox="" referrerPolicy="no-referrer" srcDoc={preview ?? ""} className="h-[60dvh] w-full rounded-lg border border-[var(--nx-border)] bg-white" />
      </Dialog.Content>
    </Dialog.Portal></Dialog.Root>
  </div>;
}
