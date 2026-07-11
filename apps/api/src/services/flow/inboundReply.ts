// Derive the flow-facing reply text + a human label from an inbound WhatsApp
// message. Interactive replies (tapped reply-buttons / list rows) carry their
// payload in `interactive`; legacy template button taps in `button`. The id is
// the stable key a flow branches on (SWITCH/CONDITION); the title is the label.

export interface InboundMessageLike {
  type: string;
  text?: { body: string };
  interactive?: {
    type?: string;
    button_reply?: { id: string; title: string };
    list_reply?: { id: string; title: string };
    nfm_reply?: { name?: string; body?: string; response_json?: string };
  };
  button?: { payload?: string; text?: string };
}

export function extractInboundReply(msg: InboundMessageLike): {
  /** Text handed to the flow engine; undefined when there's nothing routable. */
  flowReplyText: string | undefined;
  /** Human-readable content for the message log. */
  inboundBody: string;
} {
  // A WhatsApp Flow (form) submission is handled by the dedicated
  // form-response path (correlated on flow_token). It must NOT trigger keyword
  // flows or resume a generic WAIT_FOR_REPLY, so flowReplyText stays undefined.
  if (msg.interactive?.nfm_reply) {
    return {
      flowReplyText: undefined,
      inboundBody: msg.interactive.nfm_reply.body || "[form reply]",
    };
  }

  const interactiveReply =
    msg.interactive?.button_reply ?? msg.interactive?.list_reply;
  const replyId = interactiveReply?.id ?? msg.button?.payload;
  const replyTitle = interactiveReply?.title ?? msg.button?.text;
  const flowReplyText = msg.text?.body ?? replyId ?? replyTitle;
  const inboundBody = msg.text?.body ?? replyTitle ?? replyId ?? `[${msg.type}]`;
  return { flowReplyText, inboundBody };
}
