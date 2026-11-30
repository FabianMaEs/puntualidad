import {
  DEFAULT_CONFIG,
  DIAS_SEMANA,
  analyzeAttendanceText,
  computePeriodSummary,
  extractTextFromPdfBuffer,
  extractVacationEntries,
  parseSchedules,
  parseVacationsText,
} from "./parser.js";

const STORAGE_KEY = "puntualidad_config_v1";
const DIAS_SEMANA_LAB = DIAS_SEMANA.slice(0, 5);

const state = {
  config: loadConfig(),
  defaultVacationsText: "",
  modalVacationEntries: [],
  lastParsedPdf: null,
  report: null,
  activePeriod: "all",
  statusFilter: "all",
  searchQuery: "",
};

const chartInstances = {};

function cloneDefaultConfig() {
  return {
    toleranciaMin: DEFAULT_CONFIG.toleranciaMin,
    horarios: DEFAULT_CONFIG.horarios.map((h) => ({ ...h })),
    vacacionesText: state?.defaultVacationsText || DEFAULT_CONFIG.vacacionesText,
    vacacionesCustomized: false,
  };
}

function loadConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        toleranciaMin: DEFAULT_CONFIG.toleranciaMin,
        horarios: DEFAULT_CONFIG.horarios.map((h) => ({ ...h })),
        vacacionesText: DEFAULT_CONFIG.vacacionesText,
        vacacionesCustomized: false,
      };
    }
    const parsed = JSON.parse(raw);
    const vacText =
      typeof parsed.vacacionesText === "string" ? parsed.vacacionesText : "";
    return {
      toleranciaMin: Number.isFinite(Number(parsed.toleranciaMin))
        ? Math.max(0, Number(parsed.toleranciaMin))
        : DEFAULT_CONFIG.toleranciaMin,
      horarios:
        Array.isArray(parsed.horarios) && parsed.horarios.length
          ? parsed.horarios.map((h) => ({
              desde: h.desde || null,
              entrada: h.entrada || "08:00",
              salida: h.salida || "15:30",
            }))
          : DEFAULT_CONFIG.horarios.map((h) => ({ ...h })),
      vacacionesText: vacText,
      vacacionesCustomized: Boolean(parsed.vacacionesCustomized) || Boolean(vacText.trim()),
    };
  } catch {
    return {
      toleranciaMin: DEFAULT_CONFIG.toleranciaMin,
      horarios: DEFAULT_CONFIG.horarios.map((h) => ({ ...h })),
      vacacionesText: DEFAULT_CONFIG.vacacionesText,
      vacacionesCustomized: false,
    };
  }
}

function saveConfig(config) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors in restricted browsing modes
  }
}

function readThemeColors() {
  const isDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const suffix = isDark ? "-dark" : "-light";
  const styles = getComputedStyle(document.documentElement);
  const val = (base, lightFallback, darkFallback) =>
    styles.getPropertyValue(`${base}${suffix}`).trim() ||
    (isDark ? darkFallback : lightFallback);

  return {
    text: val("--text", "#111827", "#f3f4f6"),
    textMuted: val("--text-muted", "#6b7280", "#9ca3af"),
    border: val("--border", "#e5e7eb", "#272c38"),
    surface: val("--surface", "#ffffff", "#161920"),
    accent: val("--accent", "#2563eb", "#60a5fa"),
    ok: val("--ok", "#059669", "#34d399"),
    warn: val("--warn", "#d97706", "#fbbf24"),
    lateSoft: val("--late-soft", "#f87171", "#fca5a5"),
    late: val("--late", "#dc2626", "#ef4444"),
    lateSevere: val("--late-severe", "#991b1b", "#b91c1c"),
  };
}

