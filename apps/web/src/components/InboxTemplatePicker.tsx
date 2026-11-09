"use client";

import { useEffect, useId, useRef, useState } from "react";
import { api } from "../lib/api";

interface ApprovedTemplate {
  id: string;
  name: string;
  language: string;
  category: string;
  bodyText: string;
  bodyParamsCount?: number;
  buttons?: { type: "QUICK_REPLY"; text: string }[];
}

const MAX_BODY_PARAM_LENGTH = 1000;

export function InboxTemplatePicker({
  conversationId,
  onSent,
}: {
  conversationId: string;
  onSent: () => void;
}) {
  const panelId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const previewRef = useRef<HTMLParagraphElement>(null);
  const firstParamRef = useRef<HTMLInputElement>(null);
  const sendingRef = useRef(false);
  const [open, setOpen] = useState(false);
  const [templates, setTemplates] = useState<ApprovedTemplate[] | null>(null);
  const [selected, setSelected] = useState<ApprovedTemplate | null>(null);
  const [paramValues, setParamValues] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const bodyParams = paramValues.map((value) => value.trim());
  const hasRequiredValues = bodyParams.length === (selected?.bodyParamsCount ?? 0) &&
    bodyParams.every((value) => value.length > 0 && value.length <= MAX_BODY_PARAM_LENGTH);
  const previewText = selected?.bodyText.replace(
    /\{\{\s*([1-9]\d*)\s*\}\}/g,
    (placeholder, index) => bodyParams[Number(index) - 1] || placeholder,
  );

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void api.get<ApprovedTemplate[]>(
      `/api/v1/conversations/${conversationId}/approved-templates`,
      { signal: controller.signal },
    ).then(
      (items) => {
        if (!controller.signal.aborted) setTemplates(items);
      },
      (error) => {
        if (!controller.signal.aborted) {
          setLoadError(error instanceof Error ? error.message : "Could not load approved templates.");
        }
      },
    );
    return () => controller.abort();
  }, [conversationId, open]);

  useEffect(() => {
    if (selected) (firstParamRef.current ?? previewRef.current)?.focus();
  }, [selected]);

  useEffect(() => {
    if (submitted) triggerRef.current?.focus();
  }, [submitted]);

  function close() {
    if (sendingRef.current) return;
    setOpen(false);
    triggerRef.current?.focus();
  }

  function toggle() {
    if (open) {
      close();
      return;
    }
    setTemplates(null);
    setSelected(null);
    setParamValues([]);
    setLoadError(null);
    setSendError(null);
    setSubmitted(false);
    setOpen(true);
  }

  function chooseTemplate(template: ApprovedTemplate) {
    setSelected(template);
    setParamValues(Array.from({ length: template.bodyParamsCount ?? 0 }, () => ""));
  }

  async function sendTemplate() {
    if (!selected || !hasRequiredValues || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setSendError(null);
    try {
      await api.post(`/api/v1/conversations/${conversationId}/reply`, {
        templateId: selected.id,
        ...(bodyParams.length ? { bodyParams } : {}),
      });
      if (!triggerRef.current) return;
      setSubmitted(true);
      setOpen(false);
      onSent();
    } catch (error) {
      if (triggerRef.current) {
        setSendError(error instanceof Error ? error.message : "Could not send the template.");
      }
    } finally {
      sendingRef.current = false;
      if (triggerRef.current) setSending(false);
    }
  }

  return (
    <div
      className="ml-auto flex items-center gap-2"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          close();
        }
      }}
    >
      {submitted && <span role="status" className="text-[#056852] dark:text-[#7fe0b6]">Template submitted.</span>}
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        disabled={sending}
        onClick={toggle}
        className="rounded-md px-2 py-1 text-xs font-medium text-[#056852] hover:bg-[#00a884]/10 disabled:opacity-50 dark:text-[#7fe0b6]"
      >
        Templates
      </button>
      {open && (
        <section
          id={panelId}
          aria-label="Approved WhatsApp templates"
          className="absolute bottom-full right-3 z-20 mb-2 max-h-64 w-80 max-w-[calc(100%-1.5rem)] overflow-auto rounded-lg border border-[#d8dedc] bg-white p-3 text-xs shadow-lg dark:border-[#2a3942] dark:bg-[#233138]"
        >
          <h2 className="mb-2 text-sm font-semibold">Approved WhatsApp templates</h2>
          {loadError ? (
            <p role="alert" className="text-red-600 dark:text-red-300">{loadError}</p>
          ) : templates === null ? (
            <p>Loading approved templates…</p>
          ) : templates.length === 0 ? (
            <p>No approved templates are available for this WhatsApp number.</p>
          ) : selected ? (
            <div className="space-y-2">
              <p className="break-words font-medium">{selected.name} · {selected.language}</p>
              {paramValues.length > 0 && (
                <fieldset className="space-y-2" disabled={sending}>
                  <legend className="mb-1 font-medium">Message values</legend>
                  {paramValues.map((value, index) => (
                    <label key={index} className="flex flex-col gap-1">
                      <span>Variable {index + 1}</span>
                      <input
                        ref={index === 0 ? firstParamRef : undefined}
                        type="text"
                        value={value}
                        required
                        maxLength={MAX_BODY_PARAM_LENGTH}
                        onChange={(event) => {
                          const nextValue = event.target.value;
                          setParamValues((current) => current.map((entry, position) => position === index ? nextValue : entry));
                        }}
                        className="rounded-md border border-[#d8dedc] bg-white px-2 py-1.5 dark:border-[#44535b] dark:bg-[#202c33]"
                      />
                    </label>
                  ))}
                </fieldset>
              )}
              <div className="rounded bg-[#f0f2f5] p-2 dark:bg-[#202c33]">
                <p ref={previewRef} tabIndex={-1} className="whitespace-pre-wrap break-words">{previewText}</p>
                {selected.buttons?.length ? (
                  <ul aria-label="Recipient quick replies" className="mt-2 flex flex-wrap gap-1">
                    {selected.buttons.map((button, index) => (
                      <li key={index} className="rounded-md border border-[#d8dedc] px-2 py-1 text-[#056852] dark:border-[#44535b] dark:text-[#7fe0b6]">
                        {button.text}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
              <p>Confirm this contact has agreed to receive this message.</p>
              {sendError && <p role="alert" className="text-red-600 dark:text-red-300">{sendError}</p>}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => { setSelected(null); setSendError(null); }}
                  disabled={sending}
                  className="rounded-md px-2 py-1 hover:bg-[#f0f2f5] disabled:opacity-50 dark:hover:bg-[#202c33]"
                >
                  Choose another
                </button>
                <button
                  type="button"
                  onClick={() => void sendTemplate()}
                  disabled={sending || !hasRequiredValues}
                  className="rounded-md bg-[#056852] px-2 py-1 font-medium text-white hover:bg-[#045442] disabled:opacity-50"
                >
                  {sending ? "Submitting…" : "Confirm template send"}
                </button>
              </div>
            </div>
          ) : (
            <ul className="space-y-1">
              {templates.map((template) => (
                <li key={template.id}>
                  <button
                    type="button"
                    onClick={() => chooseTemplate(template)}
                    className="block w-full break-words rounded-md px-2 py-1 text-left hover:bg-[#f0f2f5] dark:hover:bg-[#202c33]"
                  >
                    <span className="block font-medium">{template.name}</span>
                    <span className="text-[#54656f] dark:text-[#b9c3c9]">{template.language} · {template.category}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
