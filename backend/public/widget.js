/* Storefront chat widget, v2. Embed once, before </body>:
     <script src="https://YOUR-API/api/public/widget.js" data-key="cb_..." defer></script>

   On product pages it reads the open product by itself (Shopify's /products/<handle>.js plus the
   selected variant from the URL or the product form), shows that product's pre-questions and tap tags for its
   approved videos/images (shown only when tapped), and sends the selection with every question.
   Each product has its own conversation, kept in localStorage per chatbot + product handle.

   Page API (optional):
     window.AIChat.open()             open the chat
     window.AIChat.ask("question")    open and send a question
     window.AIChat.close()
     window.AIChat.setProduct({...})  override the detected product: { handle, title, image, price, variant, options, available }
   Any element with data-ai-chat-open opens the chat on click. The window fires "ai-chat:ready" once loaded. */
(function () {
  "use strict";
  var script = document.currentScript;
  if (!script || window.__aiChatLoaded) return;
  window.__aiChatLoaded = true;

  var KEY = script.getAttribute("data-key");
  var ORIGIN = new URL(script.src).origin;
  var API = ORIGIN + "/api/public";
  var VERSION = 2;

  // ---------- storage ----------
  function lsGet(k) { try { return localStorage.getItem("aichat_" + k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem("aichat_" + k, v); } catch (e) {} }

  // "wait" = first visit, the chat has not opened by itself yet; "1" = done. Earlier visitors have neither.
  if (!lsGet("visitor")) lsSet("auto", "wait");
  var visitor = lsGet("visitor") || Math.random().toString(36).slice(2) + Date.now().toString(36);
  lsSet("visitor", visitor);
  // Conversations, one per product ("p:<handle>"; "general" off product pages): { key: { id, log, t } }.
  var THREADS = "threads_" + KEY, MAX_THREADS = 20, THREAD_TTL = 30 * 864e5;
  var threadKey = null; // the conversation on screen
  var convo;            // its server conversation id
  function loadThreads() { try { return JSON.parse(lsGet(THREADS) || "{}") || {}; } catch (e) { return {}; } }
  function getThread(key) {
    var th = loadThreads()[key];
    return th && Date.now() - (th.t || 0) < THREAD_TTL ? th : { id: undefined, log: [] };
  }
  // A product chat starts fresh on a new visit once its pre-order was sent, or after 30 minutes away.
  // Noor's memory of the shopper stays; only the conversation on screen is new.
  var FRESH_AFTER = 30 * 6e4;
  function isFinished(th) { return !!th.done || (th.log && th.log.length && Date.now() - (th.t || 0) > FRESH_AFTER); }
  function dropThread(key) {
    var all = loadThreads();
    delete all[key];
    lsSet(THREADS, JSON.stringify(all));
  }
  function saveThread(key, th) {
    var all = loadThreads();
    th.t = Date.now();
    all[key] = th;
    var keep = Object.keys(all)
      .filter(function (k) { return Date.now() - (all[k].t || 0) < THREAD_TTL; })
      .sort(function (a, b) { return all[b].t - all[a].t; })
      .slice(0, MAX_THREADS);
    var next = {};
    keep.forEach(function (k) { next[k] = all[k]; });
    lsSet(THREADS, JSON.stringify(next));
  }
  /** Saves a message to a product's conversation (it may no longer be the one on screen). */
  function pushLog(key, m, id) {
    var th = getThread(key);
    if (id) th.id = id;
    th.log = (th.log || []).concat([m]).slice(-30);
    if ((m.cards || []).some(function (c) { return c.type === "preorder" && c.status !== "DRAFT"; })) th.done = true;
    saveThread(key, th);
    if (key === threadKey && id) convo = id;
  }
  var reactions = {};
  try { reactions = JSON.parse(lsGet("reactions") || "{}"); } catch (e) { reactions = {}; }

  // ---------- copy ----------
  var T = {
    en: {
      open: "Open chat", close: "Close chat", send: "Send", message: "Message", switchLang: "العربية",
      switchLabel: "Switch to Arabic", thinking: "Typing", error: "Sorry, something went wrong. Please try again.",
      helpful: "Helpful", notHelpful: "Not helpful", play: "Play", back: "Back to chat", react: "How was this video?",
      reactImage: "How was this image?", viewing: "You're viewing", suggested: "Popular questions",
      love: "Love it", like: "Helpful", meh: "Okay", dislike: "Not helpful", soldOut: "Sold out", view: "View",
      voice: "Ask by voice", stopVoice: "Stop recording and send", recording: "Recording. Press the microphone again to send, or Escape to cancel.",
      transcribing: "Turning your voice into text", voiceCancelled: "Recording cancelled", micBlocked: "Microphone access is blocked. Allow it in your browser settings to ask by voice.",
      noSpeech: "Sorry, I couldn't hear that. Please try again or type your question.",
      tagVideo: "How to wear video", tagImages: "Images", see: "See more",
      replyVideo: "Here's how to wear {p}. Tap to play.", replyImages: "Here are images of {p}. Tap to enlarge.",
      thisProduct: "this piece",
      aiPreview: "AI preview", makingPreview: "Making your preview…", noPreview: "Sorry, I couldn't make a good enough preview this time. Our team has your request.",
      readAloud: "Read replies aloud", biggerText: "Bigger text", preorder: "Pre-order", draft: "Check and confirm",
      confirmed: "Confirmed", forWhom: "For", needs: "Needs", changes: "Made for them", size: "Size", deliver: "Deliver to",
      confirm: "Send request", change: "Change something", changeMsg: "I'd like to change something in the summary.",
      onRequest: "Price on request", price: "Price", measure: "Measurements",
      quick: ["For my mother", "For my father", "For myself", "For someone I care for"],
      sendRequest: "Send request", requested: "Request sent", notOrder: "Not a final order yet: our team confirms it with you first",
    },
    ar: {
      open: "افتح المحادثة", close: "أغلق المحادثة", send: "إرسال", message: "رسالة", switchLang: "English",
      switchLabel: "التبديل إلى الإنجليزية", thinking: "يكتب", error: "عذراً، حدث خطأ. يرجى المحاولة مرة أخرى.",
      helpful: "مفيد", notHelpful: "غير مفيد", play: "تشغيل", back: "العودة إلى المحادثة", react: "ما رأيك في هذا الفيديو؟",
      reactImage: "ما رأيك في هذه الصورة؟", viewing: "تشاهد الآن", suggested: "أسئلة شائعة",
      love: "أعجبني جداً", like: "مفيد", meh: "مقبول", dislike: "غير مفيد", soldOut: "نفدت الكمية", view: "عرض",
      voice: "اسأل بالصوت", stopVoice: "أوقف التسجيل وأرسل", recording: "جارٍ التسجيل. اضغط على الميكروفون مرة أخرى للإرسال، أو Escape للإلغاء.",
      transcribing: "جارٍ تحويل صوتك إلى نص", voiceCancelled: "تم إلغاء التسجيل", micBlocked: "الوصول إلى الميكروفون محظور. اسمح به من إعدادات المتصفح للسؤال بالصوت.",
      noSpeech: "عذراً، لم أتمكن من سماع ذلك. يرجى المحاولة مرة أخرى أو كتابة سؤالك.",
      tagVideo: "فيديو طريقة الارتداء", tagImages: "الصور", see: "شاهد المزيد",
      replyVideo: "إليك طريقة ارتداء {p}. اضغط للتشغيل.", replyImages: "إليك صور {p}. اضغط للتكبير.",
      thisProduct: "هذه القطعة",
      aiPreview: "معاينة بالذكاء الاصطناعي", makingPreview: "جارٍ تجهيز المعاينة…", noPreview: "عذراً، لم أتمكن من تجهيز معاينة جيدة هذه المرة. وصل طلبك إلى فريقنا.",
      readAloud: "قراءة الردود بصوت عالٍ", biggerText: "نص أكبر", preorder: "طلب مسبق", draft: "راجع وأكّد",
      confirmed: "تم التأكيد", forWhom: "لـ", needs: "الاحتياجات", changes: "مصمم خصيصاً", size: "المقاس", deliver: "التوصيل إلى",
      confirm: "إرسال الطلب", change: "تعديل شيء", changeMsg: "أريد تعديل شيء في الملخص.",
      onRequest: "السعر عند الطلب", price: "السعر", measure: "المقاسات",
      quick: ["لوالدتي", "لوالدي", "لنفسي", "لشخص أعتني به"],
      sendRequest: "إرسال الطلب", requested: "تم إرسال الطلب", notOrder: "ليس طلباً نهائياً بعد: يؤكده فريقنا معك أولاً",
    },
  };
  var EMOJI = [["love", "❤️"], ["like", "👍"], ["meh", "😐"], ["dislike", "👎"]];

  // ---------- state ----------
  var cfg = null, design = null, root = null, ui = {};
  var lang = lsGet("lang") || ((document.documentElement.lang || "").slice(0, 2) === "ar" ? "ar" : "en");
  var product = null;      // { handle, title, image, price, variant, options, available }
  var productData = null;  // { product, questions, media } from the API, for product.handle
  var override = null;     // set by AIChat.setProduct
  var shopJson = {};       // handle -> Shopify product JSON
  var busy = false, isOpen = false, pendingOpen = null, lastFocus = null;
  var speakOn = lsGet("speak") === "1", bigText = lsGet("big") === "1";

  function t(k) { return (T[lang] || T.en)[k]; }
  function d(k) { // design copy with Arabic override
    if (lang === "ar" && design[k + "Ar"]) return design[k + "Ar"];
    return design[k];
  }

  // ---------- product detection ----------
  function handleFromUrl() {
    var attr = script.getAttribute("data-product");
    if (attr) return attr;
    var m = location.pathname.match(/\/products\/([^/?#]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  }

  function money(cents) {
    if (cents == null) return "";
    var cur = (window.Shopify && Shopify.currency && Shopify.currency.active) || "";
    var v = Number(cents) / 100;
    try {
      if (cur) return new Intl.NumberFormat(document.documentElement.lang || undefined, { style: "currency", currency: cur }).format(v);
    } catch (e) {}
    return v.toFixed(2);
  }

  function selectedVariantId() {
    var p = new URLSearchParams(location.search).get("variant");
    if (p) return p;
    var forms = document.querySelectorAll('form[action*="/cart/add"]');
    for (var i = 0; i < forms.length; i++) {
      var f = forms[i];
      if (f.closest && f.closest("[data-ai-chat-ignore]")) continue;
      var input = f.querySelector('[name="id"]');
      if (input && input.value) return input.value;
    }
    return null;
  }

  function imgUrl(src, w) {
    if (!src) return null;
    if (src.indexOf("//") === 0) src = "https:" + src;
    return src + (src.indexOf("?") > -1 ? "&" : "?") + "width=" + (w || 160);
  }

  function detectProduct() {
    if (override) return Promise.resolve(override);
    var handle = handleFromUrl();
    if (!handle) return Promise.resolve(null);
    var load = shopJson[handle]
      ? Promise.resolve(shopJson[handle])
      : fetch(((window.Shopify && Shopify.routes && Shopify.routes.root) || "/") + "products/" + encodeURIComponent(handle) + ".js", {
          headers: { Accept: "application/json" },
        })
          .then(function (r) { return r.ok ? r.json() : null; })
          .catch(function () { return null; })
          .then(function (j) { if (j) shopJson[handle] = j; return j; });
    return load.then(function (p) {
      if (!p) return { handle: handle };
      var vid = selectedVariantId();
      var v = null;
      for (var i = 0; i < p.variants.length; i++) if (String(p.variants[i].id) === String(vid)) v = p.variants[i];
      v = v || p.variants.filter(function (x) { return x.available; })[0] || p.variants[0];
      var options = {};
      var names = (p.options || []).map(function (o) { return typeof o === "string" ? o : o.name; });
      if (v && !(p.variants.length === 1 && v.title === "Default Title")) {
        names.forEach(function (n, i) { if (v["option" + (i + 1)]) options[n] = v["option" + (i + 1)]; });
      }
      var image = (v && v.featured_image && v.featured_image.src) || p.featured_image;
      return {
        handle: handle,
        title: p.title,
        image: imgUrl(image, 160),
        price: money(v ? v.price : p.price),
        variant: v && v.title !== "Default Title" ? v.title : "",
        options: options,
        available: v ? !!v.available : !!p.available,
      };
    });
  }

  var refreshTimer = null;
  function refreshProduct() {
    if (!root) return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(function () {
      detectProduct().then(function (p) {
        var handleChanged = (p && p.handle) !== (product && product.handle);
        product = p;
        switchThread(p && p.handle ? "p:" + p.handle : "general");
        if (handleChanged) loadProductData();
        renderProduct();
      });
    }, 120);
  }

  /** Shows the conversation for this product (empty if it has none yet). */
  function switchThread(key) {
    if (key === threadKey || !ui.thread) return;
    if (ui.vw.classList.contains("open")) closeViewer();
    threadKey = key;
    var th = getThread(key);
    if (isFinished(th)) { dropThread(key); th = { id: undefined, log: [] }; }
    convo = th.id;
    ui.thread.textContent = "";
    (th.log || []).forEach(function (m) { addMessage(m); });
    scrollDown();
  }

  function loadProductData() {
    productData = null;
    if (!product || !product.handle) { renderTags(); return renderIntro(); }
    var h = product.handle;
    fetch(API + "/chat/" + KEY + "/product/" + encodeURIComponent(h))
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; })
      .then(function (j) {
        if (!product || product.handle !== h) return;
        productData = j;
        renderIntro();
        renderTags();
        renderProduct();
      });
  }

  // Watch variant changes: URL updates, form inputs, history navigation.
  ["pushState", "replaceState"].forEach(function (m) {
    var orig = window.history[m];
    if (!orig) return;
    window.history[m] = function () {
      var r = orig.apply(this, arguments);
      refreshProduct();
      return r;
    };
  });
  window.addEventListener("popstate", refreshProduct);
  document.addEventListener("change", function (e) {
    var el = e.target;
    if (el && el.closest && (el.closest('form[action*="/cart/add"]') || el.closest("variant-picker, variant-selects, variant-radios, product-info"))) refreshProduct();
  }, true);
  window.addEventListener("ai-chat:product", function (e) {
    if (e && e.detail) window.AIChat.setProduct(e.detail);
  });

  // ---------- helpers ----------
  function el(tag, attrs, children) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      var v = attrs[k];
      if (v == null || v === false) continue;
      if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else if (k.indexOf("on") === 0) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : v);
    }
    (children || []).forEach(function (c) { if (c) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }

  var ICON = {
    chat: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>',
    close: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    send: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12l16-8-6 16-2.5-6.5z"/></svg>',
    mic: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>',
    stop: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
    play: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>',
    back: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
    up: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 11v9H4v-9zM7 11l4-8c1.7 0 2.5 1 2.2 2.7L12.6 9H19a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.8 20H7"/></svg>',
    down: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 13V4h3v9zM17 13l-4 8c-1.7 0-2.5-1-2.2-2.7l.6-3.3H5a2 2 0 0 1-2-2.3l1.2-7A2 2 0 0 1 6.2 4H17"/></svg>',
  };
  ICON.speaker = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
  ICON.text = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 18l5-12 5 12M4.7 14h6.6M16 18l3-7.5 3 7.5M17 15.5h4"/></svg>';
  ICON.check = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  // Noor's orb: a dotted sphere.
  ICON.orb = (function () {
    var dots = "";
    for (var i = 0; i < 90; i++) {
      var y = 1 - (i / 89) * 2, r = Math.sqrt(1 - y * y), th = i * 2.39996;
      var x = Math.cos(th) * r, z = Math.sin(th) * r;
      if (z < -0.15) continue;
      dots += '<circle cx="' + (12 + x * 8.6).toFixed(2) + '" cy="' + (12 + y * 8.6).toFixed(2) + '" r="' + (0.35 + z * 0.35).toFixed(2) + '" opacity="' + (0.45 + z * 0.55).toFixed(2) + '"/>';
    }
    return '<svg viewBox="0 0 24 24" width="30" height="30" fill="#fff" aria-hidden="true">' + dots + "</svg>";
  })();
  function icon(name) { var s = el("span", { class: "ic" }); s.innerHTML = ICON[name]; return s; }

  /** Safe rich text: links for URLs, **bold**, line breaks. Never uses innerHTML for content. */
  function richText(text) {
    var frag = document.createDocumentFragment();
    String(text).split(/(\*\*[^*]+\*\*|https?:\/\/[^\s)]+)/g).forEach(function (part) {
      if (!part) return;
      if (/^\*\*[^*]+\*\*$/.test(part)) frag.appendChild(el("strong", { text: part.slice(2, -2) }));
      else if (/^https?:\/\//.test(part)) {
        var tail = (part.match(/[.,;:!?]+$/) || [""])[0];
        var url = tail ? part.slice(0, -tail.length) : part;
        var a = el("a", { href: url, text: url.replace(/^https?:\/\/(www\.)?/, "") });
        try { if (new URL(url).host !== location.host) { a.target = "_blank"; a.rel = "noopener"; } } catch (e) {}
        frag.appendChild(a);
        if (tail) frag.appendChild(document.createTextNode(tail));
      } else frag.appendChild(document.createTextNode(part));
    });
    return frag;
  }

  function contrast(hex) {
    var n = parseInt(hex.slice(1), 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6 ? "#1d1b19" : "#ffffff";
  }

  function mediaUrl(u) { return /^https?:/.test(u) ? u : ORIGIN + u; }

  // ---------- network ----------
  function post(path, body) {
    return fetch(API + "/chat/" + KEY + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || "Request failed");
        return j;
      });
    });
  }

  function react(target, id, reaction, row) {
    var k = target + ":" + id;
    var next = reactions[k] === reaction ? null : reaction;
    if (next) reactions[k] = next; else delete reactions[k];
    lsSet("reactions", JSON.stringify(reactions));
    row.querySelectorAll("button[data-r]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-r") === next)); });
    var body = { visitorId: visitor, reaction: next };
    body[target === "asset" ? "assetId" : "messageId"] = id;
    post("/feedback", body).catch(function () {});
  }

  // ---------- styles ----------
  function css() {
    var c = cfg.color || "#8C4A2F";
    var on = contrast(c);
    var font = design.font === "serif" ? "var(--font-heading--family, Georgia, 'Times New Roman', serif)"
      : design.font === "sans" ? "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" : "inherit";
    var r = design.radius;
    var side = design.position === "left" ? "left" : "right";
    return [
      ":host{all:initial}",
      "*{box-sizing:border-box}",
      ".w{--a:" + c + ";--on:" + on + ";--bg:" + design.background + ";--sf:" + design.surface + ";--tx:" + design.text + ";--r:" + r + "px;",
      "position:fixed;" + side + ":20px;bottom:20px;z-index:2147483000;font-family:" + font + ";color:var(--tx);font-size:15px;line-height:1.5;-webkit-font-smoothing:antialiased}",
      ".ic{display:inline-flex;line-height:0}",
      "button{font:inherit;color:inherit;cursor:pointer}",
      "button:focus-visible,a:focus-visible,input:focus-visible{outline:2px solid var(--a);outline-offset:2px}",
      ".fab{display:flex;align-items:center;gap:8px;min-height:52px;padding:0 20px;border:0;border-radius:999px;background:var(--a);color:var(--on);box-shadow:0 8px 24px rgba(0,0,0,.18);font-size:14px;letter-spacing:.08em;text-transform:uppercase;transition:transform .2s}",
      ".fab:hover{transform:translateY(-2px)}",
      ".fab.icon{width:56px;height:56px;padding:0;justify-content:center}",
      ".fab[hidden]{display:none}",
      ".fab.orb{width:62px;height:62px;padding:0;justify-content:center;background:radial-gradient(circle at 35% 30%,#3a3340,#121014 70%);color:#fff;box-shadow:0 0 0 1px rgba(255,255,255,.08),0 10px 28px rgba(0,0,0,.28),0 0 28px 6px rgba(181,64,106,.28),0 0 46px 10px rgba(120,150,255,.14)}",
      ".fab.orb .ic{animation:spin 18s linear infinite}",
      ".lg{flex:none;width:36px;height:36px;border-radius:50%;background:#fff;display:grid;place-items:center;overflow:hidden;box-shadow:0 0 0 1px rgba(0,0,0,.06)}",
      ".lg img{width:78%;height:78%;object-fit:contain;display:block}",
      ".lg.fl{width:44px;height:44px}",
      ".fab.orb .lg.fl{width:46px;height:46px}",
      "@keyframes spin{to{transform:rotate(360deg)}}",
      ".hb{border:0;background:transparent;color:inherit;width:36px;height:36px;border-radius:50%;display:grid;place-items:center;opacity:.7}",
      ".hb:hover{background:rgba(255,255,255,.15);opacity:1}",
      ".hb[aria-pressed=true]{opacity:1;background:rgba(255,255,255,.22)}",
      ".w.big{font-size:18px}.w.big input{font-size:18px}.w.big .chip{font-size:16px}",
      ".steps{display:flex;flex-direction:column;gap:2px;font-size:12.5px;opacity:.7;align-self:flex-start;margin-bottom:-4px}",
      ".steps div{display:flex;gap:6px;align-items:center}",
      ".steps .ic{color:#2e7d4f}",
      ".po{align-self:stretch;flex-shrink:0;border:1px solid rgba(0,0,0,.1);border-radius:var(--r);background:var(--sf);padding:14px 16px;font-size:14px}",
      ".po h3{margin:0 0 2px;font-size:16px;font-family:inherit}",
      ".po .k{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--a);font-weight:600}",
      ".po.ok .k{color:#2e7d4f}",
      ".po dl{margin:10px 0 0;display:grid;grid-template-columns:auto 1fr;gap:4px 12px}",
      ".po dt{opacity:.6}.po dd{margin:0}",
      ".po ul{margin:0;padding-inline-start:18px}",
      ".po .bt{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}",
      ".po .bt button{flex:1;min-height:44px;border-radius:999px;padding:0 14px;font-size:14px}",
      ".po .yes{border:0;background:var(--a);color:var(--on)}",
      ".po .no{border:1px solid var(--a);background:transparent;color:var(--a)}",
      ".po button:disabled{opacity:.5;cursor:default}",
      ".box{position:absolute;" + side + ":0;bottom:68px;width:" + design.width + "px;max-width:calc(100vw - 40px);height:min(640px,calc(100vh - 110px));background:var(--bg);border-radius:var(--r);box-shadow:0 18px 50px rgba(0,0,0,.22);display:none;flex-direction:column;overflow:hidden;border:1px solid rgba(0,0,0,.06)}",
      ".w.nofab .box{bottom:0}",
      ".box.open{display:flex;animation:pop .22s ease-out}",
      "@keyframes pop{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}",
      ".hd{display:flex;align-items:center;gap:10px;padding:14px 14px 12px 18px;background:var(--a);color:var(--on)}",
      ".hd h2{margin:0;font-size:17px;font-weight:600;letter-spacing:.01em;font-family:inherit}",
      ".hd p{margin:0;font-size:12px;opacity:.85}",
      ".hd .t{flex:1;min-width:0}",
      ".lang{border:1px solid currentColor;border-radius:999px;background:transparent;color:inherit;padding:4px 12px;min-height:32px;font-size:13px}",
      ".x{border:0;background:transparent;color:inherit;width:40px;height:40px;border-radius:50%;display:grid;place-items:center}",
      ".x:hover{background:rgba(255,255,255,.15)}",
      ".pd{display:flex;gap:12px;align-items:center;padding:12px 16px;background:var(--sf);border-bottom:1px solid rgba(0,0,0,.07)}",
      ".pd[hidden]{display:none}",
      ".pd img{width:52px;height:64px;object-fit:cover;border-radius:calc(var(--r)/2);background:#eee;flex:0 0 auto}",
      ".pd .k{font-size:11px;letter-spacing:.12em;text-transform:uppercase;opacity:.6}",
      ".pd .n{font-weight:600;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".pd .m{font-size:13px;opacity:.8}",
      ".pd .m b{font-weight:600;color:var(--a)}",
      ".pd .i{min-width:0;flex:1}",
      ".log{flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:10px}",
      ".msg,.row,.chips,.fb,.sec{flex-shrink:0}",
      ".msg{max-width:86%;padding:10px 14px;border-radius:var(--r);white-space:pre-wrap;word-wrap:break-word}",
      ".msg a{color:inherit;text-decoration:underline}",
      ".a{background:var(--sf);border:1px solid rgba(0,0,0,.07);border-end-start-radius:4px;align-self:flex-start}",
      ".u{background:var(--a);color:var(--on);border-end-end-radius:4px;align-self:flex-end}",
      ".fb{display:flex;gap:4px;margin:-4px 0 2px;align-self:flex-start}",
      ".fb button{border:1px solid rgba(0,0,0,.1);background:var(--sf);border-radius:999px;width:34px;height:30px;display:grid;place-items:center;opacity:.65}",
      ".fb button:hover,.fb button[aria-pressed=true]{opacity:1;border-color:var(--a);color:var(--a)}",
      ".sec{font-size:11px;letter-spacing:.14em;text-transform:uppercase;opacity:.6;margin:6px 0 -2px}",
      ".chips{display:flex;flex-wrap:wrap;gap:8px}",
      ".chip{border:1px solid var(--a);color:var(--a);background:transparent;border-radius:999px;padding:8px 14px;min-height:40px;font-size:14px;text-align:start;transition:background .15s,color .15s}",
      ".chip:hover{background:var(--a);color:var(--on)}",
      ".row{display:flex;gap:10px;overflow-x:auto;padding-bottom:4px;scroll-snap-type:x mandatory}",
      ".card{flex:0 0 136px;scroll-snap-align:start;border:1px solid rgba(0,0,0,.08);border-radius:var(--r);background:var(--sf);overflow:hidden;text-decoration:none;color:inherit;padding:0;text-align:start;display:block}",
      ".card .th{position:relative;height:170px;background:#e9e4dc}",
      ".card img,.card video{width:100%;height:100%;object-fit:cover;display:block}",
      ".card .pl{position:absolute;inset:0;display:grid;place-items:center}",
      ".card .pl span{width:46px;height:46px;border-radius:50%;background:rgba(255,255,255,.92);color:var(--a);display:grid;place-items:center;box-shadow:0 4px 14px rgba(0,0,0,.2)}",
      ".card .ai{position:absolute;inset-inline-start:8px;bottom:8px;background:rgba(0,0,0,.72);color:#fff;font-size:11px;font-weight:600;line-height:1;padding:5px 8px;border-radius:99px}",
      ".card .wait{display:grid;place-items:center}",
      ".card .cp{padding:8px 10px;font-size:13px;line-height:1.35}",
      ".card .cp small{display:block;opacity:.7}",
      ".tags{display:flex;gap:8px;overflow-x:auto;padding:10px 12px 0;background:var(--sf);border-top:1px solid rgba(0,0,0,.07)}",
      ".tags[hidden]{display:none}",
      ".tags+form{border-top:0}",
      ".tag{display:inline-flex;align-items:center;gap:6px;flex:0 0 auto;border:1px solid var(--a);color:var(--a);background:var(--bg);border-radius:999px;padding:6px 14px;min-height:36px;font-size:13px;white-space:nowrap}",
      ".tag:hover{background:var(--a);color:var(--on)}",
      ".tag:disabled{opacity:.5;cursor:default}",
      ".typing{display:flex;gap:4px;padding:14px}",
      ".typing i{width:7px;height:7px;border-radius:50%;background:var(--a);opacity:.4;animation:b 1s infinite}",
      ".typing.me{align-self:flex-end}",
      ".typing i:nth-child(2){animation-delay:.15s}.typing i:nth-child(3){animation-delay:.3s}",
      "@keyframes b{0%,100%{opacity:.25;transform:none}50%{opacity:1;transform:translateY(-3px)}}",
      "form{display:flex;gap:8px;padding:12px;border-top:1px solid rgba(0,0,0,.07);background:var(--sf)}",
      "input{flex:1;min-width:0;border:1px solid rgba(0,0,0,.15);border-radius:999px;padding:0 16px;min-height:46px;font:inherit;font-size:15px;color:var(--tx);background:var(--bg)}",
      "input:focus{outline:none;border-color:var(--a)}",
      ".snd{width:46px;height:46px;border:0;border-radius:50%;background:var(--a);color:var(--on);display:grid;place-items:center;flex:0 0 auto}",
      ".snd:disabled{opacity:.5;cursor:default}",
      ".mic{width:46px;height:46px;border:1px solid rgba(0,0,0,.15);border-radius:50%;background:var(--bg);color:var(--a);display:grid;place-items:center;flex:0 0 auto;position:relative}",
      ".mic[hidden]{display:none}",
      ".mic:disabled{opacity:.5;cursor:default}",
      ".mic[aria-pressed=true]{background:#c62828;border-color:#c62828;color:#fff}",
      ".mic[aria-pressed=true]::after{content:'';position:absolute;inset:-4px;border-radius:50%;border:2px solid #c62828;animation:pulse 1.2s ease-out infinite}",
      "@keyframes pulse{from{opacity:.8;transform:scale(1)}to{opacity:0;transform:scale(1.25)}}",
      ".rec{font-size:13px;font-variant-numeric:tabular-nums;color:#c62828;align-self:center;flex:0 0 auto}",
      ".rec[hidden]{display:none}",
      "[dir=rtl] .snd .ic,[dir=rtl] .vw .bk .ic{transform:scaleX(-1)}",
      ".vw{position:absolute;inset:0;background:var(--bg);display:none;flex-direction:column;z-index:2}",
      ".vw.open{display:flex}",
      ".vw .vh{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid rgba(0,0,0,.07)}",
      ".vw .vh b{flex:1;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".vw .bk{border:0;background:transparent;width:40px;height:40px;border-radius:50%;display:grid;place-items:center}",
      ".vw .st{flex:1;position:relative;background:#111;min-height:0;overflow:hidden}",
      ".vw .st video,.vw .st img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block}",
      ".vw .rx{padding:14px 16px 18px;text-align:center}",
      ".vw .rx p{margin:0 0 10px;font-size:14px}",
      ".vw .rx div{display:flex;justify-content:center;gap:10px}",
      ".vw .rx button{width:52px;height:52px;border-radius:50%;border:1px solid rgba(0,0,0,.12);background:var(--sf);font-size:22px;transition:transform .15s}",
      ".vw .rx button:hover{transform:scale(1.08)}",
      ".vw .rx button[aria-pressed=true]{border-color:var(--a);box-shadow:0 0 0 2px var(--a)}",
      ".sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}",
      "@media (max-width:520px){.box{position:fixed;inset:0;width:100%;max-width:none;height:100%;border-radius:0;bottom:0}.w.on .fab{display:none}" +
        // Opened by itself: a sheet over the lower part of the page, until the shopper uses it.
        ".w.auto .box{inset:auto 0 0 0;height:min(64%,480px);border-radius:16px 16px 0 0}}",
      "@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}",
    ].join("");
  }

  // ---------- build ----------
  function mount() {
    var host = el("div", { "data-ai-chat": "" });
    document.body.appendChild(host);
    root = host.attachShadow({ mode: "open" });
    var style = el("style", { text: css() });

    ui.fab = el("button", { class: "fab" + (design.launcher === "icon" ? " icon" : design.launcher === "orb" ? " orb" : ""), type: "button", "aria-expanded": "false", onclick: toggle });
    var logo = /^https:\/\//.test(design.logoUrl || "") ? design.logoUrl : "";
    var round = design.launcher === "icon" || design.launcher === "orb";
    ui.fab.appendChild(logo && round
      ? el("span", { class: "lg fl" }, [el("img", { src: logo, alt: "" })])
      : icon(design.launcher === "orb" ? "orb" : "chat"));
    ui.fabLabel = el("span");
    ui.fab.appendChild(ui.fabLabel);
    if (design.launcher === "hidden") ui.fab.hidden = true;

    ui.title = el("h2", { id: "aic-t" });
    ui.sub = el("p");
    ui.lang = el("button", { class: "lang", type: "button", onclick: switchLang });
    ui.x = el("button", { class: "x", type: "button", onclick: close }, [icon("close")]);
    ui.speak = el("button", { class: "hb", type: "button", "aria-pressed": String(speakOn), onclick: toggleSpeak }, [icon("speaker")]);
    ui.speak.hidden = !window.speechSynthesis;
    ui.big = el("button", { class: "hb", type: "button", "aria-pressed": String(bigText), onclick: toggleBig }, [icon("text")]);
    var hd = el("div", { class: "hd" }, [logo ? el("span", { class: "lg" }, [el("img", { src: logo, alt: "" })]) : null, el("div", { class: "t" }, [ui.title, ui.sub]), ui.speak, ui.big, design.arabic ? ui.lang : null, ui.x]);

    ui.pImg = el("img", { alt: "" });
    ui.pKicker = el("div", { class: "k" });
    ui.pName = el("div", { class: "n" });
    ui.pMeta = el("div", { class: "m" });
    ui.pd = el("div", { class: "pd", hidden: true }, [ui.pImg, el("div", { class: "i" }, [ui.pKicker, ui.pName, ui.pMeta])]);

    ui.log = el("div", { class: "log", "aria-live": "polite", "aria-relevant": "additions" });
    ui.intro = el("div", { style: "display:contents" });
    ui.thread = el("div", { style: "display:contents" });
    ui.log.appendChild(ui.intro);
    ui.log.appendChild(ui.thread);

    ui.input = el("input", { maxlength: "1000", autocomplete: "off" });
    ui.send = el("button", { class: "snd", type: "submit" }, [icon("send")]);
    // Voice input: only where the browser can record (MediaRecorder + getUserMedia).
    ui.mic = el("button", { class: "mic", type: "button", "aria-pressed": "false", onclick: toggleVoice }, [icon("mic")]);
    ui.mic.hidden = !cfg.voice || !canRecord(); // cfg.voice: the server has speech-to-text set up
    ui.rec = el("span", { class: "rec", hidden: true, "aria-hidden": "true" });
    ui.status = el("div", { class: "sr", role: "status", "aria-live": "polite" });
    ui.tags = el("div", { class: "tags", hidden: true, role: "group" });
    ui.form = el("form", { onsubmit: function (e) { e.preventDefault(); if (rec) stopVoice(true); else ask(ui.input.value); } }, [ui.input, ui.rec, ui.mic, ui.send, ui.status]);

    // Media viewer (video player / image) with emoji feedback.
    ui.vTitle = el("b");
    ui.vBack = el("button", { class: "bk", type: "button", onclick: closeViewer }, [icon("back")]);
    ui.vStage = el("div", { class: "st" });
    ui.vAsk = el("p");
    ui.vRow = el("div");
    ui.vw = el("div", { class: "vw", role: "dialog", "aria-modal": "true" }, [
      el("div", { class: "vh" }, [ui.vBack, ui.vTitle]),
      ui.vStage,
      el("div", { class: "rx" }, [ui.vAsk, ui.vRow]),
    ]);

    ui.box = el("div", { class: "box", role: "dialog", "aria-labelledby": "aic-t" }, [hd, ui.pd, ui.log, ui.tags, ui.form, ui.vw]);
    ui.w = el("div", { class: "w" + (design.launcher === "hidden" ? " nofab" : "") + (bigText ? " big" : "") }, [ui.box, ui.fab]);
    ui.box.addEventListener("keydown", onKey);
    ui.input.addEventListener("focus", engage);
    document.addEventListener("keydown", function (e) { // opened by itself, the focus is still on the page
      if (e.key === "Escape" && isOpen && ui.w.classList.contains("auto")) close();
    });
    root.appendChild(style);
    root.appendChild(ui.w);

    applyLang();
    refreshProduct();
  }

  function applyLang() {
    ui.box.setAttribute("dir", lang === "ar" ? "rtl" : "ltr");
    ui.box.setAttribute("lang", lang);
    ui.title.textContent = (lang === "ar" && design.nameAr) || cfg.name;
    ui.sub.textContent = d("subtitle") || "";
    ui.sub.hidden = !ui.sub.textContent;
    ui.lang.textContent = t("switchLang");
    ui.lang.setAttribute("aria-label", t("switchLabel"));
    ui.x.setAttribute("aria-label", t("close"));
    ui.fabLabel.textContent = design.launcher === "label" ? d("launcherLabel") || "" : "";
    ui.fab.setAttribute("aria-label", t("open"));
    ui.input.placeholder = d("placeholder") || "";
    ui.input.setAttribute("aria-label", t("message"));
    ui.send.setAttribute("aria-label", t("send"));
    ui.mic.setAttribute("aria-label", t(rec ? "stopVoice" : "voice"));
    ui.vBack.setAttribute("aria-label", t("back"));
    ui.speak.setAttribute("aria-label", t("readAloud"));
    ui.speak.title = t("readAloud");
    ui.big.setAttribute("aria-label", t("biggerText"));
    ui.big.title = t("biggerText");
    renderIntro();
    renderTags();
    renderProduct();
  }

  function switchLang() {
    lang = lang === "ar" ? "en" : "ar";
    lsSet("lang", lang);
    applyLang();
  }

  function renderProduct() {
    if (!ui.pd) return;
    var p = product;
    if (!p || !p.title) { ui.pd.hidden = true; return; }
    ui.pd.hidden = false;
    var img = p.image || (productData && productData.product && productData.product.imageUrl);
    ui.pImg.hidden = !img;
    if (img) ui.pImg.src = img;
    ui.pKicker.textContent = t("viewing");
    ui.pName.textContent = p.title;
    ui.pMeta.textContent = "";
    var opts = Object.keys(p.options || {}).map(function (k) { return p.options[k]; });
    if (opts.length) ui.pMeta.appendChild(document.createTextNode(opts.join(" · ") + "  ·  "));
    var priced = p.price && /[1-9]/.test(String(p.price));
    ui.pMeta.appendChild(el("b", { text: priced ? p.price : t("onRequest") }));
    if (p.available === false) ui.pMeta.appendChild(document.createTextNode("  ·  " + t("soldOut")));
  }

  function renderIntro() {
    if (!ui.intro) return;
    ui.intro.textContent = "";
    var greeting = (lang === "ar" && design.greetingAr) || cfg.greeting;
    if (greeting) ui.intro.appendChild(el("div", { class: "msg a", dir: "auto" }, [richText(greeting)]));
    var data = productData;
    if (!product && design.showQuestions) {
      // Off product pages: tap answers to "who is it for?".
      ui.intro.appendChild(el("div", { class: "chips" }, t("quick").map(function (q) {
        return el("button", { class: "chip", type: "button", dir: "auto", onclick: function () { ask(q); } }, [q]);
      })));
    }
    if (!data) return;
    var qs = (data.questions || []).map(function (q) { return lang === "ar" && q.textAr ? q.textAr : q.text; }).filter(Boolean);
    if (design.showQuestions && qs.length) {
      ui.intro.appendChild(el("div", { class: "sec", text: t("suggested") }));
      ui.intro.appendChild(el("div", { class: "chips" }, qs.map(function (q) {
        return el("button", { class: "chip", type: "button", dir: "auto", onclick: function () { ask(q); } }, [q]);
      })));
    }
  }

  /** Tap tags for this product's approved media. Media is only shown after a tap. */
  function productMedia(kind) {
    var data = productData;
    if (!design.showMedia || !data || !data.media) return [];
    return data.media.filter(function (m) { return m.kind === kind; });
  }

  function renderTags() {
    if (!ui.tags) return;
    ui.tags.textContent = "";
    var tags = [["VIDEO", "tagVideo", "play"], ["IMAGE", "tagImages", null]].filter(function (x) { return productMedia(x[0]).length; });
    tags.forEach(function (x) {
      ui.tags.appendChild(el("button", { class: "tag", type: "button", dir: "auto", onclick: function () { showMedia(x[0]); } },
        [x[2] ? icon(x[2]) : null, t(x[1])]));
    });
    ui.tags.hidden = !tags.length;
  }

  function showMedia(kind) {
    var items = productMedia(kind);
    if (!items.length || busy) return;
    if (!isOpen) open();
    var name = (product && product.title) || t("thisProduct");
    var label = t(kind === "VIDEO" ? "tagVideo" : "tagImages");
    addMessage({ role: "user", text: label }, threadKey);
    addMessage({
      role: "assistant",
      text: t(kind === "VIDEO" ? "replyVideo" : "replyImages").replace("{p}", name),
      cards: items.map(function (m) { return { type: "media", kind: m.kind, url: m.url, title: m.title || name }; }),
    }, threadKey);
  }

  /** An AI preview still being made: a waiting card that becomes the image, or a short apology. */
  function waitingCard(m, live) {
    var box = el("div", { class: "card", role: "status" }, [
      el("div", { class: "th wait" }, [el("div", { class: "typing" }, [el("i"), el("i"), el("i")])]),
      el("div", { class: "cp", dir: "auto", text: t("makingPreview") }),
    ]);
    var tries = 0;
    function gone() {
      var row = box.parentNode;
      if (!row) return;
      box.remove();
      if (live) row.parentNode.insertBefore(el("div", { class: "msg a", role: "status", dir: "auto", text: t("noPreview") }), row);
      if (!row.childNodes.length) row.remove();
    }
    function check() {
      if (tries && !box.isConnected) return; // the shopper moved to another product
      if (++tries > 45) return gone();
      fetch(API + "/chat/" + KEY + "/preview/" + encodeURIComponent(m.id))
        .then(function (r) { return r.ok ? r.json() : { state: r.status === 429 ? "making" : "none" }; })
        .catch(function () { return { state: "making" }; })
        .then(function (j) {
          if (j.state === "making") return void setTimeout(check, 3000);
          if (j.state !== "ready") return gone();
          if (!box.parentNode) return;
          box.parentNode.replaceChild(mediaCard(m), box);
          if (live) { announce(t("aiPreview") + ": " + (m.title || "")); scrollDown(); }
        });
    }
    setTimeout(check, live ? 3000 : 0);
    return box;
  }

  function mediaRow(items, live) {
    return el("div", { class: "row" }, items.map(function (m) { return m.making ? waitingCard(m, live) : mediaCard(m); }));
  }

  function mediaCard(m) {
      var src = mediaUrl(m.url);
      var th = el("div", { class: "th" });
      if (m.kind === "VIDEO") {
        th.appendChild(el("video", { src: src + "#t=0.1", muted: true, playsinline: true, preload: "metadata", "aria-hidden": "true", tabindex: "-1" }));
        th.appendChild(el("div", { class: "pl" }, [el("span", null, [icon("play")])]));
      } else {
        th.appendChild(el("img", { src: src, alt: "", loading: "lazy" }));
      }
      if (m.ai) th.appendChild(el("span", { class: "ai", text: t("aiPreview") }));
      var label = m.title || d("mediaHeading") || "";
      return el("button", {
        class: "card", type: "button",
        "aria-label": (m.kind === "VIDEO" ? t("play") + ": " : m.ai ? t("aiPreview") + ": " : "") + label,
        onclick: function () { openViewer(m); },
      }, [th, el("div", { class: "cp", dir: "auto", text: label })]);
  }

  /** A stored image URL can go stale: fall back to the store's own current product photo, else hide it. */
  function fixImg(img, handle) {
    img.onerror = function () {
      img.onerror = function () { img.remove(); };
      var base = (window.Shopify && Shopify.routes && Shopify.routes.root) || "/";
      fetch(base + "products/" + encodeURIComponent(handle) + ".js", { headers: { Accept: "application/json" } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          var src = j && (j.featured_image || (j.images && j.images[0]));
          if (src) img.src = src.indexOf("//") === 0 ? "https:" + src : src; else img.remove();
        })
        .catch(function () { img.remove(); });
    };
    return img;
  }

  function productRow(cards) {
    return el("div", { class: "row" }, cards.map(function (k) {
      var th = el("div", { class: "th" });
      th.appendChild(fixImg(el("img", { src: k.imageUrl || "data:,", alt: "", loading: "lazy" }), k.handle));
      var base = (window.Shopify && Shopify.routes && Shopify.routes.root) || "/";
      return el("a", { class: "card", href: base + "products/" + encodeURIComponent(k.handle) }, [
        th, el("div", { class: "cp" }, [k.title, el("small", { text: k.price && parseFloat(k.price) > 0 ? k.price : t("onRequest") })]),
      ]);
    }));
  }

  /** Pre-order summary. A draft gets Confirm / Change buttons (only when it was just shown, not from history). */
  function preorderCard(c, live) {
    var ok = c.status !== "DRAFT";
    var req = c.status === "REQUESTED" || c.status === "DRAFT";
    var rows = [];
    function add(label, value) {
      if (!value || (Array.isArray(value) && !value.length)) return;
      rows.push(el("dt", { text: t(label) }));
      rows.push(el("dd", null, [Array.isArray(value)
        ? el("ul", null, value.map(function (v) { return el("li", { text: String(v) }); }))
        : document.createTextNode(String(value))]));
    }
    add("forWhom", c.forWhom); add("needs", c.needs); add("changes", c.changes); add("size", c.size);
    add("price", req ? [c.price, t("notOrder")] : c.price); add("measure", c.measurements);
    add("deliver", [c.customerName, c.phone, c.email, c.area].filter(Boolean).join(" · "));
    var box = el("div", { class: "po" + (ok ? " ok" : ""), dir: "auto" }, [
      el("div", { class: "k", text: ok ? t(c.status === "REQUESTED" ? "requested" : "confirmed") + " · " + c.number : t("preorder") + " · " + t("draft") }),
      el("h3", { text: c.productTitle || "" }),
      el("dl", null, rows),
    ]);
    if (!ok && live) {
      var yes = el("button", { class: "yes", type: "button", text: t(req ? "sendRequest" : "confirm") });
      var no = el("button", { class: "no", type: "button", text: t("change") });
      var bt = el("div", { class: "bt" }, [yes, no]);
      yes.onclick = function () { confirmOrder(c, bt); };
      no.onclick = function () { bt.remove(); ask(t("changeMsg")); };
      box.appendChild(bt);
    }
    return box;
  }

  function confirmOrder(c, bt) {
    if (busy) return;
    busy = true;
    bt.querySelectorAll("button").forEach(function (b) { b.disabled = true; });
    var key = threadKey;
    addMessage({ role: "user", text: t(c.priceKnown === false ? "sendRequest" : "confirm") }, key);
    post("/preorder/confirm", { id: c.id, visitorId: visitor, language: lang })
      .then(function (j) {
        bt.remove();
        addMessage({ role: "assistant", text: j.reply, cards: j.cards, id: j.messageId }, key, j.conversationId, true);
      })
      .catch(function () {
        bt.querySelectorAll("button").forEach(function (b) { b.disabled = false; });
        ui.thread.appendChild(el("div", { class: "msg a", role: "alert", text: t("error") }));
        scrollDown();
      })
      .then(function () { busy = false; });
  }

  // ---------- read aloud / bigger text ----------
  function speak(text) {
    if (!speakOn || !window.speechSynthesis || !text) return;
    try {
      speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(String(text).replace(/\*\*/g, "").replace(/https?:\/\/\S+/g, ""));
      var ar = /[\u0600-\u06FF]/.test(text);
      u.lang = ar ? "ar-AE" : "en-GB";
      var v = speechSynthesis.getVoices().filter(function (x) { return x.lang && x.lang.slice(0, 2) === (ar ? "ar" : "en"); })[0];
      if (v) u.voice = v;
      u.rate = 0.98;
      speechSynthesis.speak(u);
    } catch (e) {}
  }

  function toggleSpeak() {
    speakOn = !speakOn;
    lsSet("speak", speakOn ? "1" : "0");
    ui.speak.setAttribute("aria-pressed", String(speakOn));
    if (!speakOn && window.speechSynthesis) speechSynthesis.cancel();
  }

  function toggleBig() {
    bigText = !bigText;
    lsSet("big", bigText ? "1" : "0");
    ui.big.setAttribute("aria-pressed", String(bigText));
    ui.w.classList.toggle("big", bigText);
  }

  function feedbackRow(messageId) {
    var row = el("div", { class: "fb" });
    [["like", "up", "helpful"], ["dislike", "down", "notHelpful"]].forEach(function (x) {
      row.appendChild(el("button", {
        type: "button", "data-r": x[0], "aria-label": t(x[2]),
        "aria-pressed": String(reactions["message:" + messageId] === x[0]),
        onclick: function () { react("message", messageId, x[0], row); },
      }, [icon(x[1])]));
    });
    return row;
  }

  /** Renders a message; with a key, also saves it to that product's conversation. */
  function addMessage(m, key, id, live) {
    var all = m.role === "assistant" ? m.cards || [] : [];
    all.filter(function (c) { return c.type === "steps"; }).forEach(function (c) {
      ui.thread.appendChild(el("div", { class: "steps", dir: "auto" }, (c.items || []).map(function (s) {
        return el("div", null, [icon("check"), String(s)]);
      })));
    });
    var node = el("div", { class: "msg " + (m.role === "user" ? "u" : "a"), dir: "auto" }, [richText(m.text)]);
    ui.thread.appendChild(node);
    if (m.role === "assistant") {
      var cards = all;
      cards.filter(function (c) { return c.type === "preorder"; }).forEach(function (c) { ui.thread.appendChild(preorderCard(c, live)); });
      if (live) speak(m.text);
      var prods = cards.filter(function (c) { return c.type === "product"; });
      var media = cards.filter(function (c) { return c.type === "media"; }).map(function (c) {
        return { id: (c.url.match(/media\/([^/?#]+)/) || [])[1], kind: c.kind, url: c.url, title: c.title || c.productTitle, ai: c.ai, making: c.making };
      });
      if (prods.length) ui.thread.appendChild(productRow(prods));
      if (media.length) ui.thread.appendChild(mediaRow(media, live));
      if (design.showFeedback && m.id) ui.thread.appendChild(feedbackRow(m.id));
    }
    if (key) pushLog(key, m, id);
    scrollDown();
    return node;
  }

  function scrollDown() { ui.log.scrollTo({ top: ui.log.scrollHeight, behavior: "instant" }); }

  // ---------- viewer ----------
  function openViewer(m) {
    engage();
    ui.viewing = m;
    ui.vTitle.textContent = (m.ai ? t("aiPreview") + ": " : "") + (m.title || d("mediaHeading") || "");
    ui.vw.setAttribute("aria-label", ui.vTitle.textContent);
    ui.vStage.textContent = "";
    var src = mediaUrl(m.url);
    if (m.kind === "VIDEO") ui.vStage.appendChild(el("video", { src: src, controls: true, autoplay: true, playsinline: true }));
    else ui.vStage.appendChild(el("img", { src: src, alt: ui.vTitle.textContent }));
    ui.vAsk.textContent = m.kind === "VIDEO" ? t("react") : t("reactImage");
    ui.vRow.textContent = "";
    if (design.showFeedback && m.id) {
      EMOJI.forEach(function (e) {
        ui.vRow.appendChild(el("button", {
          type: "button", "data-r": e[0], "aria-label": t(e[0]),
          "aria-pressed": String(reactions["asset:" + m.id] === e[0]),
          onclick: function () { react("asset", m.id, e[0], ui.vRow); },
        }, [e[1]]));
      });
    }
    ui.vAsk.hidden = !ui.vRow.childNodes.length;
    ui.vw.classList.add("open");
    ui.vBack.focus();
  }

  function closeViewer() {
    var v = ui.vStage.querySelector("video");
    if (v) v.pause();
    ui.vStage.textContent = "";
    ui.vw.classList.remove("open");
    ui.viewing = null;
    ui.input.focus();
  }

  // ---------- open / close / keyboard ----------
  /** A dialog the shopper can see. A theme's closed cart drawer often stays in the page, off screen, with aria-modal. */
  function dialogOnScreen() {
    return [].some.call(document.querySelectorAll("dialog[open],[aria-modal=true]"), function (e) {
      // Open but still fading in (slow on a loading page) counts: no opacity test here.
      if (e.tagName === "DIALOG" && e.open) return true;
      var r = e.getBoundingClientRect(), c = getComputedStyle(e);
      return c.visibility !== "hidden" && c.opacity !== "0" && e.getAttribute("aria-hidden") !== "true" &&
        r.width > 0 && r.height > 0 && r.right > 1 && r.bottom > 1 && r.left < innerWidth - 1 && r.top < innerHeight - 1;
    });
  }

  /** Opens the chat once on a first visit: not over the newsletter popup or another dialog, not while typing. */
  function autoOpen() {
    if (design.autoOpen === false || design.launcher === "hidden" || lsGet("auto") !== "wait") return;
    if (window.Shopify && window.Shopify.designMode) return;
    if (/^\/([a-z]{2}(-[a-z]{2})?\/)?(cart|checkouts?|account)(\/|$)/i.test(location.pathname)) return;
    var clear = 0; // seconds the page has been free; the store's popup comes after 3
    var timer = setInterval(function () {
      if (lsGet("auto") !== "wait") return clearInterval(timer);
      var a = document.activeElement;
      var blocked = document.hidden || dialogOnScreen() || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
      clear = blocked ? 3 : clear + 1;
      if (clear < 5) return;
      clearInterval(timer);
      open(true);
    }, 1000);
  }

  /** The shopper uses a chat that opened by itself: from now on it is a normal open chat. */
  function engage() { ui.w.classList.remove("auto"); }

  function open(auto) {
    auto = auto === true;
    if (!root) { pendingOpen = pendingOpen || {}; return; }
    if (isOpen) return;
    lsSet("auto", "1");
    ui.w.classList.toggle("auto", auto);
    lastFocus = document.activeElement;
    isOpen = true;
    ui.box.classList.add("open");
    ui.w.classList.add("on");
    ui.fab.setAttribute("aria-expanded", "true");
    refreshProduct();
    // By itself it never takes the focus: no phone keyboard, and screen readers stay where they are.
    if (auto) return announce((lang === "ar" && design.greetingAr) || cfg.greeting || "");
    setTimeout(function () { ui.input.focus(); scrollDown(); }, 30);
  }

  function close() {
    if (!isOpen) return;
    if (rec) stopVoice(false);
    if (window.speechSynthesis) speechSynthesis.cancel();
    if (ui.vw.classList.contains("open")) closeViewer();
    isOpen = false;
    ui.box.classList.remove("open");
    ui.w.classList.remove("on", "auto");
    ui.fab.setAttribute("aria-expanded", "false");
    if (lastFocus && lastFocus.focus) lastFocus.focus(); else if (!ui.fab.hidden) ui.fab.focus();
  }

  function toggle() { if (isOpen) close(); else open(); }

  function onKey(e) {
    if (e.key === "Escape") {
      e.stopPropagation();
      if (rec) { stopVoice(false); ui.mic.focus(); return; }
      if (ui.vw.classList.contains("open")) closeViewer(); else close();
      return;
    }
    if (e.key !== "Tab") return;
    // Keep focus inside the open panel (or the viewer).
    var scope = ui.vw.classList.contains("open") ? ui.vw : ui.box;
    var f = Array.prototype.filter.call(scope.querySelectorAll("button,a[href],input,video[controls]"), function (x) {
      return !x.disabled && x.offsetParent !== null && (scope !== ui.box || !ui.vw.contains(x));
    });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1], active = root.activeElement;
    if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  }

  // ---------- ask ----------
  function ask(text, spokenLang) {
    text = String(text || "").trim();
    if (!text || busy) return;
    if (!isOpen) open();
    engage();
    busy = true;
    ui.send.disabled = true;
    ui.mic.disabled = true;
    ui.tags.querySelectorAll("button").forEach(function (b) { b.disabled = true; });
    ui.input.value = "";
    var key = threadKey; // the reply belongs to this product's conversation, even if the shopper moves on
    addMessage({ role: "user", text: text }, key);
    var typing = el("div", { class: "msg a typing", role: "status", "aria-label": t("thinking") }, [el("i"), el("i"), el("i")]);
    ui.thread.appendChild(typing);
    scrollDown();
    var p = product || {};
    post("", {
      message: text,
      conversationId: convo,
      visitorId: visitor,
      productHandle: p.handle || undefined,
      productContext: p.title ? { variant: p.variant || undefined, options: p.options, price: p.price || undefined, available: p.available } : undefined,
      language: spokenLang || lang,
    })
      .then(function (j) {
        typing.remove();
        var m = { role: "assistant", text: j.reply, cards: j.cards, id: j.messageId };
        if (key === threadKey) addMessage(m, key, j.conversationId, true);
        else pushLog(key, m, j.conversationId);
      })
      .catch(function () {
        typing.remove();
        if (key !== threadKey) return;
        ui.thread.appendChild(el("div", { class: "msg a", role: "alert", text: t("error") }));
        scrollDown();
      })
      .then(function () {
        busy = false;
        ui.send.disabled = false;
        ui.mic.disabled = false;
        ui.tags.querySelectorAll("button").forEach(function (b) { b.disabled = false; });
        // A voice question disables the focused mic button; bring focus back into the panel.
        if (isOpen && !root.activeElement) ui.mic.focus();
      });
  }

  // ---------- voice ----------
  var rec = null; // { recorder, stream, chunks, timer, started, send }
  var MAX_SECONDS = 60;

  function canRecord() {
    return !!(window.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.isSecureContext);
  }

  function announce(msg) {
    ui.status.textContent = "";
    setTimeout(function () { ui.status.textContent = msg; }, 50);
  }

  function voiceMime() {
    var types = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
    for (var i = 0; i < types.length; i++) if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(types[i])) return types[i];
    return "";
  }

  function setRecording(on) {
    ui.mic.setAttribute("aria-pressed", String(on));
    ui.mic.setAttribute("aria-label", t(on ? "stopVoice" : "voice"));
    ui.mic.textContent = "";
    ui.mic.appendChild(icon(on ? "stop" : "mic"));
    ui.rec.hidden = !on;
    ui.input.disabled = on;
    if (on) ui.rec.textContent = "0:00";
  }

  function toggleVoice() {
    if (rec) return stopVoice(true);
    if (busy) return;
    var mime = voiceMime();
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then(function (stream) {
      if (!isOpen) { stream.getTracks().forEach(function (tr) { tr.stop(); }); return; }
      var recorder = mime ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 32000 }) : new MediaRecorder(stream);
      var r = rec = { recorder: recorder, stream: stream, chunks: [], started: Date.now(), send: false };
      recorder.ondataavailable = function (e) { if (e.data && e.data.size) r.chunks.push(e.data); };
      recorder.onstop = function () {
        stream.getTracks().forEach(function (tr) { tr.stop(); });
        if (r.send) sendVoice(new Blob(r.chunks, { type: (recorder.mimeType || mime || "audio/webm").split(";")[0] }));
      };
      recorder.start(1000);
      r.timer = setInterval(function () {
        var s = Math.floor((Date.now() - r.started) / 1000);
        ui.rec.textContent = Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2);
        if (s >= MAX_SECONDS) stopVoice(true);
      }, 250);
      setRecording(true);
      announce(t("recording"));
    }).catch(function (err) {
      var blocked = err && (err.name === "NotAllowedError" || err.name === "SecurityError");
      ui.thread.appendChild(el("div", { class: "msg a", role: "alert", text: blocked ? t("micBlocked") : t("error") }));
      scrollDown();
    });
  }

  function stopVoice(send) {
    var r = rec;
    if (!r) return;
    rec = null;
    clearInterval(r.timer);
    r.send = send && Date.now() - r.started > 600;
    try { r.recorder.stop(); } catch (e) { r.stream.getTracks().forEach(function (tr) { tr.stop(); }); }
    setRecording(false);
    if (!send) announce(t("voiceCancelled"));
    if (isOpen) ui.mic.focus();
  }

  function sendVoice(blob) {
    busy = true;
    ui.send.disabled = true;
    ui.mic.disabled = true;
    announce(t("transcribing"));
    var typing = el("div", { class: "msg a typing me", role: "status", "aria-label": t("transcribing") }, [el("i"), el("i"), el("i")]);
    ui.thread.appendChild(typing);
    scrollDown();
    fetch(API + "/chat/" + KEY + "/transcribe", {
      method: "POST",
      headers: { "Content-Type": blob.type || "audio/webm", "X-Chat-Language": lang },
      body: blob,
    })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) throw new Error(j.error || "Request failed");
          return j;
        });
      })
      .then(function (j) {
        typing.remove();
        busy = false;
        ui.send.disabled = false;
        ui.mic.disabled = false;
        if (!j.text) throw new Error("empty");
        ask(j.text, j.language);
      })
      .catch(function () {
        typing.remove();
        busy = false;
        ui.send.disabled = false;
        ui.mic.disabled = false;
        ui.thread.appendChild(el("div", { class: "msg a", role: "alert", text: t("noSpeech") }));
        scrollDown();
      });
  }

  // ---------- public API ----------
  window.AIChat = {
    version: VERSION,
    open: open,
    close: close,
    toggle: toggle,
    ask: function (q) { if (!root) { pendingOpen = { ask: q }; return; } open(); ask(q); },
    setProduct: function (p) {
      override = p ? {
        handle: p.handle, title: p.title, image: p.image, price: p.price,
        variant: p.variant, options: p.options || {}, available: p.available,
      } : null;
      refreshProduct();
    },
  };
  document.addEventListener("click", function (e) {
    var trigger = e.target && e.target.closest && e.target.closest("[data-ai-chat-open]");
    if (!trigger) return;
    e.preventDefault();
    var q = trigger.getAttribute("data-ai-chat-ask");
    if (q) window.AIChat.ask(q); else open();
  });

  // ---------- start ----------
  fetch(API + "/chat/" + KEY + "/config")
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (c) {
      if (!c) return;
      cfg = c;
      design = c.design || {
        background: "#FBF8F3", surface: "#FFFFFF", text: "#2A2724", font: "theme", radius: 14, width: 380,
        position: "right", launcher: "icon", launcherLabel: "", productPagesOnly: false, subtitle: "",
        placeholder: "Type your question", arabic: false, showQuestions: true, showMedia: true,
        mediaHeading: "How to wear", showFeedback: true,
      };
      if (design.productPagesOnly && !handleFromUrl()) return;
      mount();
      window.dispatchEvent(new CustomEvent("ai-chat:ready"));
      if (pendingOpen) {
        var po = pendingOpen;
        pendingOpen = null;
        if (po.ask) window.AIChat.ask(po.ask); else open();
      } else autoOpen();
    })
    .catch(function () {});
})();