function hexOrCssWithAlpha(color, alpha) {
  if (color.startsWith("#") && (color.length === 7 || color.length === 4)) {
    let hex = color.slice(1);
    if (hex.length === 3) {
      hex = hex
        .split("")
        .map((c) => c + c)
        .join("");
    }
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return color;
}

function formatDelta(delta) {
  if (delta === null || delta === undefined) return "—";
  const num = Number(delta);
  const rounded = Number.isInteger(num) ? String(num) : num.toFixed(1);
  if (num > 0) return `+${rounded}m`;
  return `${rounded}m`;
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function setUploadStatus(message, isError = false) {
  const el = document.getElementById("upload-status");
  if (!el) return;
  el.textContent = message;
  el.classList.toggle("upload-status--error", isError);
}

function renderHeaderMeta() {
  const pillsContainer = document.getElementById("schedule-pills");
  if (pillsContainer) {
    pillsContainer.replaceChildren();
    const schedules = parseSchedules(state.config.horarios);
    for (const sched of schedules) {
      const pill = document.createElement("span");
      pill.className = "pill";

      const dot = document.createElement("span");
      dot.className = "pill-dot";
      dot.setAttribute("aria-hidden", "true");
      pill.appendChild(dot);

      const label = document.createTextNode(
        `${sched.etiqueta} · ${sched.desde ? `desde ${sched.desde}` : "inicio"}`
      );
      pill.appendChild(label);
      pillsContainer.appendChild(pill);
    }
  }

  if (state.report) {
    const { meta } = state.report;
    setText("header-eyebrow", `Control de puntualidad · ${meta.pdf_nombre}`);
    setText(
      "header-meta",
      `Periodo: ${meta.fecha_inicio} al ${meta.fecha_fin} · ${meta.total_paginas} pág. · Tolerancia: ${meta.tolerancia_min} min · Descansos excluidos: ${meta.total_dias_vacaciones_excluidos} días`
    );
  }
}

function renderPeriodFilters() {
  const container = document.getElementById("period-filter-group");
  if (!container || !state.report) return;

  const options = [{ key: "all", label: "Todo el periodo" }];
  if (state.report.por_horario.length > 1) {
    for (const h of state.report.por_horario) {
      options.push({ key: h.etiqueta, label: h.etiqueta });
    }
  }
  options.push({ key: "3m", label: "Últimos 3 meses" });
  options.push({ key: "1m", label: "Último mes" });

  if (!options.some((o) => o.key === state.activePeriod)) {
    state.activePeriod = "all";
  }

  container.replaceChildren();
  for (const opt of options) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "filter-btn";
    btn.dataset.period = opt.key;
    btn.setAttribute("aria-pressed", String(state.activePeriod === opt.key));
    btn.textContent = opt.label;
    btn.addEventListener("click", () => {
      state.activePeriod = opt.key;
      container
        .querySelectorAll(".filter-btn")
        .forEach((b) =>
          b.setAttribute("aria-pressed", String(b.dataset.period === opt.key))
        );
      updateDashboardView();
    });
    container.appendChild(btn);
  }
}

function renderComparisonSection() {
  const section = document.getElementById("comparison-section");
  const grid = document.getElementById("comparison-grid");
  if (!section || !grid || !state.report) return;

  const schedules = state.report.por_horario;
  if (schedules.length <= 1) {
    section.hidden = true;
    grid.replaceChildren();
    return;
  }

  section.hidden = false;
  grid.replaceChildren();

  for (let i = 0; i < schedules.length; i += 1) {
    const sched = schedules[i];
    const nextSched = schedules[i + 1];
    const card = document.createElement("article");
    card.className = "card comp-card";

    const header = document.createElement("header");
    header.className = "comp-header";
    const h3 = document.createElement("h3");
    h3.className = "comp-title";
    h3.textContent = `Horario ${sched.etiqueta}`;
    const rangeSpan = document.createElement("span");
    rangeSpan.className = "comp-range";
    if (sched.desde) {
      rangeSpan.textContent = `Desde ${sched.desde}`;
    } else if (nextSched && nextSched.desde) {
      rangeSpan.textContent = `Antes de ${nextSched.desde}`;
    } else {
      rangeSpan.textContent = "Tramo inicial";
    }
    header.append(h3, rangeSpan);

    const dl = document.createElement("dl");
    dl.className = "comp-metrics";

    const items = [
      ["Días completos", String(sched.dias_completos)],
      ["Puntualidad", `${sched.pct_puntualidad.toFixed(1)}%`],
      ["Retardos", String(sched.retardos)],
      [
        "Media llegada",
        `${sched.media_llegada} (${formatDelta(sched.media_delta_entrada)})`,
      ],
      ["Jornada media", sched.promedio_jornada],
      [
        "Descuento / Extra",
        `$${sched.total_descuento.toLocaleString("es-MX")} · ${sched.total_horas_extras}h`,
      ],
    ];

    for (const [term, def] of items) {
      const wrap = document.createElement("div");
      wrap.className = "comp-metric";
      const dt = document.createElement("dt");
      dt.textContent = term;
      const dd = document.createElement("dd");
      dd.textContent = def;
      wrap.append(dt, dd);
      dl.appendChild(wrap);
    }

    card.append(header, dl);
    grid.appendChild(card);
  }
}

function filterByPeriod(period) {
  const allRecords = state.report?.registros || [];
  const allMissing = state.report?.dias_faltantes_detalle || [];

  if (period === "all") {
    return { records: allRecords, missing: allMissing };
  }
  if (period === "3m" || period === "1m") {
    const months = [...new Set(allRecords.map((r) => r.mes))].sort();
    const monthSet = new Set(months.slice(period === "1m" ? -1 : -3));
    return {
      records: allRecords.filter((r) => monthSet.has(r.mes)),
      missing: allMissing.filter((m) => monthSet.has(m.mes)),
    };
  }
  return {
    records: allRecords.filter((r) => r.horario === period),
    missing: allMissing.filter((m) => m.horario === period),
  };
}

function renderKPIs(summary) {
  setText("kpi-score", `${summary.indice_puntualidad.toFixed(1)} / 100`);
  setText("kpi-score-sub", summary.estrellas_puntualidad);
  setText("kpi-ontime", `${summary.pct_puntualidad.toFixed(1)}%`);
  setText(
    "kpi-ontime-sub",
    `${summary.dias_a_tiempo} de ${summary.dias_completos} días completos`
  );
  setText("kpi-delta", formatDelta(summary.media_delta_entrada));
  setText(
    "kpi-delta-sub",
    `Mediana ${formatDelta(summary.mediana_delta_entrada)} · σ ${summary.std_dev_delta.toFixed(1)}m`
  );
  setText("kpi-late", String(summary.retardos));
  setText(
    "kpi-late-sub",
    `Descuento $${summary.total_descuento.toLocaleString("es-MX")} MXN`
  );
  setText("kpi-workday", summary.promedio_jornada);
  setText("kpi-workday-sub", `${summary.total_horas_extras} h extra acumuladas`);
  setText("kpi-streak", `${summary.racha_tiempo_max} d`);
  setText("kpi-streak-sub", `Racha tarde máx: ${summary.racha_tarde_max} d`);
}

function renderDetails(summary, records, missing) {
  const feedbackList = document.getElementById("feedback-list");
  if (feedbackList) {
    feedbackList.replaceChildren();
    for (const msg of summary.retroalimentacion) {
      const li = document.createElement("li");
      li.textContent = msg;
      feedbackList.appendChild(li);
    }
  }

  setText(
    "detail-early-rel",
    summary.mas_temprano_relativo
      ? `${summary.mas_temprano_relativo.fecha} · ${summary.mas_temprano_relativo.hora} (${formatDelta(summary.mas_temprano_relativo.delta_min)})`
      : "N/A"
  );
  setText(
    "detail-late-rel",
    summary.mas_tarde_relativo
      ? `${summary.mas_tarde_relativo.fecha} · ${summary.mas_tarde_relativo.hora} (${formatDelta(summary.mas_tarde_relativo.delta_min)})`
      : "N/A"
  );
  setText("detail-max-workday", summary.jornada_maxima);
  setText("detail-avg-clock", `${summary.media_llegada} → ${summary.media_salida}`);

  const totalHrs = Math.floor(summary.total_segundos_encerrado / 3600);
  const totalMins = Math.floor((summary.total_segundos_encerrado % 3600) / 60);
  setText("detail-total-hours", `${totalHrs.toLocaleString("es-MX")}h ${totalMins}m`);

  const incompleteRecs = records.filter((r) => r.estado === "Incompleto");
  setText("count-incomplete", String(incompleteRecs.length));
  const incContainer = document.getElementById("incomplete-chips");
  if (incContainer) {
    incContainer.replaceChildren();
    if (!incompleteRecs.length) {
      const span = document.createElement("span");
      span.className = "chip";
      span.textContent = "Sin registros incompletos";
      incContainer.appendChild(span);
    } else {
      for (const inc of incompleteRecs) {
        const span = document.createElement("span");
        span.className = "chip";
        span.textContent = `${inc.fecha} (${inc.entrada})`;
        incContainer.appendChild(span);
      }
    }
  }

  setText("count-missing", String(missing.length));
  const misContainer = document.getElementById("missing-chips");
  if (misContainer) {
    misContainer.replaceChildren();
    if (!missing.length) {
      const span = document.createElement("span");
      span.className = "chip";
      span.textContent = "Sin faltas en días hábiles";
      misContainer.appendChild(span);
    } else {
      for (const mis of missing) {
        const span = document.createElement("span");
        span.className = "chip";
        span.textContent = `${mis.fecha} (${mis.dia_semana.slice(0, 3)})`;
        misContainer.appendChild(span);
      }
    }
  }
}

function renderTable(records) {
  const tbody = document.getElementById("records-tbody");
  const emptyEl = document.getElementById("table-empty");
  const countEl = document.getElementById("table-count");
  if (!tbody) return;

  const tolerancia = state.report?.meta?.tolerancia_min ?? 10;
  const query = state.searchQuery.trim().toLowerCase();
  const filtered = records.filter((r) => {
    if (state.statusFilter !== "all" && r.estado !== state.statusFilter) return false;
    if (!query) return true;
    return (
      r.fecha.toLowerCase().includes(query) ||
      r.dia_semana.toLowerCase().includes(query) ||
      r.horario.toLowerCase().includes(query) ||
      r.estado.toLowerCase().includes(query)
    );
  });

  const ordered = [...filtered].reverse();
  tbody.replaceChildren();

  if (countEl) {
    countEl.textContent = `Mostrando ${ordered.length} de ${records.length} días`;
  }
  if (emptyEl) {
    emptyEl.classList.toggle("is-hidden", ordered.length > 0);
  }

  const fragment = document.createDocumentFragment();
  for (const r of ordered) {
    const tr = document.createElement("tr");

    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = r.fecha;
    tr.appendChild(th);

    const tdDay = document.createElement("td");
    tdDay.textContent = r.dia_semana;
    tr.appendChild(tdDay);

    const tdSched = document.createElement("td");
    tdSched.textContent = r.horario;
    tr.appendChild(tdSched);

    const tdIn = document.createElement("td");
    tdIn.textContent = r.entrada || "—";
    tr.appendChild(tdIn);

    const tdOut = document.createElement("td");
    tdOut.textContent = r.salida || "—";
    tr.appendChild(tdOut);

    const tdDelta = document.createElement("td");
    if (r.delta_entrada_min === null) {
      tdDelta.textContent = "—";
    } else {
      tdDelta.textContent = formatDelta(r.delta_entrada_min);
      if (r.delta_entrada_min <= 0) tdDelta.className = "delta-ok";
      else if (r.delta_entrada_min <= tolerancia) tdDelta.className = "delta-warn";
      else tdDelta.className = "delta-late";
    }
    tr.appendChild(tdDelta);

    const tdWork = document.createElement("td");
    tdWork.textContent =
      r.estado === "Incompleto" ? "Incompleto" : r.tiempo_encerrado_str;
    tr.appendChild(tdWork);

    const tdStatus = document.createElement("td");
    const badge = document.createElement("span");
    badge.className = "badge";
    if (r.estado === "Incompleto") {
      badge.classList.add("badge--incomplete");
      badge.textContent = "Incompleto";
    } else if (r.estado === "Retardo") {
      badge.classList.add("badge--late");
      badge.textContent = `Retardo ($${r.descuento})`;
    } else if (r.delta_entrada_min > 0) {
      badge.classList.add("badge--tolerance");
      badge.textContent = "Tolerancia";
    } else {
      badge.classList.add("badge--ok");
      badge.textContent = "A tiempo";
    }
    tdStatus.appendChild(badge);
    tr.appendChild(tdStatus);

    fragment.appendChild(tr);
  }

  tbody.appendChild(fragment);
}

function showChartFallbacks() {
  document.querySelectorAll(".chart-stage").forEach((stage) => {
    const canvas = stage.querySelector("canvas");
    if (canvas) canvas.classList.add("is-hidden");
    if (!stage.querySelector(".chart-fallback")) {
      const msg = document.createElement("p");
      msg.className = "chart-fallback";
      msg.textContent =
        "No se pudo cargar Chart.js (requiere conexión a internet para el CDN).";
      stage.appendChild(msg);
    }
  });
}

const scheduleReferencePlugin = {
  id: "scheduleReference",
  afterDatasetsDraw(chart, _args, opts) {
    if (!opts || !opts.enabled) return;
    const { ctx, chartArea, scales } = chart;
    if (!chartArea || !scales.y) return;

    ctx.save();
    ctx.font = "11px system-ui, sans-serif";

    const drawHorizontalLine = (value, label, color) => {
      const yPos = scales.y.getPixelForValue(value);
      if (yPos < chartArea.top || yPos > chartArea.bottom) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(chartArea.left, yPos);
      ctx.lineTo(chartArea.right, yPos);
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.textAlign = "right";
      ctx.textBaseline = "bottom";
      ctx.fillText(label, chartArea.right - 4, yPos - 3);
    };

    drawHorizontalLine(0, "Hora exacta (0m)", opts.okColor);
    if (opts.tolerancia > 0) {
      drawHorizontalLine(
        opts.tolerancia,
        `Tolerancia (+${opts.tolerancia}m)`,
        opts.warnColor
      );
    }

    if (Array.isArray(opts.cutovers) && scales.x) {
      for (const cut of opts.cutovers) {
        const xPos = scales.x.getPixelForValue(cut.index);
        if (xPos < chartArea.left || xPos > chartArea.right) continue;
        ctx.strokeStyle = opts.accentColor;
        ctx.lineWidth = 1.25;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(xPos, chartArea.top);
        ctx.lineTo(xPos, chartArea.bottom);
        ctx.stroke();

        ctx.fillStyle = opts.accentColor;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(
          cut.label,
          Math.min(xPos + 6, chartArea.right - 105),
          chartArea.top + 4
        );
      }
    }

    ctx.restore();
  },
};

function destroyChart(id) {
  if (chartInstances[id]) {
    chartInstances[id].destroy();
    delete chartInstances[id];
  }
}

function renderCharts(records) {
  if (typeof Chart === "undefined") {
    showChartFallbacks();
    return;
  }

  const tolerancia = state.report?.meta?.tolerancia_min ?? 10;
  const theme = readThemeColors();
  const gridColor = hexOrCssWithAlpha(theme.border, 0.9);
  Chart.defaults.color = theme.textMuted;
  Chart.defaults.borderColor = gridColor;
  Chart.defaults.font.family =
    'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  Chart.defaults.plugins.legend.labels.color = theme.text;
  Chart.defaults.plugins.tooltip.backgroundColor = theme.surface;
  Chart.defaults.plugins.tooltip.titleColor = theme.text;
  Chart.defaults.plugins.tooltip.bodyColor = theme.textMuted;
  Chart.defaults.plugins.tooltip.borderColor = theme.border;
  Chart.defaults.plugins.tooltip.borderWidth = 1;

  const complete = records.filter((r) => r.estado !== "Incompleto");

  // 1. Timeline chart
  destroyChart("timeline");
  const timelineCanvas = document.getElementById("chart-timeline");
  if (timelineCanvas) {
    const labels = complete.map((r) => r.fecha);
    const deltas = complete.map((r) => r.delta_entrada_min);
    const rolling = deltas.map((_, idx) => {
      const slice = deltas.slice(Math.max(0, idx - 9), idx + 1);
      const avg = slice.reduce((a, b) => a + b, 0) / slice.length;
      return Math.round(avg * 10) / 10;
    });
    const pointColors = complete.map((r) => {
      if (r.delta_entrada_min <= 0) return theme.ok;
      if (r.delta_entrada_min <= tolerancia) return theme.warn;
      return theme.late;
    });

    const cutovers = [];
    const schedulesCfg = state.report?.meta?.horarios_config || [];
    for (const sched of schedulesCfg) {
      if (!sched.desde_iso) continue;
      const hasBefore = complete.some((r) => r.fecha_iso < sched.desde_iso);
      const idx = complete.findIndex((r) => r.fecha_iso >= sched.desde_iso);
      if (hasBefore && idx >= 0) {
        cutovers.push({ index: idx, label: `Cambio a ${sched.entrada}` });
      }
    }

    chartInstances.timeline = new Chart(timelineCanvas, {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: "Media móvil (10 días)",
            data: rolling,
            borderColor: theme.accent,
            backgroundColor: theme.accent,
            borderWidth: 2,
            pointRadius: 0,
            tension: 0.3,
            order: 1,
          },
          {
            label: "Llegada diaria",
            data: deltas,
            showLine: false,
            pointRadius: 3.2,
            pointHoverRadius: 5,
            pointBackgroundColor: pointColors,
            pointBorderColor: pointColors,
            order: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: {
            position: "top",
            align: "end",
            labels: { boxWidth: 12, usePointStyle: true },
          },
          scheduleReference: {
            enabled: true,
            tolerancia,
            okColor: theme.ok,
            warnColor: theme.warn,
            accentColor: theme.accent,
            cutovers,
          },
          tooltip: {
            callbacks: {
              title(items) {
                const rec = complete[items[0].dataIndex];
                return rec ? `${rec.fecha} (${rec.dia_semana})` : "";
              },
              label(ctx) {
                if (ctx.datasetIndex === 0) {
                  return `Media móvil 10d: ${formatDelta(ctx.parsed.y)}`;
                }
                const rec = complete[ctx.dataIndex];
                return `Entrada ${rec.entrada} vs ${rec.hora_entrada_objetivo} (${formatDelta(rec.delta_entrada_min)})`;
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { maxTicksLimit: 10, maxRotation: 0 },
          },
          y: {
            title: { display: true, text: "Minutos vs entrada" },
            grid: { color: gridColor },
          },
        },
      },
      plugins: [scheduleReferencePlugin],
    });
  }

  // 2. Monthly stacked bar
  destroyChart("monthly");
  const monthlyCanvas = document.getElementById("chart-monthly");
  const monthMap = new Map();
  for (const r of complete) {
    if (!monthMap.has(r.mes)) {
      monthMap.set(r.mes, {
        mes: r.mes,
        etiqueta: r.mes_etiqueta,
        ok: 0,
        ret: 0,
        horasExtras: 0,
        jornadaSeg: 0,
        total: 0,
      });
    }
    const entry = monthMap.get(r.mes);
    entry.total += 1;
    if (r.estado === "A tiempo") entry.ok += 1;
    else if (r.estado === "Retardo") entry.ret += 1;
    entry.horasExtras += r.horas_extras;
    entry.jornadaSeg += r.tiempo_encerrado_segundos;
  }
  const monthlyArr = [...monthMap.values()].sort((a, b) =>
    a.mes.localeCompare(b.mes)
  );

  if (monthlyCanvas) {
    chartInstances.monthly = new Chart(monthlyCanvas, {
      type: "bar",
      data: {
        labels: monthlyArr.map((m) => m.etiqueta),
        datasets: [
          {
            label: "A tiempo",
            data: monthlyArr.map((m) => m.ok),
            backgroundColor: theme.ok,
            borderRadius: 3,
          },
          {
            label: "Retardo",
            data: monthlyArr.map((m) => m.ret),
            backgroundColor: theme.late,
            borderRadius: 3,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "top", align: "end", labels: { boxWidth: 12 } },
        },
        scales: {
          x: { stacked: true, grid: { display: false } },
          y: {
            stacked: true,
            beginAtZero: true,
            grid: { color: gridColor },
            ticks: { precision: 0 },
          },
        },
      },
    });
  }

  // 3. Weekday average arrival delta
  destroyChart("weekday");
  const weekdayCanvas = document.getElementById("chart-weekday");
  if (weekdayCanvas) {
    const weekdayStats = DIAS_SEMANA_LAB.map((name, idx) => {
      const subset = complete.filter((r) => r.dia_semana_idx === idx);
      const avg = subset.length
        ? subset.reduce((a, r) => a + r.delta_entrada_min, 0) / subset.length
        : 0;
      return { name, avg: Math.round(avg * 10) / 10, count: subset.length };
    });

    chartInstances.weekday = new Chart(weekdayCanvas, {
      type: "bar",
      data: {
        labels: weekdayStats.map((d) => d.name),
        datasets: [
          {
            label: "Desviación promedio (min)",
            data: weekdayStats.map((d) => d.avg),
            backgroundColor: weekdayStats.map((d) => {
              if (d.avg <= 0) return theme.ok;
              if (d.avg <= tolerancia) return theme.warn;
              return theme.late;
            }),
            borderRadius: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label(ctx) {
                const info = weekdayStats[ctx.dataIndex];
                return `${formatDelta(info.avg)} (${info.count} días)`;
              },
            },
          },
        },
        scales: {
          x: { grid: { display: false } },
          y: {
            title: { display: true, text: "Minutos promedio" },
            grid: { color: gridColor },
          },
        },
      },
    });
  }

  // 4. Pie chart: puntualidad, tolerancia y gravedad de retardos
  destroyChart("distribution");
  const distCanvas = document.getElementById("chart-distribution");
  if (distCanvas) {
    const slices = [
      { label: "A tiempo (≤ 0m)", count: 0, color: theme.ok },
      ...(tolerancia > 0
        ? [
            {
              label: `Tolerancia (+1 a +${tolerancia}m)`,
              count: 0,
              color: theme.warn,
            },
          ]
        : []),
      {
        label: `Retardo leve (+${tolerancia + 1} a +${tolerancia + 10}m)`,
        count: 0,
        color: theme.lateSoft,
      },
      {
        label: `Retardo moderado (+${tolerancia + 11} a +${tolerancia + 20}m)`,
        count: 0,
        color: theme.late,
      },
      {
        label: `Retardo grave (> +${tolerancia + 20}m)`,
        count: 0,
        color: theme.lateSevere,
      },
    ];

    for (const r of complete) {
      const d = r.delta_entrada_min;
      if (d <= 0) {
        slices[0].count += 1;
      } else if (tolerancia > 0 && d <= tolerancia) {
        slices[1].count += 1;
      } else if (d <= tolerancia + 10) {
        slices[slices.length - 3].count += 1;
      } else if (d <= tolerancia + 20) {
        slices[slices.length - 2].count += 1;
      } else {
        slices[slices.length - 1].count += 1;
      }
    }

    chartInstances.distribution = new Chart(distCanvas, {
      type: "pie",
      data: {
        labels: slices.map((s) => s.label),
        datasets: [
          {
            data: slices.map((s) => s.count),
            backgroundColor: slices.map((s) => s.color),
            borderColor: theme.surface,
            borderWidth: 2,
            hoverOffset: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: "right",
            labels: {
              boxWidth: 12,
              usePointStyle: true,
              color: theme.text,
            },
          },
          tooltip: {
            callbacks: {
              label(ctx) {
                const total = ctx.dataset.data.reduce((a, b) => a + b, 0);
                const count = ctx.parsed;
                const pct = total > 0 ? ((count / total) * 100).toFixed(1) : "0.0";
                return `${ctx.label}: ${count} días (${pct}%)`;
              },
            },
          },
        },
      },
    });
  }

  // 5. Mixed workday average hours + overtime hours
  destroyChart("workday");
  const workdayCanvas = document.getElementById("chart-workday");
  if (workdayCanvas) {
    const avgHrs = monthlyArr.map((m) =>
      m.total ? Math.round((m.jornadaSeg / m.total / 3600) * 100) / 100 : 0
    );
    const extraHrs = monthlyArr.map((m) => m.horasExtras);

    chartInstances.workday = new Chart(workdayCanvas, {
      data: {
        labels: monthlyArr.map((m) => m.etiqueta),
        datasets: [
          {
            type: "line",
            label: "Jornada promedio (h)",
            data: avgHrs,
            borderColor: theme.accent,
            backgroundColor: theme.accent,
            borderWidth: 2,
            tension: 0.25,
            yAxisID: "y",
          },
          {
            type: "bar",
            label: "Horas extra (h)",
            data: extraHrs,
            backgroundColor: hexOrCssWithAlpha(theme.accent, 0.28),
            borderColor: theme.accent,
            borderWidth: 1,
            borderRadius: 3,
            yAxisID: "y1",
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { position: "top", align: "end", labels: { boxWidth: 12 } },
        },
        scales: {
          x: { grid: { display: false } },
          y: {
            type: "linear",
            position: "left",
            title: { display: true, text: "Horas / día" },
            grid: { color: gridColor },
            suggestedMin: 7,
          },
          y1: {
            type: "linear",
            position: "right",
            beginAtZero: true,
            grid: { drawOnChartArea: false },
            title: { display: true, text: "Horas extra" },
            ticks: { precision: 0 },
          },
        },
      },
    });
  }
}

function updateDashboardView() {
  if (!state.report) return;
  const { records, missing } = filterByPeriod(state.activePeriod);
  const tolerancia = state.report.meta.tolerancia_min;
  const summary = computePeriodSummary(records, missing, tolerancia);
  renderKPIs(summary);
  renderDetails(summary, records, missing);
  renderCharts(records);
  renderTable(records);
}

function recomputeFromCurrentPdf() {
  if (!state.lastParsedPdf) return;
  state.report = analyzeAttendanceText(state.lastParsedPdf.text, state.config, {
    fileName: state.lastParsedPdf.fileName,
    totalPages: state.lastParsedPdf.totalPages,
  });

  if (state.report.meta.fechas_detectadas === 0) {
    setUploadStatus(
      "No se encontraron marcas en formato DD/MM/YYYY HH:MM dentro del PDF.",
      true
    );
    return;
  }

  document.getElementById("upload-section").hidden = true;
  document.getElementById("dashboard-root").hidden = false;

  renderHeaderMeta();
  renderPeriodFilters();
  renderComparisonSection();
  updateDashboardView();
}

async function handlePdfFile(file) {
  if (!file) return;
  setUploadStatus(`Abriendo ${file.name}...`);
  try {
    await defaultVacationsPromise;
    const buffer = await file.arrayBuffer();
    const { text, totalPages } = await extractTextFromPdfBuffer(
      buffer,
      (pageNum, numPages) => {
        setUploadStatus(`Leyendo página ${pageNum} de ${numPages}...`);
      }
    );

    const parsed = analyzeAttendanceText(text, state.config, {
      fileName: file.name,
      totalPages,
    });

    if (parsed.meta.fechas_detectadas === 0) {
      setUploadStatus(
        "El PDF no contiene fechas y horas reconocibles (formato esperado: DD/MM/YYYY HH:MM).",
        true
      );
      return;
    }

    state.lastParsedPdf = { text, fileName: file.name, totalPages };
    state.activePeriod = "all";
    setUploadStatus("");
    recomputeFromCurrentPdf();
  } catch (err) {
    setUploadStatus(
      `No se pudo leer el PDF (${err?.message || "error desconocido"}).`,
      true
    );
  }
}

function isoToDmy(isoStr) {
  if (!isoStr || !/^\d{4}-\d{2}-\d{2}$/.test(isoStr)) return "";
  const [y, m, d] = isoStr.split("-");
  return `${d}/${m}/${y}`;
}

function dmyToIso(dmyStr) {
  if (!dmyStr) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(dmyStr)) return dmyStr;
  const match = dmyStr.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
  if (!match) return "";
  return `${match[3]}-${match[2]}-${match[1]}`;
}

