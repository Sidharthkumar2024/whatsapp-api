import { useEffect, useRef, useState, type FormEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { emailDesignSchema, emailDesignText, type EmailDesign } from "@nexaflow/shared";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession, type BrowserSessionSnapshot } from "../../src/lib/api";
import { EmailDesignEditor } from "./EmailDesignEditor";

interface TemplateSummary {
  id: string;
  name: string;
  subject: string;
  updatedAt: string;
}

type EmailTemplate = TemplateSummary & { body: string; design?: EmailDesign | null };
type TemplateContent = Pick<EmailTemplate, "name" | "subject" | "body" | "design">;
type Editor = TemplateContent & { id?: string };

const endpoint = "/api/v1/email-marketing/templates";
const button = "nx-workspace-button min-h-10";
const input = "nx-workspace-field w-full";

export function EmailTemplateLibrary({ onUse, campaignBusy }: {
  onUse: (template: EmailTemplate) => void;
  campaignBusy: boolean;
}) {
  const [templates, setTemplates] = useState<TemplateSummary[] | null>(null);
  const [listRevision, setListRevision] = useState(0);
  const [listError, setListError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [uploading, setUploading] = useState(false);
  const [search, setSearch] = useState("");
  const latestUse = useRef(onUse);
  useEffect(() => { latestUse.current = onUse; }, [onUse]);
  const operationLock = useRef(false);
  const opener = useRef<HTMLButtonElement | null>(null);
  const section = useRef<HTMLElement | null>(null);
  const editorSession = useRef<BrowserSessionSnapshot | null>(null);

  useEffect(() => {
    if (window.location.hash === "#email-templates") section.current?.scrollIntoView();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const session = captureBrowserSession();
    void api.get<TemplateSummary[]>(endpoint, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setTemplates(data);
    }).catch((err: unknown) => {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) {
        setListError(err instanceof ApiClientError ? err.message : "Could not load email templates.");
      }
    });
    return () => controller.abort();
  }, [listRevision]);

  async function perform<T>(request: () => Promise<T>, success: (result: T) => void, fallback: string) {
    if (operationLock.current) return;
    operationLock.current = true;
    const session = captureBrowserSession();
    setBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      const result = await request();
      if (browserSessionIsCurrent(session)) success(result);
    } catch (err) {
      if (browserSessionIsCurrent(session)) setActionError(err instanceof ApiClientError ? err.message : fallback);
    } finally {
      operationLock.current = false;
      if (browserSessionIsCurrent(session)) setBusy(false);
    }
  }

  function open(id: string, trigger: HTMLButtonElement) {
    opener.current = trigger;
    editorSession.current = captureBrowserSession();
    void perform(
      () => api.get<EmailTemplate>(`${endpoint}/${encodeURIComponent(id)}`),
      value => {
        if (value.design && !emailDesignSchema.safeParse(value.design).success) { setActionError("This saved email design could not be opened. Its content has not been changed."); return; }
        setEditor(value);
      },
      "Could not open this template.",
    );
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || uploading) return;
    if (!editorSession.current || !browserSessionIsCurrent(editorSession.current)) { setActionError("The browser account changed. Reopen this template before saving."); return; }
    const parsedDesign = editor.design ? emailDesignSchema.safeParse(editor.design) : null;
    if (parsedDesign && !parsedDesign.success) { setActionError(parsedDesign.error.issues[0]?.message ?? "Complete the email blocks."); return; }
    const content = { name: editor.name.trim(), subject: editor.subject.trim(), body: parsedDesign?.success ? emailDesignText(parsedDesign.data) : editor.body.trim(),
      ...(parsedDesign?.success ? { design: parsedDesign.data } : editor.design === null ? { design: null } : {}) };
    if (!content.name || !content.subject || !content.body) {
      setActionError("Enter a template name, subject and message.");
      return;
    }
    void perform(
      () => editor.id
        ? api.patch<EmailTemplate>(`${endpoint}/${encodeURIComponent(editor.id)}`, content)
        : api.post<EmailTemplate>(endpoint, content),
      (saved) => {
        const { id, name, subject, updatedAt } = saved;
        setTemplates(current => [{ id, name, subject, updatedAt }, ...(current ?? []).filter(item => item.id !== saved.id)]);
        setEditor(null);
        setNotice(`Template “${saved.name}” saved.`);
      },
      "Could not save this template.",
    );
  }

  function remove(template: TemplateSummary) {
    if (!window.confirm(`Delete “${template.name}” from email templates?`)) return;
    void perform(
      () => api.delete<null>(`${endpoint}/${encodeURIComponent(template.id)}`),
      () => {
        setTemplates(current => (current ?? []).filter(item => item.id !== template.id));
        setNotice(`Template “${template.name}” deleted.`);
      },
      "Could not delete this template.",
    );
  }

  const query = search.trim().toLocaleLowerCase();
  const visibleTemplates = templates?.filter(template => !query || `${template.name} ${template.subject}`.toLocaleLowerCase().includes(query));
  return (
    <section ref={section} id="email-templates" aria-labelledby="email-templates-heading" className="nx-surface min-w-0 scroll-mt-24 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 id="email-templates-heading" className="text-lg font-semibold text-[var(--nx-text)]">Email templates</h2>
        <button type="button" className={button} disabled={busy || !templates} onClick={(event) => {
          opener.current = event.currentTarget;
          setActionError(null);
          setNotice(null);
          editorSession.current = captureBrowserSession();
          setEditor({ name: "", subject: "", body: "" });
        }}>New email template</button>
      </div>
      <label className="mt-4 grid gap-1 text-sm font-medium text-[var(--nx-text)]">Search email templates<input className={`${input} min-h-11`} value={search} onChange={event => setSearch(event.target.value)} placeholder="Search saved name or subject" /></label>
      <div className="mt-3 space-y-2">
        {notice && <p role="status" className="text-sm text-[var(--nx-muted)]">{notice}</p>}
        {!editor && actionError && <p role="alert" className="nx-action-danger text-sm">{actionError}</p>}
        {listError && <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-[var(--nx-text)]">
          <p>{listError}</p>
          <button type="button" className={button} onClick={() => {
            setListError(null);
            setListRevision(revision => revision + 1);
          }}>Retry templates</button>
        </div>}
        {!templates && !listError && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading email templates…</p>}
        {templates?.length === 0 && <p className="text-sm text-[var(--nx-muted)]">No email templates yet.</p>}
        {!!templates?.length && visibleTemplates?.length === 0 && <p className="text-sm text-[var(--nx-muted)]">No saved email templates match your search.</p>}
        {!!visibleTemplates?.length && <ul aria-label="Saved email templates" className="divide-y divide-[var(--nx-border)]">
          {visibleTemplates.map(template => <li key={template.id} className="space-y-2 py-3">
            <h3 className="break-words text-sm font-semibold text-[var(--nx-text)]">{template.name}</h3>
            <p className="break-words text-sm text-[var(--nx-muted)]">{template.subject}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={button} disabled={busy || campaignBusy} aria-label={`Use ${template.name} in campaign`}
                onClick={() => void perform(
                  () => api.get<EmailTemplate>(`${endpoint}/${encodeURIComponent(template.id)}`),
                  value => latestUse.current(value),
                  "Could not load this template into the campaign.",
                )}>Use in campaign</button>
              <button type="button" className={button} disabled={busy} aria-label={`Edit ${template.name}`}
                onClick={event => open(template.id, event.currentTarget)}>Edit</button>
              <button type="button" className={button} disabled={busy} aria-label={`Delete ${template.name}`}
                onClick={() => remove(template)}>Delete</button>
            </div>
          </li>)}
        </ul>}
      </div>
      <Dialog.Root open={editor !== null} onOpenChange={open => {
        if (!open && !operationLock.current) {
          setEditor(null);
          setActionError(null);
        }
      }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/45" />
          {editor && <Dialog.Content data-portal-appearance-overlay className="nx-surface fixed inset-x-3 top-1/2 z-50 mx-auto max-h-[85dvh] max-w-xl -translate-y-1/2 overflow-y-auto rounded-xl p-4 shadow-xl sm:p-6"
            onCloseAutoFocus={event => {
              event.preventDefault();
              opener.current?.focus();
            }}>
            <Dialog.Title className="text-lg font-semibold text-[var(--nx-text)]">{editor.id ? "Edit email template" : "New email template"}</Dialog.Title>
            <Dialog.Description className="mt-1 text-sm text-[var(--nx-muted)]">Save a plain-text message or visual email modules to reuse in campaigns.</Dialog.Description>
            <form className="mt-4 space-y-4" onSubmit={save}>
              {actionError && <p role="alert" className="nx-action-danger text-sm">{actionError}</p>}
              <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Template name
                <input required className={`${input} min-h-11`} maxLength={120} value={editor.name} disabled={busy}
                  onChange={event => setEditor({ ...editor, name: event.target.value })} />
              </label>
              <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Template subject
                <input required className={`${input} min-h-11`} maxLength={200} value={editor.subject} disabled={busy}
                  onChange={event => setEditor({ ...editor, subject: event.target.value })} />
              </label>
              <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Template format
                <select className={`${input} min-h-11`} value={editor.design ? "VISUAL" : "PLAIN"} disabled={busy} onChange={event => {
                  if (event.target.value === "PLAIN") {
                    if (editor.design && !window.confirm("Use the plain-text fallback and remove the visual modules from this draft?")) return;
                    setEditor({ ...editor, design: null });
                  } else setEditor({ ...editor, design: { version: 1, blocks: [{ id: crypto.randomUUID(), type: "TEXT", text: editor.body }] } });
                }}><option value="PLAIN">Plain text</option><option value="VISUAL">Visual blocks</option></select>
              </label>
              {editor.design ? <EmailDesignEditor value={editor.design} disabled={busy} onUploadingChange={setUploading} onChange={design => setEditor(current => current ? { ...current, design, body: emailDesignText(design) } : current)} /> : <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Template message
                <textarea required className={input} maxLength={20000} rows={7} value={editor.body} disabled={busy}
                  onChange={event => setEditor({ ...editor, body: event.target.value })} />
              </label>}
              <div className="flex flex-wrap justify-end gap-2">
                <Dialog.Close type="button" className={button} disabled={busy}>Cancel</Dialog.Close>
                <button type="submit" className={`${button} nx-workspace-button-primary`} disabled={busy || uploading}>{busy ? "Saving…" : "Save template"}</button>
              </div>
            </form>
          </Dialog.Content>}
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
