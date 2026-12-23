// --- Interfaz de "Evaluar por tipo de activo". Solo createElement/textContent. Sin red ni almacenamiento.
(function () {
  "use strict";
  if (typeof QE === "undefined") return;
  var kindSelect = document.getElementById("kind-select");
  if (!kindSelect) return;
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }

  var YESNO = [["", "No sé"], ["si", "Sí"], ["no", "No"]];
  var RATING_OPTIONS = [["", "No sé"]].concat(QE.RATINGS.map(function (r) { return [r, r]; }));
  var FREQ = [["2", "2"], ["1", "1"], ["4", "4"], ["12", "12"]];
  // [clave, tipo, etiqueta, opciones]
  var FORMS = {
    accion: { note: "Usa las mismas unidades en todas las cifras (por ejemplo, millones).", fields: [
      ["price", "n", "Precio por acción"], ["eps", "n", "EPS últimos 12 meses"], ["eps_forward", "n", "EPS estimado próximos 12 meses (ESTIMACIÓN)"],
      ["pe_median", "n", "P/E mediano histórico o del sector"], ["revenue", "n", "Ingresos del último año"], ["revenue_prior", "n", "Ingresos del año anterior"],
      ["net_income", "n", "Utilidad neta"], ["equity", "n", "Patrimonio"], ["debt", "n", "Deuda total"], ["ebitda", "n", "EBITDA"],
      ["ocf", "n", "Flujo de caja operativo"], ["capex", "n", "Inversión en capital (capex)"]] },
    etf: { note: "Los datos salen de la ficha del fondo.", fields: [
      ["expense_ratio", "n", "Costo anual del fondo (%)"], ["top10", "n", "Peso de las 10 mayores posiciones (%)"], ["daily_volume", "n", "Volumen diario negociado (US$)"]] },
    bono: { note: "", fields: [
      ["rating", "t", "Calificación de crédito", RATING_OPTIONS], ["price", "n", "Precio"], ["face", "n", "Valor nominal"], ["coupon", "n", "Cupón anual (%)"],
      ["years", "n", "Años al vencimiento"], ["freq", "n", "Pagos por año", FREQ], ["horizon", "n", "En cuántos años necesitas el dinero"],
      ["reference_yield", "n", "Rendimiento de un bono del gobierno al mismo plazo (%)"]] },
    cripto: { note: "Activo ESPECULATIVO: no tiene ganancias, así que no se usa P/E.", fields: [
      ["prices", "s", "Precios diarios de cierre (más de 30)"], ["daily_volume", "n", "Volumen diario negociado (US$)"], ["position", "n", "Cuánto pondrías (US$)"]] },
    divisa: { note: "Una divisa no se valúa como una empresa.", fields: [
      ["prices", "s", "Tipo de cambio diario (más de 30)"], ["rate_a", "n", "Tasa de interés de la moneda que compras (%)"], ["rate_b", "n", "Tasa de interés de la moneda que vendes (%)"]] },
    seguro: { note: "Un seguro es protección. No se juzga como inversión.", fields: [
      ["premium", "n", "Costo anual (prima)"], ["coverage", "n", "Cobertura máxima"], ["deductible", "n", "Deducible"],
      ["emergency_fund", "n", "Dinero que tienes para imprevistos"], ["exclusions_read", "t", "¿Leíste las exclusiones?", YESNO],
      ["has_investment", "t", "¿Mezcla ahorro o inversión con el seguro?", YESNO]] }
  };
  // id: [nombre, unidad, umbral, explicación]
  var META = {
    pe_trailing: ["P/E trailing", "", "no mayor que la mediana que escribiste", "Cuántos años de ganancia actual pagas."],
    pe_forward: ["P/E forward (ESTIMACIÓN)", "", "sin umbral", "Depende de una predicción de ganancias."],
    crecimiento_implicito: ["Crecimiento implícito", "%", "hasta 20 puntos sobre el crecimiento de ingresos", "Cuánto crecimiento de ganancias espera la estimación."],
    deuda_ebitda: ["Deuda / EBITDA", "", "3 o menos", "Años de ganancia operativa para pagar la deuda. EBITDA en cero o negativo no pasa."],
    roe: ["ROE", "%", "10% o más", "Ganancia por cada dólar de los dueños."],
    margen: ["Margen neto", "%", "10% o más", "Cuánto queda de cada dólar vendido."],
    flujo_libre: ["Flujo de caja libre", "", "mayor que 0", "Efectivo que sobra después de invertir."],
    crecimiento_ingresos: ["Crecimiento de ingresos", "%", "mayor que 0%", "Si vende más que el año anterior."],
    costo_anual: ["Costo anual", "%", "0.5% o menos", "Lo que el fondo cobra cada año."],
    concentracion: ["Concentración", "%", "10 mayores: 50% o menos", "Cuánto depende de pocas empresas."],
    liquidez_etf: ["Liquidez", "US$", "1 000 000 o más al día", "Facilidad para vender."],
    calidad: ["Calidad crediticia", "", "BBB- o mejor", "Qué tan probable es que el emisor pague, según la agencia."],
    rendimiento: ["Rendimiento al vencimiento", "%", "sin umbral", "Lo que ganarías al año si el emisor paga todo."],
    diferencial_referencia: ["Extra sobre el bono del gobierno", "%", "sin umbral", "Lo que te pagan por asumir más riesgo."],
    riesgo_tasa: ["Riesgo de tasa (duración modificada)", "años", "no mayor que tu plazo", "Cuánto cae el precio si suben las tasas."],
    volatilidad_cripto: ["Volatilidad anual", "%", "80% o menos", "Cuánto se mueve en un año."],
    caida_cripto: ["Caída máxima", "%", "50% o menos", "La peor bajada en tus datos."],
    liquidez_cripto: ["Tu monto sobre el volumen diario", "%", "1% o menos", "Si podrías salir sin mover el precio."],
    diferencial_tasas: ["Diferencial de tasas", "puntos", "sin umbral", "Interés que ganas o pagas por tener esa moneda."],
    volatilidad_divisa: ["Volatilidad anual", "%", "15% o menos", "Cuánto se mueve el tipo de cambio en un año."],
    caida_divisa: ["Caída máxima", "%", "sin umbral", "La peor bajada en tus datos."],
    costo_cobertura: ["Costo frente a cobertura", "%", "sin umbral", "Cuánto pagas al año por cada 100 de cobertura."],
    deducible: ["Deducible", "", "no mayor que tu dinero para imprevistos", "Lo que pagas de tu bolsillo antes de que pague el seguro."],
    exclusiones: ["Exclusiones", "", "las leíste", "Lo que el seguro no cubre."],
    proteccion_separada: ["Protección separada", "", "sin mezclar ahorro", "Si mezcla ahorro, pide cuánto cuesta cada parte."]
  };

  function build() {
    var form = FORMS[kindSelect.value], box = $("kind-fields");
    clear(box); clear($("kind-result")); $("kind-error").hidden = true;
    $("kind-note").textContent = form.note;
    form.fields.forEach(function (f) {
      var wrap = el("div"), label = el("label", "try-it-label", f[2]), input;
      label.setAttribute("for", "kind-" + f[0]);
      if (f[3]) {
        input = el("select");
        f[3].forEach(function (o) { var opt = el("option", "", o[1]); opt.value = o[0]; input.appendChild(opt); });
        input.value = f[3][0][0];
      } else if (f[1] === "s") { input = el("textarea", "corta"); input.setAttribute("maxlength", "60000"); }
      else { input = el("input"); input.setAttribute("type", "text"); input.setAttribute("inputmode", "decimal"); input.setAttribute("maxlength", "24"); input.setAttribute("autocomplete", "off"); }
      input.id = "kind-" + f[0];
      wrap.appendChild(label); wrap.appendChild(input); box.appendChild(wrap);
    });
  }
  function shown(v, unit) {
    if (v === null) return "—";
    var t = Math.abs(v) >= 100000 ? String(Math.round(v)) : v.toFixed(2);
    return unit === "%" ? t + "%" : unit ? t + " " + unit : t;
  }
  function run() {
    var kind = kindSelect.value, form = FORMS[kind], raw = {}, err = $("kind-error"), out = $("kind-result");
    clear(out);
    form.fields.forEach(function (f) { raw[f[0]] = $("kind-" + f[0]).value; });
    var parsed = QE.parse(form.fields, raw);
    if (!parsed.ok) {
      var label = form.fields.filter(function (f) { return f[0] === parsed.field; })[0][2];
      err.textContent = label + ": " + parsed.error + "."; err.hidden = false; return;
    }
    err.hidden = true;
    var rows = QE.evaluate(kind, parsed.data), source = String($("kind-source").value || "").trim().slice(0, 200);
    var origin = source ? "Declarada por ti, no verificada: " + source : "NO VERIFICADO (no escribiste la fuente)";
    var headers = ["Regla", "Valor", "Umbral", "Resultado", "Qué significa"];
    var table = el("table", "tabla stack"), head = el("thead"), hr = el("tr"), body = el("tbody");
    headers.forEach(function (h) { hr.appendChild(el("th", "", h)); });
    head.appendChild(hr); table.appendChild(head);
    var count = {};
    rows.forEach(function (r) {
      var m = META[r.id], tr = el("tr");
      count[r.state] = (count[r.state] || 0) + 1;
      [m[0] + " — " + r.state, shown(r.value, m[1]), m[2], r.state, m[3]].forEach(function (c, i) {
        var td = el("td", "", c); td.setAttribute("data-label", headers[i]); tr.appendChild(td);
      });
      body.appendChild(tr);
    });
    table.appendChild(body);
    out.appendChild(el("p", "", (count[QE.PASA] || 0) + " pasan, " + (count[QE.NO_PASA] || 0) + " no pasan, " + (count[QE.NV] || 0) + " sin verificar, " + (count[QE.INFO] || 0) + " informativos."));
    out.appendChild(el("span", "origen origen-est", "ESTIMACIÓN"));
    out.appendChild(el("p", "", "Fuente: " + origin + "."));
    out.appendChild(table);
    out.appendChild(el("p", "disclaimer-mini", "Umbrales elegidos para este proyecto, no son normas. Cuentas sobre datos que tú escribiste. No es consejo de compra o venta."));
  }
  kindSelect.addEventListener("change", build);
  $("kind-run").addEventListener("click", run);
  build();
})();