function createScheduleRowElement(sched, isBase, onRemove) {
  const row = document.createElement("div");
  row.className = "schedule-row";

  if (isBase) {
    const baseWrap = document.createElement("div");
    baseWrap.className = "field-label";
    baseWrap.textContent = "Vigencia";
    const badge = document.createElement("span");
    badge.className = "schedule-fixed-badge";
    badge.textContent = "Inicio del PDF";
    baseWrap.appendChild(badge);
    row.appendChild(baseWrap);
  } else {
    const dateLabel = document.createElement("label");
    dateLabel.className = "field-label";
    dateLabel.textContent = "A partir de";
    const dateInput = document.createElement("input");
    dateInput.type = "date";
    dateInput.className = "field-input cfg-sched-desde";
    dateInput.required = true;
    dateInput.value = dmyToIso(sched.desde);
    dateLabel.appendChild(dateInput);
    row.appendChild(dateLabel);
  }

  const inLabel = document.createElement("label");
  inLabel.className = "field-label";
  inLabel.textContent = "Entrada";
  const inInput = document.createElement("input");
  inInput.type = "time";
  inInput.className = "field-input cfg-sched-in";
  inInput.required = true;
  inInput.value = sched.entrada || "08:00";
  inLabel.appendChild(inInput);

  const outLabel = document.createElement("label");
  outLabel.className = "field-label";
  outLabel.textContent = "Salida";
  const outInput = document.createElement("input");
  outInput.type = "time";
  outInput.className = "field-input cfg-sched-out";
  outInput.required = true;
  outInput.value = sched.salida || "15:30";
  outLabel.appendChild(outInput);

  row.append(inLabel, outLabel);

  if (isBase) {
    const spacer = document.createElement("span");
    spacer.setAttribute("aria-hidden", "true");
    row.appendChild(spacer);
  } else {
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-danger-text btn-sm";
    delBtn.textContent = "Quitar";
    delBtn.addEventListener("click", () => onRemove(row));
    row.appendChild(delBtn);
  }

  return row;
}

