// =====================================================================
// Web-chat widget (T-042 follow-up). A self-contained widget.js served
// publicly per tenant. It renders a floating chat panel on any website,
// keeps a sessionId in localStorage, POSTs visitor messages to
// /api/v1/public/webchat/:tenantId/message and polls
// /api/v1/public/webchat/:tenantId/messages for agent replies. Messages
// land in the unified inbox via channelIngest (channel WEBCHAT).
//
// The script derives the API origin from its own <script src>, so it
// calls the correct host no matter which site embeds it. All dynamic
// values are JSON-encoded into the script to avoid injection.
// =====================================================================

export interface WebchatWidgetOptions {
  title?: string;
  greeting?: string;
  color?: string;
  position?: "right" | "left";
}

const DEFAULTS: Required<WebchatWidgetOptions> = {
  title: "Chat with us",
  greeting: "Hi! How can we help?",
  color: "#6366f1",
  position: "right",
};

export function normalizeWidgetOptions(
  opts: WebchatWidgetOptions = {},
): Required<WebchatWidgetOptions> {
  const color =
    typeof opts.color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(opts.color)
      ? opts.color
      : DEFAULTS.color;
  return {
    title: (opts.title ?? DEFAULTS.title).slice(0, 60),
    greeting: (opts.greeting ?? DEFAULTS.greeting).slice(0, 200),
    color,
    position: opts.position === "left" ? "left" : "right",
  };
}

/**
 * Build the self-contained widget JavaScript for a tenant. Pure (no I/O)
 * so it can be unit-tested and CDN-cached. `tenantId` and options are
 * JSON-encoded into the output.
 */
