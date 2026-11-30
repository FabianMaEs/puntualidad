export const DIAS_SEMANA = [
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
  "Domingo",
];

export const MESES_CORTOS = [
  "",
  "Ene",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Jul",
  "Ago",
  "Sep",
  "Oct",
  "Nov",
  "Dic",
];

export const DEFAULT_CONFIG = {
  toleranciaMin: 10,
  horarios: [{ desde: null, entrada: "08:00", salida: "15:30" }],
  vacacionesText: "",
};

const PDFJS_MODULE_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/build/pdf.min.mjs";
const PDFJS_WORKER_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/build/pdf.worker.min.mjs";
const DAY_MS = 86_400_000;

export function timeStrToMinutes(timeStr) {
  const [h, m] = timeStr.split(":").map(Number);
  return h * 60 + m;
}

export function minutesToTimeStr(totalMinutes) {
  const rounded = Math.round(totalMinutes);
  const h = Math.floor(rounded / 60);
  const m = ((rounded % 60) + 60) % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function calculateMedian(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function calculateStdDev(values, mean) {
  if (values.length < 2) return 0;
  const variance =
    values.reduce((acc, x) => acc + (x - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

export function parseDateToken(token) {
  if (!token) return null;
  const clean = token.trim();
  let day;
  let month;
  let year;

  const dmy = clean.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
  const ymd = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dmy) {
    day = Number(dmy[1]);
    month = Number(dmy[2]);
    year = Number(dmy[3]);
  } else if (ymd) {
    year = Number(ymd[1]);
    month = Number(ymd[2]);
    day = Number(ymd[3]);
  } else {
    return null;
  }

  const utcMs = Date.UTC(year, month - 1, day);
  const dt = new Date(utcMs);
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }

  return buildDateInfoFromUtc(utcMs);
}

function buildDateInfoFromUtc(utcMs) {
  const dt = new Date(utcMs);
  const year = dt.getUTCFullYear();
  const month = dt.getUTCMonth() + 1;
  const day = dt.getUTCDate();
  const dd = String(day).padStart(2, "0");
  const mm = String(month).padStart(2, "0");
  const weekdayIdx = (dt.getUTCDay() + 6) % 7;
  return {
    utcMs,
    year,
    month,
    day,
    weekdayIdx,
    ddmmyyyy: `${dd}/${mm}/${year}`,
    iso: `${year}-${mm}-${dd}`,
    mes: `${year}-${mm}`,
    mesEtiqueta: `${MESES_CORTOS[month]} ${year}`,
    diaSemana: DIAS_SEMANA[weekdayIdx],
  };
}

const VACATION_RANGE_RE =
  /^(\d{2}[/-]\d{2}[/-]\d{4}|\d{4}-\d{2}-\d{2})\s*(?:al|to|-)\s*(\d{2}[/-]\d{2}[/-]\d{4}|\d{4}-\d{2}-\d{2})$/i;

function parseVacationLine(rawLine) {
  const line = rawLine.trim();
  if (!line || line.startsWith("#")) return null;

  const rangeMatch = line.match(VACATION_RANGE_RE);
  if (rangeMatch) {
    const start = parseDateToken(rangeMatch[1]);
    const end = parseDateToken(rangeMatch[2]);
    if (!start || !end || start.utcMs > end.utcMs) return null;
    return { start, end };
  }

  const single = parseDateToken(line);
  if (!single) return null;
  return { start: single, end: single };
}

export function extractVacationEntries(text) {
  if (!text) return [];
  const entriesByRaw = new Map();

  for (const rawLine of text.split(/\r?\n/)) {
    const parsed = parseVacationLine(rawLine);
    if (!parsed) continue;
    const { start, end } = parsed;
    const isSingle = start.iso === end.iso;
    const raw = isSingle ? start.ddmmyyyy : `${start.ddmmyyyy}-${end.ddmmyyyy}`;
    if (entriesByRaw.has(raw)) continue;

    entriesByRaw.set(raw, {
      raw,
      label: isSingle ? start.ddmmyyyy : `${start.ddmmyyyy} – ${end.ddmmyyyy}`,
      startIso: start.iso,
      endIso: end.iso,
      daysCount: Math.round((end.utcMs - start.utcMs) / DAY_MS) + 1,
    });
  }

  return [...entriesByRaw.values()].sort(
    (a, b) => a.startIso.localeCompare(b.startIso) || a.endIso.localeCompare(b.endIso)
  );
}

export function parseVacationsText(text) {
  const vacations = new Set();
  if (!text) return vacations;

  for (const rawLine of text.split(/\r?\n/)) {
    const parsed = parseVacationLine(rawLine);
    if (!parsed) continue;
    for (let ms = parsed.start.utcMs; ms <= parsed.end.utcMs; ms += DAY_MS) {
      vacations.add(buildDateInfoFromUtc(ms).ddmmyyyy);
    }
  }
  return vacations;
}

export function parseSchedules(horarios) {
  const source =
    Array.isArray(horarios) && horarios.length
      ? horarios
      : DEFAULT_CONFIG.horarios;

  const normalized = source.map((item) => {
    const desdeInfo = item.desde ? parseDateToken(item.desde) : null;
    const entrada = item.entrada || "08:00";
    const salida = item.salida || "15:30";
    return {
      desde: desdeInfo ? desdeInfo.ddmmyyyy : null,
      desdeIso: desdeInfo ? desdeInfo.iso : null,
      entrada,
      salida,
      entradaMin: timeStrToMinutes(entrada),
      salidaMin: timeStrToMinutes(salida),
      etiqueta: item.etiqueta || `${entrada}–${salida}`,
    };
  });

  normalized.sort((a, b) => {
    if (a.desdeIso === null && b.desdeIso === null) return 0;
    if (a.desdeIso === null) return -1;
    if (b.desdeIso === null) return 1;
    return a.desdeIso.localeCompare(b.desdeIso);
  });

  if (normalized[0].desdeIso !== null) {
    normalized[0].desde = null;
    normalized[0].desdeIso = null;
  }

  return normalized;
}

export function getScheduleForIsoDate(isoDate, parsedSchedules) {
  let active = parsedSchedules[0];
  for (const sched of parsedSchedules) {
    if (sched.desdeIso === null || isoDate >= sched.desdeIso) {
      active = sched;
    }
  }
  return active;
}

export function computePeriodSummary(records, missingWeekdays, toleranciaMin = 10) {
  const diasProcesados = records.length;
  const complete = records.filter((r) => r.estado !== "Incompleto");
  const incomplete = records.filter((r) => r.estado === "Incompleto");

  const diasCompletos = complete.length;
  const diasATiempo = complete.filter((r) => r.estado === "A tiempo").length;
  const retardos = complete.filter((r) => r.estado === "Retardo").length;
  const registrosIncompletos = incomplete.length;
  const ausencias = missingWeekdays.length;

  const pctPuntualidad =
    diasCompletos > 0
      ? Math.round((diasATiempo / diasCompletos) * 1000) / 10
      : 0;

  const totalDescuento = complete.reduce((acc, r) => acc + r.descuento, 0);
  const totalHorasExtras = complete.reduce((acc, r) => acc + r.horas_extras, 0);
  const totalSegundosEncerrado = complete.reduce(
    (acc, r) => acc + r.tiempo_encerrado_segundos,
    0
  );

  const llegadasMin = complete.map((r) => r.entrada_min);
  const salidasMin = complete.map((r) => r.salida_min);
  const deltasEntrada = complete.map((r) => r.delta_entrada_min);
  const jornadasSeg = complete.map((r) => r.tiempo_encerrado_segundos);

  const mediaLlegada = diasCompletos
    ? minutesToTimeStr(
        llegadasMin.reduce((a, b) => a + b, 0) / diasCompletos
      )
    : "N/A";
  const medianaLlegada = diasCompletos
    ? minutesToTimeStr(calculateMedian(llegadasMin))
    : "N/A";
  const mediaSalida = diasCompletos
    ? minutesToTimeStr(salidasMin.reduce((a, b) => a + b, 0) / diasCompletos)
    : "N/A";
  const medianaSalida = diasCompletos
    ? minutesToTimeStr(calculateMedian(salidasMin))
    : "N/A";

  let mediaDeltaEntrada = 0;
  let medianaDeltaEntrada = 0;
  let stdDevDelta = 0;
  if (deltasEntrada.length) {
    const avgDelta =
      deltasEntrada.reduce((a, b) => a + b, 0) / deltasEntrada.length;
    mediaDeltaEntrada = Math.round(avgDelta * 10) / 10;
    medianaDeltaEntrada = Math.round(calculateMedian(deltasEntrada) * 10) / 10;
    stdDevDelta =
      Math.round(calculateStdDev(deltasEntrada, avgDelta) * 10) / 10;
  }

  const avgJornadaSeg = jornadasSeg.length
    ? jornadasSeg.reduce((a, b) => a + b, 0) / jornadasSeg.length
    : 0;
  let promedioJornada = "N/A";
  let promedioJornadaHoras = 0;
  if (jornadasSeg.length) {
    const totalMin = Math.round(avgJornadaSeg / 60);
    promedioJornada = `${Math.floor(totalMin / 60)}h ${totalMin % 60}m`;
    promedioJornadaHoras = Math.round((avgJornadaSeg / 3600) * 100) / 100;
  }

  let jornadaMaximaSegundos = 0;
  let jornadaMaximaFecha = null;
  let jornadaMaxima = "N/A";
  let masTemprano = null;
  let masTarde = null;
  let masTempranoRelativo = null;
  let masTardeRelativo = null;

  if (complete.length) {
    const maxRec = complete.reduce(
      (best, r) =>
        r.tiempo_encerrado_segundos > best.tiempo_encerrado_segundos ? r : best,
      complete[0]
    );
    jornadaMaximaSegundos = maxRec.tiempo_encerrado_segundos;
    jornadaMaximaFecha = maxRec.fecha;
    const jh = Math.floor(jornadaMaximaSegundos / 3600);
    const jm = Math.floor((jornadaMaximaSegundos % 3600) / 60);
    jornadaMaxima = `${jh}h ${jm}m (${jornadaMaximaFecha})`;

    const earlyRaw = complete.reduce(
      (best, r) => (r.entrada_min < best.entrada_min ? r : best),
      complete[0]
    );
    const lateRaw = complete.reduce(
      (best, r) => (r.entrada_min > best.entrada_min ? r : best),
      complete[0]
    );
    masTemprano = [earlyRaw.fecha, earlyRaw.entrada];
    masTarde = [lateRaw.fecha, lateRaw.entrada];

    const earlyRel = complete.reduce(
      (best, r) => (r.delta_entrada_min < best.delta_entrada_min ? r : best),
      complete[0]
    );
    const lateRel = complete.reduce(
      (best, r) => (r.delta_entrada_min > best.delta_entrada_min ? r : best),
      complete[0]
    );
    masTempranoRelativo = {
      fecha: earlyRel.fecha,
      hora: earlyRel.entrada,
      delta_min: earlyRel.delta_entrada_min,
      horario: earlyRel.horario,
    };
    masTardeRelativo = {
      fecha: lateRel.fecha,
      hora: lateRel.entrada,
      delta_min: lateRel.delta_entrada_min,
      horario: lateRel.horario,
    };
  }

  let rachaTiempoAct = 0;
  let rachaTiempoMax = 0;
  let rachaTardeAct = 0;
  let rachaTardeMax = 0;

  for (const rec of records) {
    if (rec.estado === "Incompleto") {
      rachaTiempoMax = Math.max(rachaTiempoMax, rachaTiempoAct);
      rachaTiempoAct = 0;
      rachaTardeMax = Math.max(rachaTardeMax, rachaTardeAct);
      rachaTardeAct = 0;
    } else if (rec.estado === "A tiempo") {
      rachaTiempoAct += 1;
      rachaTardeMax = Math.max(rachaTardeMax, rachaTardeAct);
      rachaTardeAct = 0;
    } else {
      rachaTardeAct += 1;
      rachaTiempoMax = Math.max(rachaTiempoMax, rachaTiempoAct);
      rachaTiempoAct = 0;
    }
  }
  rachaTiempoMax = Math.max(rachaTiempoMax, rachaTiempoAct);
  rachaTardeMax = Math.max(rachaTardeMax, rachaTardeAct);

  let puntuacion = pctPuntualidad;
  puntuacion -= Math.min(
    15,
    (ausencias / Math.max(1, diasCompletos + ausencias)) * 100
  );
  puntuacion -= Math.min(
    10,
    (registrosIncompletos / Math.max(1, diasProcesados)) * 50
  );
  if (stdDevDelta > 15) puntuacion -= 5;
  else if (stdDevDelta > 8) puntuacion -= 2;
  puntuacion += Math.min(5, totalHorasExtras * 0.25);
  puntuacion = Math.round(Math.max(0, Math.min(100, puntuacion)) * 10) / 10;

  let estrellas = "★☆☆☆☆ Crítico";
  let nivel = "Crítico";
  if (puntuacion >= 90) {
    estrellas = "★★★★★ Excelente";
    nivel = "Excelente";
  } else if (puntuacion >= 80) {
    estrellas = "★★★★☆ Bueno";
    nivel = "Bueno";
  } else if (puntuacion >= 65) {
    estrellas = "★★★☆☆ Aceptable";
    nivel = "Aceptable";
  } else if (puntuacion >= 50) {
    estrellas = "★★☆☆☆ Requiere mejora";
    nivel = "Requiere mejora";
  }

  const feedbacks = [];
  if (diasCompletos > 0) {
    feedbacks.push(
      `Llegas a tiempo el ${pctPuntualidad.toFixed(1)}% de los días completos (${diasATiempo} de ${diasCompletos}).`
    );
    const sign = mediaDeltaEntrada > 0 ? "+" : "";
    feedbacks.push(
      `En promedio llegas ${sign}${mediaDeltaEntrada.toFixed(1)} min respecto a tu hora de entrada (tolerancia ${toleranciaMin} min).`
    );
  } else {
    feedbacks.push("No hay suficientes días completos registrados.");
  }

  if (stdDevDelta <= 5) {
    feedbacks.push("Tu horario de llegada respecto al turno es muy consistente.");
  } else if (stdDevDelta <= 12) {
    feedbacks.push(
      `Variación moderada en llegadas (desviación de ${stdDevDelta.toFixed(1)} min).`
    );
  } else {
    feedbacks.push(
      `Variación alta en llegadas (desviación de ${stdDevDelta.toFixed(1)} min).`
    );
  }

  if (retardos === 0) {
    feedbacks.push("Sin retardos en el periodo.");
  } else if (retardos === 1) {
    feedbacks.push("Solo 1 retardo en el periodo.");
  } else {
    feedbacks.push(
      `${retardos} retardos acumulados (descuento estimado: $${totalDescuento} MXN).`
    );
  }

  return {
    dias_procesados: diasProcesados,
    dias_completos: diasCompletos,
    dias_a_tiempo: diasATiempo,
    retardos,
    registros_incompletos: registrosIncompletos,
    ausencias,
    pct_puntualidad: pctPuntualidad,
    total_descuento: totalDescuento,
    total_horas_extras: totalHorasExtras,
    total_segundos_encerrado: totalSegundosEncerrado,
    media_llegada: mediaLlegada,
    mediana_llegada: medianaLlegada,
    media_salida: mediaSalida,
    mediana_salida: medianaSalida,
    media_delta_entrada: mediaDeltaEntrada,
    mediana_delta_entrada: medianaDeltaEntrada,
    std_dev_delta: stdDevDelta,
    promedio_jornada: promedioJornada,
    promedio_jornada_horas: promedioJornadaHoras,
    jornada_maxima: jornadaMaxima,
    jornada_maxima_segundos: jornadaMaximaSegundos,
    jornada_maxima_fecha: jornadaMaximaFecha,
    racha_tiempo_max: rachaTiempoMax,
    racha_tarde_max: rachaTardeMax,
    mas_temprano: masTemprano,
    mas_tarde: masTarde,
    mas_temprano_relativo: masTempranoRelativo,
    mas_tarde_relativo: masTardeRelativo,
    indice_puntualidad: puntuacion,
    estrellas_puntualidad: estrellas,
    nivel_puntualidad: nivel,
    retroalimentacion: feedbacks,
  };
}

export function analyzeAttendanceText(
  rawText,
  config = DEFAULT_CONFIG,
  metaExtras = {}
) {
  const toleranciaMin = Number.isFinite(Number(config?.toleranciaMin))
    ? Math.max(0, Number(config.toleranciaMin))
    : DEFAULT_CONFIG.toleranciaMin;
  const parsedSchedules = parseSchedules(config?.horarios);
  const vacations = parseVacationsText(config?.vacacionesText || "");

  const pattern = /(\d{2}[/-]\d{2}[/-]\d{4})\s+(\d{2}:\d{2})/g;
  const daysData = new Map();

  let match;
  while ((match = pattern.exec(rawText)) !== null) {
    const cleanDate = match[1].replaceAll("-", "/");
    const timeStr = match[2];
    if (!daysData.has(cleanDate)) {
      daysData.set(cleanDate, new Set());
    }
    daysData.get(cleanDate).add(timeStr);
  }

  const parsedDates = [];
  for (const dateStr of daysData.keys()) {
    const info = parseDateToken(dateStr);
    if (info) parsedDates.push(info);
  }
  parsedDates.sort((a, b) => a.iso.localeCompare(b.iso));

  const records = [];
  const incompleteDays = [];

  for (const info of parsedDates) {
    const times = [...daysData.get(info.ddmmyyyy)].sort();
    if (!times.length) continue;

    const sched = getScheduleForIsoDate(info.iso, parsedSchedules);
    const baseRecord = {
      fecha: info.ddmmyyyy,
      fecha_iso: info.iso,
      mes: info.mes,
      mes_etiqueta: info.mesEtiqueta,
      dia_semana: info.diaSemana,
      dia_semana_idx: info.weekdayIdx,
      es_fin_semana: info.weekdayIdx >= 5,
      horario: sched.etiqueta,
      hora_entrada_objetivo: sched.entrada,
      hora_salida_objetivo: sched.salida,
      target_entrada_min: sched.entradaMin,
      target_salida_min: sched.salidaMin,
    };

    if (times.length === 1) {
      const singleTime = times[0];
      incompleteDays.push([info.ddmmyyyy, singleTime]);
      records.push({
        ...baseRecord,
        entrada: singleTime,
        salida: null,
        chequeos: 1,
        entrada_min: timeStrToMinutes(singleTime),
        salida_min: null,
        delta_entrada_min: null,
        delta_salida_min: null,
        minutos_tarde: 0,
        descuento: 0,
        horas_extras: 0,
        tiempo_encerrado_segundos: 0,
        tiempo_encerrado_str: "Incompleto (1 huella)",
        estado: "Incompleto",
      });
      continue;
    }

    const entradaStr = times[0];
    const salidaStr = times[times.length - 1];
    const entMin = timeStrToMinutes(entradaStr);
    const salMin = timeStrToMinutes(salidaStr);

    const deltaEnt = entMin - sched.entradaMin;
    const deltaSal = salMin - sched.salidaMin;
    const minutosTarde = Math.max(0, deltaEnt);
    const isLate = minutosTarde > toleranciaMin;
    const descuento = isLate ? minutosTarde : 0;
    const estado = isLate ? "Retardo" : "A tiempo";
    const horasExtras =
      salMin > sched.salidaMin
        ? Math.floor((salMin - sched.salidaMin) / 60)
        : 0;

    const segundosEncerrado = Math.max(0, (salMin - entMin) * 60);
    const hoursEnc = Math.floor(segundosEncerrado / 3600);
    const minsEnc = Math.floor((segundosEncerrado % 3600) / 60);

    records.push({
      ...baseRecord,
      entrada: entradaStr,
      salida: salidaStr,
      chequeos: times.length,
      entrada_min: entMin,
      salida_min: salMin,
      delta_entrada_min: deltaEnt,
      delta_salida_min: deltaSal,
      minutos_tarde: minutosTarde,
      descuento,
      horas_extras: horasExtras,
      tiempo_encerrado_segundos: segundosEncerrado,
      tiempo_encerrado_str: `${hoursEnc}h ${minsEnc}m`,
      estado,
    });
  }

  const missingWeekdays = [];
  const diasFaltantesDetalle = [];

  if (parsedDates.length) {
    const startMs = parsedDates[0].utcMs;
    const endMs = parsedDates[parsedDates.length - 1].utcMs;
    for (let ms = startMs; ms <= endMs; ms += DAY_MS) {
      const curr = buildDateInfoFromUtc(ms);
      if (
        curr.weekdayIdx < 5 &&
        !daysData.has(curr.ddmmyyyy) &&
        !vacations.has(curr.ddmmyyyy)
      ) {
        const sched = getScheduleForIsoDate(curr.iso, parsedSchedules);
        missingWeekdays.push(curr.ddmmyyyy);
        diasFaltantesDetalle.push({
          fecha: curr.ddmmyyyy,
          fecha_iso: curr.iso,
          mes: curr.mes,
          dia_semana: curr.diaSemana,
          horario: sched.etiqueta,
        });
      }
    }
  }

  const resumen = computePeriodSummary(records, missingWeekdays, toleranciaMin);

  const porHorario = parsedSchedules.map((sched) => {
    const schedRecords = records.filter((r) => r.horario === sched.etiqueta);
    const schedMissing = diasFaltantesDetalle
      .filter((d) => d.horario === sched.etiqueta)
      .map((d) => d.fecha);
    const schedSummary = computePeriodSummary(
      schedRecords,
      schedMissing,
      toleranciaMin
    );
    return {
      ...schedSummary,
      etiqueta: sched.etiqueta,
      desde: sched.desde,
      desde_iso: sched.desdeIso,
      entrada_objetivo: sched.entrada,
      salida_objetivo: sched.salida,
    };
  });

  const monthlyGroups = new Map();
  for (const rec of records) {
    if (!monthlyGroups.has(rec.mes)) {
      monthlyGroups.set(rec.mes, []);
    }
    monthlyGroups.get(rec.mes).push(rec);
  }

  const porMes = [...monthlyGroups.keys()].sort().map((mesKey) => {
    const mRecs = monthlyGroups.get(mesKey);
    const mComp = mRecs.filter((r) => r.estado !== "Incompleto");
    const mOk = mComp.filter((r) => r.estado === "A tiempo").length;
    const mRet = mComp.filter((r) => r.estado === "Retardo").length;
    const mCnt = mComp.length;
    return {
      mes: mesKey,
      etiqueta: mRecs[0].mes_etiqueta,
      dias_completos: mCnt,
      dias_a_tiempo: mOk,
      retardos: mRet,
      pct_puntualidad: mCnt ? Math.round((mOk / mCnt) * 1000) / 10 : 0,
      avg_delta_entrada: mCnt
        ? Math.round(
            (mComp.reduce((a, r) => a + r.delta_entrada_min, 0) / mCnt) * 10
          ) / 10
        : 0,
      descuento: mComp.reduce((a, r) => a + r.descuento, 0),
      horas_extras: mComp.reduce((a, r) => a + r.horas_extras, 0),
      avg_jornada_horas: mCnt
        ? Math.round(
            (mComp.reduce((a, r) => a + r.tiempo_encerrado_segundos, 0) /
              mCnt /
              3600) *
              100
          ) / 100
        : 0,
    };
  });

  const porDiaSemana = [0, 1, 2, 3, 4].map((idx) => {
    const dComp = records.filter(
      (r) => r.dia_semana_idx === idx && r.estado !== "Incompleto"
    );
    const dCnt = dComp.length;
    const dOk = dComp.filter((r) => r.estado === "A tiempo").length;
    return {
      dia: DIAS_SEMANA[idx],
      dia_semana_idx: idx,
      dias_completos: dCnt,
      avg_delta_entrada: dCnt
        ? Math.round(
            (dComp.reduce((a, r) => a + r.delta_entrada_min, 0) / dCnt) * 10
          ) / 10
        : 0,
      pct_puntualidad: dCnt ? Math.round((dOk / dCnt) * 1000) / 10 : 0,
      avg_jornada_horas: dCnt
        ? Math.round(
            (dComp.reduce((a, r) => a + r.tiempo_encerrado_segundos, 0) /
              dCnt /
              3600) *
              100
          ) / 100
        : 0,
    };
  });

  const now = new Date();
  const generadoEn = `${String(now.getDate()).padStart(2, "0")}/${String(
    now.getMonth() + 1
  ).padStart(2, "0")}/${now.getFullYear()} ${String(now.getHours()).padStart(
    2,
    "0"
  )}:${String(now.getMinutes()).padStart(2, "0")}`;

  const meta = {
    pdf_nombre: metaExtras.fileName || "asistencia.pdf",
    generado_en: generadoEn,
    fecha_inicio: parsedDates.length ? parsedDates[0].ddmmyyyy : null,
    fecha_fin: parsedDates.length
      ? parsedDates[parsedDates.length - 1].ddmmyyyy
      : null,
    total_paginas: metaExtras.totalPages || 0,
    fechas_detectadas: parsedDates.length,
    tolerancia_min: toleranciaMin,
    total_dias_vacaciones_excluidos: vacations.size,
    horarios_config: parsedSchedules.map((s) => ({
      desde: s.desde,
      desde_iso: s.desdeIso,
      entrada: s.entrada,
      salida: s.salida,
      etiqueta: s.etiqueta,
    })),
  };

  return {
    meta,
    resumen,
    por_horario: porHorario,
    por_mes: porMes,
    por_dia_semana: porDiaSemana,
    registros: records,
    dias_incompletos_lista: incompleteDays,
    dias_faltantes_registro: missingWeekdays,
    dias_faltantes_detalle: diasFaltantesDetalle,
  };
}

export async function extractTextFromPdfBuffer(arrayBuffer, onProgress) {
  const pdfjsLib = await import(PDFJS_MODULE_URL);
  pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;

  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;
  const pages = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
    if (typeof onProgress === "function") {
      onProgress(pageNum, pdf.numPages);
    }
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    let pageText = "";
    for (const item of content.items) {
      pageText += item.str + (item.hasEOL ? "\n" : " ");
    }
    pages.push(pageText);
  }

  return {
    text: pages.join("\n"),
    totalPages: pdf.numPages,
  };
}