function renderModalVacationsList() {
  const listEl = document.getElementById("cfg-vacations-list");
  const emptyEl = document.getElementById("cfg-vacations-empty");
  const summaryEl = document.getElementById("cfg-vacations-summary");
  const clearBtn = document.getElementById("cfg-clear-vacations");
  if (!listEl || !emptyEl || !summaryEl) return;

  const entries = state.modalVacationEntries;
  const rawJoined = entries.map((e) => e.raw).join("\n");
  const uniqueDays = parseVacationsText(rawJoined).size;

  summaryEl.textContent = `${entries.length} ${
    entries.length === 1 ? "registro" : "registros"
  } · ${uniqueDays} ${uniqueDays === 1 ? "día excluido" : "días excluidos"}`;

  if (clearBtn) {
    clearBtn.disabled = entries.length === 0;
  }

  listEl.hidden = entries.length === 0;
  emptyEl.hidden = entries.length > 0;
  listEl.replaceChildren();

  const fragment = document.createDocumentFragment();
  entries.forEach((entry, idx) => {
    const li = document.createElement("li");
    li.className = "vacation-item";

    const meta = document.createElement("div");
    meta.className = "vacation-item-meta";

    const dateSpan = document.createElement("span");
    dateSpan.className = "vacation-item-date";
    dateSpan.textContent = entry.label;

    const daysSpan = document.createElement("span");
    daysSpan.className = "vacation-item-days";
    daysSpan.textContent = `(${entry.daysCount} ${
      entry.daysCount === 1 ? "día" : "días"
    })`;

    meta.append(dateSpan, daysSpan);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-danger-text btn-sm";
    delBtn.textContent = "Quitar";
    delBtn.setAttribute("aria-label", `Eliminar descanso ${entry.label}`);
    delBtn.addEventListener("click", () => {
      state.modalVacationEntries.splice(idx, 1);
      renderModalVacationsList();
    });

    li.append(meta, delBtn);
    fragment.appendChild(li);
  });

  listEl.appendChild(fragment);
}