export function buildWebchatWidgetJs(
  tenantId: string,
  opts: WebchatWidgetOptions = {},
): string {
  const cfg = normalizeWidgetOptions(opts);
  const CFG = JSON.stringify({ tenantId, ...cfg });

  return `(function(){
  var CFG = ${CFG};
  var script = document.currentScript;
  // Derive the API origin from this script's own src.
  var api = (function(){ try { return new URL(script.src).origin; } catch(e){ return ""; } })();
  var base = api + "/api/v1/public/webchat/" + encodeURIComponent(CFG.tenantId);

  // Stable per-visitor session id.
  var KEY = "nxwebchat:" + CFG.tenantId;
  var sessionId = localStorage.getItem(KEY);
  if (!sessionId) {
    sessionId = "s_" + Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem(KEY, sessionId);
  }

  var open = false, since = null, seen = {}, poll = null, es = null;

  var btn = document.createElement("button");
  btn.textContent = "💬";
  btn.setAttribute("aria-label", CFG.title);
  style(btn, {position:"fixed",bottom:"20px",zIndex:2147483000,width:"56px",height:"56px",
    borderRadius:"50%",border:"none",cursor:"pointer",color:"#fff",fontSize:"24px",
    boxShadow:"0 6px 20px rgba(0,0,0,.25)",background:CFG.color});
  btn.style[CFG.position] = "20px";

  var panel = document.createElement("div");
  style(panel, {position:"fixed",bottom:"88px",zIndex:2147483000,width:"340px",maxWidth:"92vw",
    height:"460px",maxHeight:"70vh",display:"none",flexDirection:"column",background:"#fff",
    borderRadius:"14px",overflow:"hidden",boxShadow:"0 12px 40px rgba(0,0,0,.28)",
    fontFamily:"system-ui,-apple-system,Segoe UI,Roboto,sans-serif"});
  panel.style[CFG.position] = "20px";

  var head = document.createElement("div");
  head.textContent = CFG.title;
  style(head, {background:CFG.color,color:"#fff",padding:"14px 16px",fontWeight:"600",fontSize:"15px"});

  var log = document.createElement("div");
  style(log, {flex:"1",overflowY:"auto",padding:"12px",background:"#f8fafc",fontSize:"14px"});

  var form = document.createElement("form");
  style(form, {display:"flex",borderTop:"1px solid #e2e8f0",background:"#fff"});
  var input = document.createElement("input");
  input.type = "text"; input.placeholder = "Type a message…"; input.required = true;
  style(input, {flex:"1",border:"none",padding:"12px",fontSize:"14px",outline:"none"});
  var send = document.createElement("button");
  send.type = "submit"; send.textContent = "Send";
  style(send, {border:"none",background:CFG.color,color:"#fff",padding:"0 16px",cursor:"pointer",fontWeight:"600"});
  form.appendChild(input); form.appendChild(send);
  panel.appendChild(head); panel.appendChild(log); panel.appendChild(form);
  document.body.appendChild(btn); document.body.appendChild(panel);

  bubble("business", CFG.greeting);

  function style(el, o){ for (var k in o) el.style[k] = o[k]; }
  function bubble(from, text, mediaUrl){
    var mine = from === "visitor";
    var b = document.createElement("div");
    style(b, {maxWidth:"78%",margin:"6px 0",padding:"8px 12px",borderRadius:"12px",
      whiteSpace:"pre-wrap",wordBreak:"break-word",
      background: mine ? CFG.color : "#fff", color: mine ? "#fff" : "#0f172a",
      marginLeft: mine ? "auto" : "0", border: mine ? "none" : "1px solid #e2e8f0"});
    if (mediaUrl){
      var img = document.createElement("img");
      img.src = mediaUrl; img.alt = "attachment"; img.loading = "lazy";
      style(img, {maxWidth:"100%",borderRadius:"8px",display:"block"});
      b.appendChild(img);
      if (text){ var cap = document.createElement("div"); cap.textContent = text; cap.style.marginTop = "6px"; b.appendChild(cap); }
    } else {
      b.textContent = text;
    }
    log.appendChild(b); log.scrollTop = log.scrollHeight;
  }

  var typingEl = null, typingTimer = null;
  function showTyping(){
    if (!typingEl){
      typingEl = document.createElement("div");
      typingEl.textContent = "•••";
      style(typingEl, {maxWidth:"60%",margin:"6px 0",padding:"8px 12px",borderRadius:"12px",
        background:"#fff",color:"#94a3b8",border:"1px solid #e2e8f0",fontStyle:"italic"});
    }
    if (typingEl.parentNode !== log) log.appendChild(typingEl);
    log.scrollTop = log.scrollHeight;
    if (typingTimer) clearTimeout(typingTimer);
    typingTimer = setTimeout(hideTyping, 5000);
  }
  function hideTyping(){
    if (typingEl && typingEl.parentNode) typingEl.parentNode.removeChild(typingEl);
    if (typingTimer){ clearTimeout(typingTimer); typingTimer = null; }
  }

  function render(m){
    if (!m) return;
    if (m.type === "typing"){ showTyping(); return; }
    if (!m.id || seen[m.id]) return;
    seen[m.id] = 1; if (m.at) since = m.at;
    hideTyping();
    bubble(m.from, m.text, m.mediaUrl);
  }

  function fetchMessages(){
    var url = base + "/messages?sessionId=" + encodeURIComponent(sessionId) + (since ? "&since=" + encodeURIComponent(since) : "");
    fetch(url).then(function(r){ return r.json(); }).then(function(j){
      (j && j.data || []).forEach(render);
    }).catch(function(){});
  }

  // Live stream (SSE) — instant agent replies with no client library. Native
  // EventSource; the poll above stays as a fallback if the stream can't open.
  function startStream(){
    if (es || typeof EventSource === "undefined") return;
    try {
      es = new EventSource(base + "/stream?sessionId=" + encodeURIComponent(sessionId));
      es.onmessage = function(e){ try { render(JSON.parse(e.data)); } catch(_){} };
    } catch(_){ es = null; }
  }

  form.addEventListener("submit", function(e){
    e.preventDefault();
    var text = input.value.trim(); if (!text) return;
    input.value = ""; bubble("visitor", text);
    fetch(base + "/message", {method:"POST",headers:{"Content-Type":"application/json"},
      body: JSON.stringify({ sessionId: sessionId, text: text })}).catch(function(){});
  });

  btn.addEventListener("click", function(){
    open = !open;
    panel.style.display = open ? "flex" : "none";
    if (open){ fetchMessages(); startStream(); if(!poll) poll = setInterval(fetchMessages, 10000); input.focus(); }
    else if (poll){ clearInterval(poll); poll = null; }
  });
})();`;
}
