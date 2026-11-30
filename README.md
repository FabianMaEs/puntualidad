# Puntualidad

Analizador minimalista de asistencias y puntualidad a partir de reportes PDF, ejecutado 100% en el navegador (sin servidor ni envío de archivos).

## Características

- **Lectura local de PDF** con [PDF.js](https://mozilla.github.io/pdf.js/): extrae marcas `DD/MM/YYYY HH:MM` y detecta automáticamente el rango de fechas.
- **Múltiples tramos horarios**: permite configurar cambios de horario a partir de una fecha y ajusta los retardos y horas extra respecto al turno vigente.
- **Periodos de descanso / vacaciones**: editable por días sueltos, rangos o importando un `.txt`; la configuración se guarda en `localStorage`.
- **Gráficas interactivas con Chart.js**: evolución diaria con media móvil, comparativa mensual, promedio por día laboral, pastel de gravedad de retardos y horas extra.