function populateConfigModal(configToShow) {
  const tolInput = document.getElementById("cfg-tolerance");
  const schedList = document.getElementById("cfg-schedules-list");
  if (!tolInput || !schedList) return;

  tolInput.value = String(configToShow.toleranciaMin ?? 10);
  state.modalVacationEntries = extractVacationEntries(
    configToShow.vacacionesText || ""
  );
  renderModalVacationsList();

  schedList.replaceChildren();
  const normalized = parseSchedules(configToShow.horarios);
  normalized.forEach((sched, idx) => {
    const row = createScheduleRowElement(sched, idx === 0, (r) => r.remove());
    schedList.appendChild(row);
  });
}

function readConfigFromModal() {
  const tolVal = Number(document.getElementById("cfg-tolerance")?.value);
  const toleranciaMin = Number.isFinite(tolVal) ? Math.max(0, tolVal) : 10;
  const vacText = state.modalVacationEntries.map((e) => e.raw).join("\n");

  const rows = [...document.querySelectorAll("#cfg-schedules-list .schedule-row")];
  const horarios = rows.map((row, idx) => {
    const desdeInput = row.querySelector(".cfg-sched-desde");
    const inInput = row.querySelector(".cfg-sched-in");
    const outInput = row.querySelector(".cfg-sched-out");
    return {
      desde: idx === 0 ? null : isoToDmy(desdeInput?.value || ""),
      entrada: inInput?.value || "08:00",
      salida: outInput?.value || "15:30",
    };
  });

  const sorted = parseSchedules(horarios).map((s) => ({
    desde: s.desde,
    entrada: s.entrada,
    salida: s.salida,
  }));

  return {
    toleranciaMin,
    horarios: sorted,
    vacacionesText: vacText,
    vacacionesCustomized: true,
  };
}

