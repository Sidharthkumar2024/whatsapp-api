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
  title: "Let's Chat!",
  greeting: "We are here to assist you.",
  color: "#2c6b46",
  position: "right",
};

export function normalizeWidgetOptions(
  opts: WebchatWidgetOptions = {},
): Required<WebchatWidgetOptions> {
  let color = DEFAULTS.color;
  if (typeof opts.color === "string" && /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(opts.color)) {
    let hex = opts.color.slice(1);
    if (hex.length <= 4) hex = [...hex].map((digit) => digit + digit).join("");
    const alpha = hex.length === 8 ? parseInt(hex.slice(6), 16) / 255 : 1;
    // Opaque colors keep contrast independent of the embedding website.
    color = `#${[0, 2, 4].map((offset) => Math.round(parseInt(hex.slice(offset, offset + 2), 16) * alpha + 255 * (1 - alpha)).toString(16).padStart(2, "0")).join("")}`;
  }
  return {
    title: (opts.title?.trim() || DEFAULTS.title).slice(0, 60),
    greeting: (opts.greeting ?? DEFAULTS.greeting).slice(0, 200),
    color,
    position: opts.position === "left" ? "left" : "right",
  };
}

export function widgetForeground(color: string): "#ffffff" | "#000000" {
  const rgb = [1, 3, 5].map((offset) => parseInt(color.slice(offset, offset + 2), 16) / 255);
  const linear = rgb.map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  // Compare the actual two foregrounds, rather than a brightness heuristic.
  const whiteContrast = 1.05 / (luminance + 0.05);
  const darkContrast = (luminance + 0.05) / 0.05;
  return whiteContrast >= darkContrast ? "#ffffff" : "#000000";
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
  const CFG = JSON.stringify({ tenantId, ...cfg, foreground: widgetForeground(cfg.color) });

  return `(function(){
  var CFG = ${CFG};
  var script = document.currentScript;
  var preview = script && script.hasAttribute("data-nx-webchat-preview");
  // Derive the API origin from this script's own src.
  var api = (function(){ try { return new URL(script.src).origin; } catch(e){ return ""; } })();
  var base = api + "/api/v1/public/webchat/" + encodeURIComponent(CFG.tenantId);

  // Stable per-visitor session id.
  var KEY = "nxwebchat:" + CFG.tenantId;
  var sessionId = null;
  if (!preview) {
    try { sessionId = localStorage.getItem(KEY); } catch(_){}
    if (typeof sessionId !== "string" || sessionId.length < 6 || sessionId.length > 120) sessionId = null;
    if (!sessionId) {
      sessionId = "s_" + (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
      try { localStorage.setItem(KEY, sessionId); } catch(_){}
    }
  }

  var connected = false, visitorName = "", connectRequestId = null;
  var open = false, since = null, seen = {}, rendered = {}, poll = null, es = null, choiceEpoch = 0;

  var btn = document.createElement("button");
  btn.type = "button";
  var rearBubble = document.createElement("span");
  style(rearBubble, {position:"absolute",width:"30px",height:"26px",top:"12px",right:"10px",borderRadius:"50% 50% 4px 50%",background:CFG.color,opacity:".8"});
  var liveBubble = document.createElement("span"); liveBubble.textContent = "LIVE";
  style(liveBubble, {position:"relative",display:"block",width:"38px",margin:"12px auto 0",padding:"10px 0",borderRadius:"50% 50% 50% 4px",background:CFG.color,color:"#fff",fontSize:"11px"});
  btn.appendChild(rearBubble); btn.appendChild(liveBubble);

  btn.setAttribute("aria-label", CFG.title);
  btn.setAttribute("aria-expanded", "false");
  btn.setAttribute("data-nx-webchat-launcher", "");
  style(btn, {position:"fixed",bottom:"max(20px, env(safe-area-inset-bottom))",zIndex:2147483000,width:"64px",height:"64px",
    borderRadius:"50%",border:"1px solid #64748b",cursor:"pointer",color:CFG.foreground,fontSize:"24px",
    boxShadow:"0 6px 20px rgba(0,0,0,.25)",background:"#fff"});
  btn.style[CFG.position] = "20px";

  var panel = document.createElement("div");
  panel.setAttribute("role", "region"); panel.setAttribute("aria-label", CFG.title + " conversation");
  style(panel, {position:"fixed",bottom:"calc(100px + env(safe-area-inset-bottom))",zIndex:2147483000,width:"380px",maxWidth:"calc(100vw - 32px)",
    height:"auto",maxHeight:"calc(100dvh - 124px)",display:"none",flexDirection:"column",background:"#fff",
    borderRadius:"20px",overflowY:"auto",boxShadow:"0 12px 40px rgba(0,0,0,.28)",
    color:"#0f172a",colorScheme:"light",fontFamily:"system-ui,-apple-system,Segoe UI,Roboto,sans-serif"});
  panel.style[CFG.position] = "20px";

  var head = document.createElement("div");
  var heading = document.createElement("span"); heading.textContent = CFG.title;
  style(head, {position:"relative",background:CFG.color,color:CFG.foreground,padding:"30px 50px 22px 24px",fontWeight:"700",fontSize:"26px",textAlign:"left"});
  var close = document.createElement("button"); close.type = "button"; close.textContent = "×"; close.setAttribute("aria-label", "Close chat");
  style(close, {position:"absolute",right:"12px",top:"10px",width:"36px",height:"36px",border:"none",background:"transparent",color:CFG.foreground,fontSize:"28px",cursor:"pointer"});
  head.appendChild(heading); head.appendChild(close);
  var welcome = document.createElement("p"); welcome.textContent = CFG.greeting;
  style(welcome, {margin:"0",padding:"24px",color:"#435247",fontSize:"18px",textAlign:"left",lineHeight:"1.5"});
  var intro = document.createElement("form");
  style(intro, {padding:"4px 24px 24px",display:"flex",flexDirection:"column",gap:"18px"});
  function field(label, placeholder, type, autocomplete){
    var wrap = document.createElement("label"); wrap.textContent = label;
    style(wrap, {display:"flex",flexDirection:"column",gap:"10px",fontSize:"16px",color:"#333"});
    var el = document.createElement("input"); el.type = type; el.placeholder = placeholder; el.required = true; el.autocomplete = autocomplete; el.maxLength = type === "tel" ? 24 : 120;
    style(el, {boxSizing:"border-box",width:"100%",minHeight:"52px",border:"1px solid transparent",borderRadius:"12px",padding:"14px 18px",background:"#f7f7f7",color:"#262626",fontSize:"16px"});
    wrap.appendChild(el); intro.appendChild(wrap); return el;
  }
  var nameField = field("Name:", "Enter your name", "text", "name");
  var phoneField = field("Phone:", "Enter your phone number", "tel", "tel");
  var connect = document.createElement("button"); connect.type = "submit"; connect.textContent = "Connect";
  style(connect, {minHeight:"52px",border:"none",borderRadius:"8px",fontSize:"18px",fontWeight:"750"});
  var error = document.createElement("p"); error.setAttribute("role", "status"); style(error, {margin:"0",fontSize:"13px",color:"#b91c1c"});
  intro.appendChild(connect); intro.appendChild(error);
  function validDetails(){ var digits = phoneField.value.replace(/[^0-9]/g, ""); return nameField.value.trim().length > 0 && /^[+()0-9 .-]+$/.test(phoneField.value.trim()) && digits.length >= 7 && digits.length <= 15; }
  function updateConnect(){ connect.disabled = !validDetails(); connect.style.background = connect.disabled ? "#e2e2e2" : CFG.color; connect.style.color = connect.disabled ? "#a3a3a3" : "#fff"; connect.style.cursor = connect.disabled ? "not-allowed" : "pointer"; }
  nameField.addEventListener("input", updateConnect); phoneField.addEventListener("input", updateConnect); updateConnect();

  var log = document.createElement("div");
  log.setAttribute("role", "log"); log.setAttribute("aria-label", "Conversation messages");
  style(log, {flex:"1",overflowY:"auto",padding:"12px",background:"#f8fafc",fontSize:"14px"});

  var form = document.createElement("form");
  style(form, {display:"flex",borderTop:"1px solid #e2e8f0",background:"#fff"});
  var input = document.createElement("input");
  input.type = "text"; input.placeholder = "Type a message…"; input.required = true;
  input.maxLength = 4096; input.setAttribute("aria-label", "Message");
  style(input, {flex:"1",minWidth:"0",border:"none",padding:"12px",fontSize:"14px",background:"#fff",color:"#0f172a",colorScheme:"light"});
  var send = document.createElement("button");
  send.type = "submit"; send.textContent = "Send";
  style(send, {border:"none",background:CFG.color,color:CFG.foreground,padding:"0 16px",cursor:"pointer",fontWeight:"600"});
  form.appendChild(input); form.appendChild(send);
  if (preview) {
    input.disabled = true;
    input.placeholder = "Preview only";
    send.disabled = true;
  }
  log.style.display = "none"; form.style.display = "none";
  panel.appendChild(head); panel.appendChild(welcome); panel.appendChild(intro); panel.appendChild(log); panel.appendChild(form);
  var resume = document.createElement("button"); resume.type = "button"; resume.textContent = "Continue your conversation →";
  style(resume, {display:"none",margin:"0 24px 24px",padding:"18px",border:"1px solid #dce7dc",borderRadius:"12px",background:"#f4f8f1",color:"#244b32",fontSize:"15px",textAlign:"left",cursor:"pointer"});
  var navigation = document.createElement("div"); navigation.setAttribute("aria-label", "Chat navigation");
  style(navigation, {display:"flex",gap:"8px",padding:"12px",borderTop:"1px solid #e5ebe3",background:"#fff"});
  function nav(label){var b=document.createElement("button");b.type="button";b.textContent=label;style(b,{flex:"1",minHeight:"44px",border:"none",borderRadius:"10px",background:"#f1f6ee",color:"#31553b",cursor:"pointer",fontSize:"13px"});navigation.appendChild(b);return b;}
  var homeTab=nav("Home"), messagesTab=nav("Messages");
  homeTab.setAttribute("aria-pressed","true"); messagesTab.setAttribute("aria-pressed","false");
  function showMessages(){homeTab.setAttribute("aria-pressed","false");messagesTab.setAttribute("aria-pressed","true");if(!connected){intro.style.display="flex";nameField.focus();return;}panel.style.height="480px";welcome.style.display="none";intro.style.display="none";resume.style.display="none";log.style.display="block";form.style.display="flex";input.focus();}
  homeTab.addEventListener("click",function(){panel.style.height="auto";homeTab.setAttribute("aria-pressed","true");messagesTab.setAttribute("aria-pressed","false");welcome.style.display="block";intro.style.display=connected?"none":"flex";resume.style.display=connected?"block":"none";log.style.display="none";form.style.display="none";});
  messagesTab.addEventListener("click",showMessages);resume.addEventListener("click",showMessages);
  panel.appendChild(resume);panel.appendChild(navigation);
  document.body.appendChild(btn); document.body.appendChild(panel);

  bubble("business", CFG.greeting);

  function style(el, o){ for (var k in o) el.style[k] = o[k]; }
  function bubble(from, text, mediaUrl){
    var mine = from === "visitor";
    if (mine) disableChoices();
    var b = document.createElement("div");
    style(b, {maxWidth:"78%",margin:"6px 0",padding:"8px 12px",borderRadius:"12px",
      whiteSpace:"pre-wrap",wordBreak:"break-word",
      background: mine ? CFG.color : "#fff", color: mine ? CFG.foreground : "#0f172a",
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
    return b;
  }

  function disableChoices(){
    choiceEpoch += 1;
    log.querySelectorAll("button[data-nx-choice]").forEach(function(button){ button.disabled = true; });
  }

  function postVisitor(text, replyId, clientMessageId, pending){
    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = controller ? setTimeout(function(){controller.abort();}, 8000) : null;
    return fetch(base + "/message", {method:"POST",headers:{"Content-Type":"application/json"},
      signal: controller ? controller.signal : undefined,
      body: JSON.stringify({sessionId:sessionId,name:visitorName || undefined,text:text,replyId:replyId,clientMessageId:clientMessageId})})
      .then(function(response){if (!response.ok) throw new Error("Message not confirmed"); return response.json();})
      .then(function(result){
        var id = result && result.data && result.data.messageId;
        if (typeof id !== "string" || !id) throw new Error("Message not confirmed");
        if (pending){
          if (rendered[id] && rendered[id] !== pending) pending.remove();
          else { pending.textContent = text; pending.removeAttribute("data-nx-webchat-pending"); rendered[id] = pending; }
        }
        seen[id] = 1;
      })
      .finally(function(){if (timer) clearTimeout(timer);});
  }

  function renderChoices(container, payload){
    if (!container || preview || !payload || payload.type !== "quick_replies" || !Array.isArray(payload.choices)) return;
    disableChoices();
    var selected = null, warning = null, promptEpoch = choiceEpoch;
    payload.choices.slice(0,3).forEach(function(choice){
      if (!choice || typeof choice.id !== "string" || !choice.id || choice.id.length > 256 || typeof choice.title !== "string" || !choice.title || choice.title.length > 20) return;
      var button = document.createElement("button");
      var requestId = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : null;
      var pending = null;
      button.type = "button"; button.textContent = choice.title; button.setAttribute("data-nx-choice", "");
      style(button, {display:"block",width:"100%",padding:"8px",marginTop:"6px",border:"1px solid #64748b",borderRadius:"8px",background:"#fff",color:"#0f172a",cursor:"pointer"});
      button.disabled = !requestId;
      button.addEventListener("click", function(){
        if (button.disabled || promptEpoch !== choiceEpoch || selected && selected !== button) return;
        selected = button; disableChoices();
        pending = bubble("visitor", "Sending selection…"); pending.setAttribute("data-nx-webchat-pending", "");
        promptEpoch = choiceEpoch;
        var requestEpoch = promptEpoch;
        postVisitor(choice.title, choice.id, requestId, pending).then(function(){
          pending = null;
          if (warning) warning.remove();
          button.textContent = choice.title;
        }).catch(function(){
          if (pending){pending.remove(); pending = null;}
          if (requestEpoch !== choiceEpoch) {
            var notice = bubble("business", "Selection could not be confirmed. Please check the chat before trying again."); notice.setAttribute("role", "alert"); notice.style.color = "#b91c1c";
            return;
          }
          if (!warning){warning = document.createElement("p"); warning.setAttribute("role","alert"); style(warning,{color:"#b91c1c",background:"#fff",padding:"6px",fontSize:"12px"}); container.appendChild(warning);}
          warning.textContent = "Selection could not be confirmed. Retry the same choice.";
          button.textContent = "Retry: " + choice.title;
          button.disabled = false;
        });
      });
      container.appendChild(button);
    });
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
    var cursorAt = m.cursorAt || m.at;
    if (cursorAt && (!since || cursorAt > since)) since = cursorAt;
    if (!m.id || seen[m.id]) return;
    seen[m.id] = 1;
    hideTyping();
    var entry = bubble(m.from, m.text, m.mediaUrl);
    rendered[m.id] = entry;
    if (m.from === "business" && m.payload) renderChoices(entry, m.payload);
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
    if (preview) return;
    var text = input.value.trim(); if (!text) return;
    input.value = "";
    var pending = bubble("visitor", "Sending message…"); pending.setAttribute("data-nx-webchat-pending", "");
    postVisitor(text, undefined, typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : undefined, pending)
      .catch(function(){pending.remove(); if (!input.value) input.value = text; var notice = bubble("business", "Your message could not be confirmed. Please check the chat before trying again."); notice.setAttribute("role","alert"); notice.style.color = "#b91c1c";});
  });

  function stopLive(){
    if (poll){ clearInterval(poll); poll = null; }
    if (es){ es.close(); es = null; }
    hideTyping();
  }
  function startLive(){
    if (preview || !connected || !open || document.hidden) return;
    fetchMessages(); startStream(); if (!poll) poll = setInterval(fetchMessages, 10000);
  }
  function setOpen(value){
    open = value;
    panel.style.display = open ? "flex" : "none";
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (open){ startLive(); (connected ? input : nameField).focus(); }
    else { stopLive(); btn.focus(); }
  }
  intro.addEventListener("submit", function(e){
    e.preventDefault(); if(!validDetails() || connect.disabled) return;
    visitorName = nameField.value.trim(); connect.disabled = true; connect.textContent = "Connecting…"; error.textContent = "";
    if (!connectRequestId) connectRequestId = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : undefined;
    var request = preview ? Promise.resolve() : postVisitor("Live chat enquiry — " + visitorName + " | Phone: " + phoneField.value.trim(), undefined, connectRequestId);
    request.then(function(){ connected = true; intro.style.display = "none"; welcome.style.display = "none"; panel.style.height = "480px"; log.style.display = "block"; form.style.display = "flex"; if(open){ showMessages(); startLive(); (preview ? close : input).focus(); } })
      .catch(function(){ error.textContent = "Unable to connect. Please try again."; })
      .finally(function(){ connect.textContent = "Connect"; updateConnect(); });
  });
  btn.addEventListener("click", function(){ setOpen(!open); });
  close.addEventListener("click", function(){ setOpen(false); });
  panel.addEventListener("keydown", function(event){ if (event.key === "Escape"){ event.preventDefault(); setOpen(false); } });
  window.addEventListener("pagehide", stopLive);
  window.addEventListener("pageshow", function(){ if (open) startLive(); });
  document.addEventListener("visibilitychange", function(){ if (document.hidden) stopLive(); else if (open) startLive(); });
})();`;
}
