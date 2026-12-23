/* Cabecera, menú, enlaces entre páginas y animación del asistente. No calcula nada. */
(function () {
  "use strict";
  var doc = document, body = doc.body, page = body.getAttribute("data-page");
  var PAGE_OF = { buscar: "index", prueba: "evaluar", tipos: "tipos", reporte: "monitor", simulacion: "monte-carlo",
    modulos: "cartera", cartera: "cartera", riesgo: "riesgo", bonos: "bonos", diario: "diario", aprender: "aprender",
    "como-funciona": "aprender" };
  function $(id) { return doc.getElementById(id); }
  function all(s) { return Array.prototype.slice.call(doc.querySelectorAll(s)); }

  // enlaces internos que ahora viven en otra página
  all('a[href^="#"]').forEach(function (a) {
    var id = a.getAttribute("href").slice(1), to = PAGE_OF[id];
    if (to && to !== page) a.setAttribute("href", to + ".html#" + id);
  });

  var burger = $("q-burger");
  if (burger) burger.addEventListener("click", function () {
    var open = body.classList.toggle("q-menu");
    burger.setAttribute("aria-expanded", open ? "true" : "false");
  });

  // La empresa elegida y los controles de Monte Carlo se recuerdan solo en esta pestaña.
  function keep(k, v) { try { window.sessionStorage.setItem(k, v); } catch (e) { /* sin guardado */ } }
  function read(k) { try { return window.sessionStorage.getItem(k); } catch (e) { return null; } }
  var replaying = false;
  var ticker = read("qlb-ticker");
  if (ticker) {
    var chip = all("[data-ticker]").filter(function (b) { return b.getAttribute("data-ticker") === ticker; })[0];
    if (chip) {
      var real = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function () {};
      replaying = true; chip.click(); replaying = false;
      Element.prototype.scrollIntoView = real;
    }
  }
  doc.addEventListener("company-chosen", function (e) { if (!replaying && e.detail) keep("qlb-ticker", e.detail.ticker); });
  var mc = all("#simulacion input[id], #simulacion select[id]");
  var saved = {};
  try { saved = JSON.parse(read("qlb-mc") || "{}") || {}; } catch (e) { saved = {}; }
  mc.forEach(function (el) {
    if (Object.prototype.hasOwnProperty.call(saved, el.id) && el.type !== "file") {
      if (el.type === "checkbox" || el.type === "radio") el.checked = saved[el.id] === true;
      else el.value = saved[el.id];
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    el.addEventListener("change", function () {
      saved[el.id] = (el.type === "checkbox" || el.type === "radio") ? el.checked : el.value;
      keep("qlb-mc", JSON.stringify(saved));
    });
  });
  if (location.hash && $(location.hash.slice(1))) setTimeout(function () { $(location.hash.slice(1)).scrollIntoView(); }, 60);

  // Inicio: las sugerencias, el aviso y el resultado aparecen al usar el buscador.
  var finder = doc.querySelector(".q-hero-copy #buscar");
  if (finder) {
    ["focusin", "click"].forEach(function (ev) {
      finder.addEventListener(ev, function () { finder.classList.add("q-open"); });
    });
    var box = doc.getElementById("search-input");
    if (box) box.setAttribute("placeholder", "Escribe una empresa: SPGI, AAPL…");
    var go = doc.getElementById("search-btn");
    if (go) go.textContent = "Analizar →";
  }

  // Que se note cada pulsación, aunque el resultado salga igual que antes.
  doc.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("main button, .q-hero button");
    var sec = b && b.closest("section");
    if (!sec) return;
    sec.classList.remove("q-flash"); void sec.offsetWidth; sec.classList.add("q-flash");
  });

  // ---------- asistente: mismo logo, solo cambia la animación ----------
  function mascot(cls) {
    var m = doc.createElement("span"); m.className = "q-mascot " + cls; m.setAttribute("aria-hidden", "true");
    var img = doc.createElement("img"); img.src = "logo.png"; img.alt = ""; m.appendChild(img);
    ["q-eye q-eye-l", "q-eye q-eye-r", "q-dot", "q-orbit", "q-typing", "q-badge"].forEach(function (c) {
      var s = doc.createElement("span"); s.className = c; m.appendChild(s);
    });
    var t = m.querySelector(".q-typing");
    for (var i = 0; i < 3; i++) t.appendChild(doc.createElement("i"));
    return m;
  }
  var btn = $("bot-open"), avatar = doc.querySelector(".bot-avatar"), greet = doc.querySelector(".bot-greet"), log = $("bot-log");
  if (!btn) return;
  var fab = mascot("q-fab"), head = mascot("q-head");
  btn.textContent = ""; btn.appendChild(fab);
  function deco(tag, cls, text) { var e = doc.createElement(tag); e.className = cls; e.setAttribute("aria-hidden", "true"); if (text) e.textContent = text; return e; }
  var ring = deco("span", "q-ring");
  for (var k = 0; k < 3; k++) ring.appendChild(doc.createElement("i"));
  btn.insertBefore(ring, fab);
  btn.parentNode.appendChild(deco("span", "q-label", "Asistente"));
  if (avatar) { avatar.textContent = ""; avatar.appendChild(head); }
  if (greet) { greet.textContent = "¿Te ayudo?"; body.classList.add("q-hello"); // en pantallas angostas la burbuja se oculta sola para no tapar contenido
    if (window.matchMedia("(max-width: 700px)").matches) setTimeout(function () { body.classList.remove("q-hello"); }, 5000); }
  var timers = [];
  function state(name, ms) {
    [fab, head].forEach(function (m) { if (name) m.setAttribute("data-state", name); else m.removeAttribute("data-state"); });
    if (ms) timers.push(setTimeout(function () { state(""); }, ms));
  }
  btn.addEventListener("pointerdown", function () { fab.classList.remove("q-jelly"); void fab.offsetWidth; fab.classList.add("q-jelly"); });
  if (log && "MutationObserver" in window) new MutationObserver(function (list) {
    list.forEach(function (m) {
      Array.prototype.forEach.call(m.addedNodes, function (n) {
        if (!n.classList) return;
        if (n.classList.contains("chat-bubble-user")) { timers.forEach(clearTimeout); timers = []; state("pensando"); timers.push(setTimeout(function () { state("escribiendo"); }, 350)); }
        else if (n.classList.contains("chat-bubble-bot")) {
          timers.push(setTimeout(function () {
            var text = n.textContent;
            if (/no verificad|no tengo|no lo sé/i.test(text)) state("duda", 4000);
            else if (/verificad|10-K|CIK\d/i.test(text)) state("ok", 4000);  // solo con cita
            else state("");
          }, 900));
        }
      });
    });
  }).observe(log, { childList: true, subtree: true });
})();