function openConfigModal() {
  const dialog = document.getElementById("config-dialog");
  if (!dialog) return;
  populateConfigModal(state.config);
  dialog.showModal();
}

function initDialogSupport() {
  const dialog = document.getElementById("config-dialog");
  if (!dialog) return;

  if (!("closedBy" in HTMLDialogElement.prototype)) {
    const outside = (e) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };
    let pressedOutside = false;
    dialog.addEventListener("pointerdown", (e) => {
      pressedOutside = outside(e);
    });
    dialog.addEventListener("pointerup", (e) => {
      if (pressedOutside && outside(e)) dialog.close();
    });
  }

  dialog.addEventListener("close", () => {
    const action = dialog.returnValue;
    dialog.returnValue = "";
    if (action === "save") {
      state.config = readConfigFromModal();
      saveConfig(state.config);
      renderHeaderMeta();
      recomputeFromCurrentPdf();
    }
  });
}

function initEventListeners() {
  const pdfInput = document.getElementById("pdf-file-input");
  const vacInput = document.getElementById("vacations-file-input");
  const dropzone = document.getElementById("dropzone");

  const triggerPdfPick = () => pdfInput?.click();

  document.getElementById("btn-upload-pdf")?.addEventListener("click", triggerPdfPick);
  document.getElementById("dropzone-btn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    triggerPdfPick();
  });

  if (dropzone) {
    dropzone.addEventListener("click", triggerPdfPick);
    dropzone.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        triggerPdfPick();
      }
    });
    dropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      dropzone.classList.add("is-dragover");
    });
    dropzone.addEventListener("dragleave", () => {
      dropzone.classList.remove("is-dragover");
    });
    dropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      dropzone.classList.remove("is-dragover");
      const file = e.dataTransfer?.files?.[0];
      if (file) handlePdfFile(file);
    });
  }

  pdfInput?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) handlePdfFile(file);
  });

  document.getElementById("btn-open-config")?.addEventListener("click", openConfigModal);
  document.getElementById("btn-edit-vacations")?.addEventListener("click", openConfigModal);

  document.getElementById("cfg-add-schedule")?.addEventListener("click", () => {
    const schedList = document.getElementById("cfg-schedules-list");
    if (!schedList) return;
    const row = createScheduleRowElement(
      { desde: "", entrada: "08:00", salida: "15:30" },
      false,
      (r) => r.remove()
    );
    schedList.appendChild(row);
  });

  document.getElementById("cfg-add-vac-range")?.addEventListener("click", () => {
    const startEl = document.getElementById("cfg-vac-start");
    const endEl = document.getElementById("cfg-vac-end");
    if (!startEl?.value) return;

    const startDmy = isoToDmy(startEl.value);
    const endDmy = endEl?.value ? isoToDmy(endEl.value) : "";
    const entry =
      endDmy && endEl.value >= startEl.value ? `${startDmy}-${endDmy}` : startDmy;

    const combined = [
      ...state.modalVacationEntries.map((e) => e.raw),
      entry,
    ].join("\n");
    state.modalVacationEntries = extractVacationEntries(combined);
    renderModalVacationsList();

    startEl.value = "";
    if (endEl) endEl.value = "";
  });

  document.getElementById("cfg-import-vac")?.addEventListener("click", () => {
    vacInput?.click();
  });

  vacInput?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const txt = await file.text();
    const combined = [
      ...state.modalVacationEntries.map((item) => item.raw),
      txt,
    ].join("\n");
    state.modalVacationEntries = extractVacationEntries(combined);
    renderModalVacationsList();
  });

  document.getElementById("cfg-clear-vacations")?.addEventListener("click", () => {
    state.modalVacationEntries = [];
    renderModalVacationsList();
  });

  document.getElementById("cfg-reset")?.addEventListener("click", () => {
    populateConfigModal(cloneDefaultConfig());
  });

  document.getElementById("table-search")?.addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    if (state.report) {
      const { records } = filterByPeriod(state.activePeriod);
      renderTable(records);
    }
  });

  document.getElementById("status-filter")?.addEventListener("change", (e) => {
    state.statusFilter = e.target.value;
    if (state.report) {
      const { records } = filterByPeriod(state.activePeriod);
      renderTable(records);
    }
  });

  const themeMedia = window.matchMedia("(prefers-color-scheme: dark)");
  themeMedia.addEventListener("change", () => {
    if (state.report) {
      const { records } = filterByPeriod(state.activePeriod);
      renderCharts(records);
    }
  });
}

async function loadDefaultVacations() {
  try {
    const res = await fetch("./vacaciones.txt", { cache: "no-cache" });
    if (!res.ok) return;
    const txt = await res.text();
    state.defaultVacationsText = txt;
    if (!state.config.vacacionesCustomized && !state.config.vacacionesText.trim()) {
      state.config.vacacionesText = txt;
      renderHeaderMeta();
      if (state.lastParsedPdf) {
        recomputeFromCurrentPdf();
      }
      const dialog = document.getElementById("config-dialog");
      if (dialog?.open && !state.modalVacationEntries.length) {
        state.modalVacationEntries = extractVacationEntries(txt);
        renderModalVacationsList();
      }
    }
  } catch {
    // Ignore offline or file:// fetch restrictions
  }
}

const defaultVacationsPromise = loadDefaultVacations();

initDialogSupport();
initEventListeners();
renderHeaderMeta();
