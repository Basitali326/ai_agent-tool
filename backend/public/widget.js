/* Storefront chat widget. Embed:
   <script src="https://YOUR-API/api/public/widget.js" data-key="cb_..." defer></script> */
(function () {
  var s = document.currentScript;
  if (!s || window.__aiChatLoaded) return;
  window.__aiChatLoaded = true;
  var KEY = s.getAttribute("data-key");
  var API = new URL(s.src).origin + "/api/public";
  var handle =
    s.getAttribute("data-product") ||
    ((location.pathname.match(/\/products\/([^/?#]+)/) || [])[1] || null);
  var store = {
    get: function (k) { try { return localStorage.getItem("aichat_" + k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem("aichat_" + k, v); } catch (e) {} },
  };
  var visitor = store.get("visitor") || Math.random().toString(36).slice(2) + Date.now().toString(36);
  store.set("visitor", visitor);
  var convo = sessionStorage.getItem("aichat_convo") || undefined;

  fetch(API + "/chat/" + KEY + "/config")
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (cfg) { if (cfg) mount(cfg); })
    .catch(function () {});

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function mount(cfg) {
    var host = el("div");
    host.style.cssText = "position:fixed;right:20px;bottom:20px;z-index:2147483000";
    document.body.appendChild(host);
    var root = host.attachShadow({ mode: "open" });
    var c = cfg.color || "#0f172a";
    root.innerHTML =
      "<style>" +
      "*{box-sizing:border-box;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}" +
      ".fab{width:56px;height:56px;border-radius:50%;border:0;background:" + c + ";color:#fff;cursor:pointer;font-size:24px;box-shadow:0 4px 14px rgba(0,0,0,.25)}" +
      ".box{position:absolute;right:0;bottom:70px;width:340px;max-width:calc(100vw - 40px);height:480px;max-height:calc(100vh - 110px);background:#fff;border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.2);display:none;flex-direction:column;overflow:hidden}" +
      ".box.open{display:flex}" +
      ".hd{background:" + c + ";color:#fff;padding:12px 14px;font-weight:600;font-size:15px;display:flex;align-items:center}" +
      ".hd button{margin-left:auto;background:none;border:0;color:#fff;font-size:20px;cursor:pointer}" +
      ".log{flex:1;overflow-y:auto;padding:12px;background:#f8fafc}" +
      ".m{max-width:85%;padding:8px 12px;border-radius:12px;font-size:14px;line-height:1.45;margin:6px 0;white-space:pre-wrap;word-wrap:break-word}" +
      ".u{margin-left:auto;background:" + c + ";color:#fff}.a{background:#fff;border:1px solid #e2e8f0;color:#0f172a}" +
      ".cards{display:flex;gap:8px;overflow-x:auto;margin:4px 0 8px}" +
      ".card{flex:0 0 140px;border:1px solid #e2e8f0;border-radius:10px;background:#fff;text-decoration:none;color:#0f172a;font-size:12px;overflow:hidden}" +
      ".card img,.card video{width:100%;height:120px;object-fit:cover;display:block;background:#f1f5f9}" +
      ".card div{padding:6px 8px}.card span{color:#64748b;display:block}" +
      "form{display:flex;border-top:1px solid #e2e8f0}" +
      "input{flex:1;border:0;padding:12px;font-size:14px;outline:none}" +
      "form button{border:0;background:none;color:" + c + ";font-weight:600;padding:0 14px;cursor:pointer}" +
      "</style>" +
      '<div class="box" role="dialog" aria-label="Chat"><div class="hd"><span></span><button aria-label="Close">&times;</button></div>' +
      '<div class="log" aria-live="polite"></div>' +
      '<form><input maxlength="1000" placeholder="Type your question" aria-label="Message"><button>Send</button></form></div>' +
      '<button class="fab" aria-label="Open chat">&#128172;</button>';

    var box = root.querySelector(".box"), log = root.querySelector(".log");
    var form = root.querySelector("form"), input = root.querySelector("input");
    root.querySelector(".hd span").textContent = cfg.name;
    root.querySelector(".fab").onclick = function () { box.classList.toggle("open"); if (box.classList.contains("open")) input.focus(); };
    root.querySelector(".hd button").onclick = function () { box.classList.remove("open"); };

    function add(cls, text) {
      var m = el("div", "m " + cls, text);
      log.appendChild(m);
      log.scrollTop = log.scrollHeight;
      return m;
    }
    function addCards(cards) {
      if (!cards || !cards.length) return;
      var row = el("div", "cards");
      cards.forEach(function (k) {
        var a = el("a", "card");
        if (k.type === "product") {
          a.href = "/products/" + k.handle;
          if (k.imageUrl) { var i = el("img"); i.src = k.imageUrl; i.alt = k.title; i.loading = "lazy"; a.appendChild(i); }
          var d = el("div", null, k.title); if (k.price) d.appendChild(el("span", null, k.price)); a.appendChild(d);
        } else {
          var src = API.replace("/api/public", "") + k.url;
          if (k.kind === "VIDEO") { var v = el("video"); v.src = src; v.controls = true; v.muted = true; v.playsInline = true; a.appendChild(v); }
          else { var im = el("img"); im.src = src; im.alt = k.productTitle; a.appendChild(im); a.href = src; a.target = "_blank"; }
          a.appendChild(el("div", null, k.productTitle));
        }
        row.appendChild(a);
      });
      log.appendChild(row);
      log.scrollTop = log.scrollHeight;
    }

    add("a", cfg.greeting);
    var busy = false;
    form.onsubmit = function (e) {
      e.preventDefault();
      var text = input.value.trim();
      if (!text || busy) return;
      busy = true;
      input.value = "";
      add("u", text);
      var t = add("a", "…");
      fetch(API + "/chat/" + KEY, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, conversationId: convo, visitorId: visitor, productHandle: handle || undefined }),
      })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error); return j; }); })
        .then(function (j) {
          convo = j.conversationId;
          sessionStorage.setItem("aichat_convo", convo);
          t.textContent = j.reply;
          addCards(j.cards);
        })
        .catch(function () { t.textContent = "Sorry, something went wrong. Please try again."; })
        .finally(function () { busy = false; });
    };
  }
})();
