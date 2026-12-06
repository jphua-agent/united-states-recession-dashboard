/* ==========================================================================
   United States Macroeconomic & Recession Forecasting Dashboard
   Interactive Visualization Engine (Chart.js v4 + Custom NBER Annotations)
   ========================================================================== */

(function () {
  "use strict";

  const STATE = {
    data: null,
    theme: "light", // "light" | "dark"
    years: 50,
    customWindow: null, // { start: "YYYY-MM-DD", end: "YYYY-MM-DD", label: string } | null
    showFan: true,
    showRecessions: true,
    charts: new Map(),
  };

  /* ------------------------------------------------------------------------
     Theme Palettes (Editorial Light & Institutional Dark)
     ------------------------------------------------------------------------ */
  const PALETTES = {
    light: {
      primary: "#173b5e",
      primaryFill: "rgba(23, 59, 94, 0.11)",
      secondary: "#b02e23",
      secondaryFill: "rgba(176, 46, 35, 0.10)",
      tertiary: "#19684e",
      tertiaryFill: "rgba(25, 104, 78, 0.10)",
      quaternary: "#945d12",
      barPositive: "rgba(23, 59, 94, 0.72)",
      barNegative: "rgba(176, 46, 35, 0.78)",
      fanFill90: "rgba(23, 59, 94, 0.13)",
      fanFill50: "rgba(23, 59, 94, 0.27)",
      fanMedian: "#173b5e",
      fanBackdrop: "rgba(23, 59, 94, 0.035)",
      fanDivider: "rgba(23, 59, 94, 0.36)",
      grid: "#e8e5dc",
      axisText: "#5a626d",
      thresholdLine: "#b02e23",
      thresholdNeutral: "#68707a",
      thresholdPillBg: "rgba(255, 255, 255, 0.88)",
      recessionFill: "rgba(176, 46, 35, 0.10)",
      crosshair: "rgba(20, 23, 26, 0.25)",
      tooltipBg: "#14171a",
      tooltipFg: "#ffffff",
      tooltipBorder: "#2d333b",
      dashSecondary: [],
      dashTertiary: [5, 4],
    },
    dark: {
      primary: "#6cb0e8",
      primaryFill: "rgba(108, 176, 232, 0.14)",
      secondary: "#e87066",
      secondaryFill: "rgba(232, 112, 102, 0.12)",
      tertiary: "#4ec49b",
      tertiaryFill: "rgba(78, 196, 155, 0.12)",
      quaternary: "#ebb454",
      barPositive: "rgba(108, 176, 232, 0.76)",
      barNegative: "rgba(232, 112, 102, 0.82)",
      fanFill90: "rgba(108, 176, 232, 0.15)",
      fanFill50: "rgba(108, 176, 232, 0.30)",
      fanMedian: "#8bc1ed",
      fanBackdrop: "rgba(108, 176, 232, 0.05)",
      fanDivider: "rgba(139, 193, 237, 0.42)",
      grid: "#252c35",
      axisText: "#9aa4b2",
      thresholdLine: "#e87066",
      thresholdNeutral: "#8c96a4",
      thresholdPillBg: "rgba(21, 25, 30, 0.90)",
      recessionFill: "rgba(232, 112, 102, 0.13)",
      crosshair: "rgba(236, 238, 241, 0.28)",
      tooltipBg: "#0b0d10",
      tooltipFg: "#eceef1",
      tooltipBorder: "#343d49",
      dashSecondary: [],
      dashTertiary: [5, 4],
    },
  };

  /* ------------------------------------------------------------------------
     Custom Chart.js Plugin: NBER Recession Bands, Forecast Zone, Thresholds
     ------------------------------------------------------------------------ */
  const macroAnnotationsPlugin = {
    id: "macroAnnotations",
    beforeDatasetsDraw(chart, _args, pluginOptions) {
      const { ctx, chartArea, scales } = chart;
      if (!chartArea || !scales.x) return;
      const palette = PALETTES[STATE.theme];
      const xScale = scales.x;

      // 1. NBER Recession Vertical Bands
      if (STATE.showRecessions && STATE.data && STATE.data.recessions) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(chartArea.left, chartArea.top, chartArea.width, chartArea.height);
        ctx.clip();

        ctx.fillStyle = palette.recessionFill;

        for (const rec of STATE.data.recessions) {
          const x1 = xScale.getPixelForValue(new Date(rec.start + "T00:00:00").getTime());
          const x2 = xScale.getPixelForValue(new Date(rec.end + "T00:00:00").getTime());
          if (x2 < chartArea.left || x1 > chartArea.right) continue;
          const left = Math.max(chartArea.left, x1);
          const right = Math.min(chartArea.right, x2);
          if (right > left) {
            ctx.fillRect(left, chartArea.top, right - left, chartArea.height);
          }
        }
        ctx.restore();
      }

      // 2. 12-Month Forecast Horizon Backdrop & Divider
      const fanAnchorTs = pluginOptions && pluginOptions.fanAnchorTs;
      if (STATE.showFan && !STATE.customWindow && fanAnchorTs) {
        const anchorX = xScale.getPixelForValue(fanAnchorTs);
        if (anchorX > chartArea.left && anchorX < chartArea.right) {
          ctx.save();
          ctx.fillStyle = palette.fanBackdrop;
          ctx.fillRect(anchorX, chartArea.top, chartArea.right - anchorX, chartArea.height);

          ctx.beginPath();
          ctx.setLineDash([3, 3]);
          ctx.lineWidth = 1.1;
          ctx.strokeStyle = palette.fanDivider;
          ctx.moveTo(anchorX, chartArea.top);
          ctx.lineTo(anchorX, chartArea.bottom);
          ctx.stroke();

          if (chartArea.right - anchorX >= 56) {
            ctx.font = '600 9.5px "IBM Plex Mono", monospace';
            ctx.fillStyle = palette.fanMedian;
            ctx.textAlign = "right";
            ctx.textBaseline = "top";
            ctx.fillText("12M FAN", chartArea.right - 4, chartArea.top + 4);
          }
          ctx.restore();
        }
      }
    },
    afterDatasetsDraw(chart, _args, pluginOptions) {
      const { ctx, chartArea, scales, tooltip } = chart;
      if (!chartArea || !scales.y) return;
      const palette = PALETTES[STATE.theme];

      // 2. Horizontal Threshold Lines
      const thresholds = (pluginOptions && pluginOptions.thresholds) || [];
      if (thresholds.length) {
        const yScale = scales.y;
        ctx.save();
        ctx.font = '500 10px "IBM Plex Mono", monospace';
        ctx.textAlign = "left";
        ctx.textBaseline = "bottom";

        for (const th of thresholds) {
          const yPx = yScale.getPixelForValue(th.value);
          if (yPx < chartArea.top || yPx > chartArea.bottom) continue;
          ctx.beginPath();
          ctx.setLineDash(th.solid ? [] : [4, 4]);
          ctx.lineWidth = th.strong ? 1.4 : 1;
          ctx.strokeStyle = th.alert ? palette.thresholdLine : palette.thresholdNeutral;
          ctx.moveTo(chartArea.left, yPx);
          ctx.lineTo(chartArea.right, yPx);
          ctx.stroke();

          if (th.label) {
            const textW = ctx.measureText(th.label).width;
            const padX = 4;
            const labelX = chartArea.left + 6;
            const labelY = Math.max(chartArea.top + 13, yPx - 3);
            ctx.fillStyle = palette.thresholdPillBg;
            ctx.fillRect(labelX - padX, labelY - 11, textW + padX * 2, 12);
            ctx.fillStyle = th.alert ? palette.thresholdLine : palette.thresholdNeutral;
            ctx.fillText(th.label, labelX, labelY);
          }
        }
        ctx.restore();
      }

      // 3. Vertical Hover Crosshair
      if (tooltip && tooltip.getActiveElements && tooltip.getActiveElements().length > 0) {
        const activeX = tooltip.getActiveElements()[0].element.x;
        if (activeX >= chartArea.left && activeX <= chartArea.right) {
          ctx.save();
          ctx.beginPath();
          ctx.setLineDash([3, 3]);
          ctx.lineWidth = 1;
          ctx.strokeStyle = palette.crosshair;
          ctx.moveTo(activeX, chartArea.top);
          ctx.lineTo(activeX, chartArea.bottom);
          ctx.stroke();
          ctx.restore();
        }
      }
    },
  };

  /* ------------------------------------------------------------------------
     Formatting & Date Helpers
     ------------------------------------------------------------------------ */
  function fmtNum(val, decimals = 2, suffix = "", showSign = false) {
    if (val === null || val === undefined || Number.isNaN(val)) return "--";
    const sign = showSign && val > 0 ? "+" : "";
    return `${sign}${Number(val).toFixed(decimals)}${suffix}`;
  }

  function fmtCurrency(val) {
    if (val === null || val === undefined) return "--";
    return "$" + Math.round(val).toLocaleString("en-US");
  }

  function fmtOrdinal(val) {
    const n = Math.round(val);
    const mod100 = n % 100;
    if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
    const suffix = { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th";
    return `${n}${suffix}`;
  }

  function fmtDateShort(iso) {
    if (!iso) return "--";
    const d = new Date(iso + "T00:00:00");
    return d.toLocaleDateString("en-US", { year: "numeric", month: "short" });
  }

  function fmtDateFull(iso) {
    if (!iso) return "--";
    const d = new Date(iso + "T00:00:00");
    return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
  }

  function getActiveWindow() {
    if (STATE.customWindow) {
      return {
        min: new Date(STATE.customWindow.start + "T00:00:00").getTime(),
        max: new Date(STATE.customWindow.end + "T00:00:00").getTime(),
      };
    }
    const now = new Date();
    const minDate = new Date(now.getFullYear() - STATE.years, now.getMonth(), 1);
    return {
      min: minDate.getTime(),
      max: now.getTime(),
    };
  }

  function filterSeries(points, windowBounds) {
    if (!points) return [];
    const out = [];
    for (let i = 0; i < points.length; i++) {
      const ts = new Date(points[i][0] + "T00:00:00").getTime();
      if (ts >= windowBounds.min && ts <= windowBounds.max) {
        out.push({ x: ts, y: points[i][1] });
      }
    }
    return out;
  }

  function setBadge(el, status, customText) {
    el.className = `badge badge-${status}`;
    const defaults = {
      expansion: "Expansion",
      watch: "Watch",
      warning: "Warning",
    };
    el.textContent = customText || defaults[status] || status;
  }

  /* ------------------------------------------------------------------------
     Populate Executive KPI Strip, Risk Gauge, Scorecard, & Recessions Table
     ------------------------------------------------------------------------ */
  function renderStaticMetrics() {
    const { metadata, scorecard, forecast, series, recessions } = STATE.data;

    // Header timestamp
    const genDate = new Date(metadata.generated_at_utc);
    document.getElementById("meta-updated").textContent = genDate.toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });

    // KPI 1: 12M Recession Prob
    const prob = forecast.latest_probability_pct;
    document.getElementById("kpi-prob-val").textContent = `${prob.toFixed(1)}%`;
    document.getElementById("kpi-prob-date").textContent = fmtDateShort(forecast.latest_date);
    const probStatus = prob >= 50 ? "warning" : prob >= 30 ? "watch" : "expansion";
    const probLabel = prob >= 50 ? "High Risk" : prob >= 30 ? "Elevated" : "Low Risk";
    setBadge(document.getElementById("kpi-prob-badge"), probStatus, probLabel);

    // KPI 2: Composite Risk Score
    const compScore = scorecard.composite_risk_score;
    document.getElementById("kpi-risk-val").textContent = `${compScore.toFixed(1)}/100`;
    document.getElementById("kpi-risk-counts").textContent =
      `${scorecard.counts.warning} warn · ${scorecard.counts.watch} watch`;
    const compStatus = compScore >= 62 ? "warning" : compScore >= 40 ? "watch" : "expansion";
    setBadge(document.getElementById("kpi-risk-badge"), compStatus, scorecard.regime.split(" ")[0]);

    // KPI 3: Real GDP Growth & GDPNow
    const gdpLat = series.A191RL1Q225SBEA.latest;
    const gdpNow = series.GDPNOW.latest;
    document.getElementById("kpi-gdp-val").textContent = fmtNum(gdpLat.value, 1, "%", true);
    document.getElementById("kpi-gdp-sub").textContent = `BEA ${fmtDateShort(gdpLat.date)}`;
    document.getElementById("kpi-gdpnow-sub").textContent = `GDPNow: ${fmtNum(gdpNow.value, 1, "%", true)}`;

    // KPI 4: Real GDP per Capita
    const gdppcLat = series.A939RX0Q048SBEA.latest;
    const gdppcYoy = series.GDP_PC_YOY.latest;
    document.getElementById("kpi-gdppc-val").textContent = fmtCurrency(gdppcLat.value);
    document.getElementById("kpi-gdppc-date").textContent = fmtDateShort(gdppcLat.date);
    document.getElementById("kpi-gdppc-yoy").textContent = `YoY: ${fmtNum(gdppcYoy.value, 1, "%", true)}`;

    // KPI 5: Unemployment U-3 / U-6
    const u3 = series.UNRATE.latest;
    const u6 = series.U6RATE.latest;
    document.getElementById("kpi-unemp-val").textContent = `${u3.value.toFixed(1)}%`;
    document.getElementById("kpi-unemp-date").textContent = fmtDateShort(u3.date);
    document.getElementById("kpi-u6-sub").textContent = `U-6: ${u6.value.toFixed(1)}%`;

    // KPI 6: Sahm Rule
    const sahm = series.SAHMREALTIME.latest;
    document.getElementById("kpi-sahm-val").textContent = fmtNum(sahm.value, 2, " pp", true);
    document.getElementById("kpi-sahm-date").textContent = fmtDateShort(sahm.date);
    const sahmStatus = sahm.value >= 0.5 ? "warning" : sahm.value >= 0.3 ? "watch" : "expansion";
    setBadge(
      document.getElementById("kpi-sahm-badge"),
      sahmStatus,
      sahm.value >= 0.5 ? "Triggered" : sahm.value >= 0.3 ? "Watch" : "Clear"
    );

    // Forecast panel header & Risk Gauge
    document.getElementById("read-forecast").textContent = `${prob.toFixed(1)}%`;
    document.getElementById("read-forecast-date").textContent =
      `Chauvet-Piger: ${series.RECPROUSM156N.latest.value.toFixed(1)}%`;
    document.getElementById("forecast-auc-note").textContent =
      `50-Year Logistic Model AUC: ${forecast.in_sample_auc.toFixed(3)} (n=${forecast.training_samples} months)`;

    document.getElementById("gauge-score-num").textContent = compScore.toFixed(1);
    document.getElementById("gauge-bar-fill").style.width = `${Math.min(100, Math.max(0, compScore))}%`;
    document.getElementById("gauge-counts-text").textContent =
      `${scorecard.counts.expansion} Expansion · ${scorecard.counts.watch} Watch · ${scorecard.counts.warning} Warning`;
    setBadge(document.getElementById("panel-regime-badge"), compStatus, scorecard.regime);

    // Factor contributions list
    const factorRoot = document.getElementById("factor-contributions");
    factorRoot.innerHTML = "";
    const maxAbs = Math.max(
      1.0,
      ...forecast.factors.map((f) => Math.abs(f.risk_contribution))
    );
    for (const f of forecast.factors) {
      const row = document.createElement("div");
      row.className = "factor-row";
      const contrib = f.risk_contribution;
      const pctWidth = Math.min(48, (Math.abs(contrib) / maxAbs) * 48);
      const isUp = contrib >= 0;
      const leftPos = isUp ? 50 : 50 - pctWidth;

      row.innerHTML = `
        <span class="factor-name">${f.feature}</span>
        <span class="factor-val">${fmtNum(f.raw_value, 2)} (${fmtNum(contrib, 2, "", true)})</span>
        <div class="factor-bar-bg">
          <div class="factor-bar-mid"></div>
          <div class="factor-bar-seg ${isUp ? "risk-up" : "risk-down"}" style="left:${leftPos}%;width:${pctWidth}%;"></div>
        </div>
      `;
      factorRoot.appendChild(row);
    }

    // Panel latest readings
    document.getElementById("read-yields").textContent =
      `10Y-3M: ${fmtNum(series.T10Y3M.latest.value, 2, " pp", true)}`;
    document.getElementById("read-yields-date").textContent =
      `10Y-2Y: ${fmtNum(series.T10Y2Y.latest.value, 2, " pp", true)} (${fmtDateFull(series.T10Y3M.latest.date)})`;

    document.getElementById("read-credit").textContent =
      `HY OAS: ${series.BAMLH0A0HYM2.latest.value.toFixed(2)}%`;
    document.getElementById("read-credit-date").textContent =
      `Baa-10Y: ${series.BAA10YM.latest.value.toFixed(2)}%`;

    document.getElementById("read-sloos").textContent =
      `Large: ${fmtNum(series.DRTSCILM.latest.value, 1, "%", true)}`;
    document.getElementById("read-sloos-date").textContent =
      `Small: ${fmtNum(series.DRTSCIS.latest.value, 1, "%", true)} (${fmtDateShort(series.DRTSCILM.latest.date)})`;

    document.getElementById("read-sentiment").textContent =
      `ICE: ${series.UMICH_ICE.latest.value.toFixed(1)}`;
    document.getElementById("read-sentiment-date").textContent =
      `Sentiment: ${series.UMCSENT.latest.value.toFixed(1)} (${fmtDateShort(series.UMICH_ICE.latest.date)})`;

    document.getElementById("read-cli").textContent = series.USALOLITOAASTSAM.latest.value.toFixed(2);
    document.getElementById("read-cli-date").textContent = fmtDateShort(series.USALOLITOAASTSAM.latest.date);

    document.getElementById("read-permits").textContent =
      `${Math.round(series.PERMIT.latest.value).toLocaleString("en-US")}K`;
    document.getElementById("read-permits-date").textContent =
      `1-Unit: ${Math.round(series.PERMIT1.latest.value).toLocaleString("en-US")}K (${fmtDateShort(series.PERMIT.latest.date)})`;

    document.getElementById("read-mfg").textContent =
      fmtNum(series.GACDFSA066MSFRBPHI.latest.value, 1, "", true);
    document.getElementById("read-mfg-date").textContent =
      `New Orders: ${fmtNum(series.NOCDFSA066MSFRBPHI.latest.value, 1, "", true)} (${fmtDateShort(series.GACDFSA066MSFRBPHI.latest.date)})`;

    document.getElementById("read-activity").textContent =
      `Services: ${fmtNum(series.SRVPRD_YOY.latest.value, 1, "%", true)}`;
    document.getElementById("read-activity-date").textContent =
      `Mfg Output: ${fmtNum(series.IPMAN_YOY.latest.value, 1, "%", true)}`;

    document.getElementById("read-unemp").textContent =
      `U-3: ${u3.value.toFixed(1)}% · U-6: ${u6.value.toFixed(1)}%`;
    document.getElementById("read-unemp-date").textContent = fmtDateShort(u3.date);

    document.getElementById("read-sahm").textContent = fmtNum(sahm.value, 2, " pp", true);
    document.getElementById("read-sahm-date").textContent = fmtDateShort(sahm.date);

    document.getElementById("read-claims").textContent = `${Math.round(series.ICSA.latest.value)}K`;
    document.getElementById("read-claims-date").textContent =
      `4W Avg: ${Math.round(series.IC4WSA.latest.value)}K (${fmtDateFull(series.ICSA.latest.date)})`;

    document.getElementById("read-slack").textContent =
      `${series.U6_U3_SPREAD.latest.value.toFixed(1)} pp`;
    document.getElementById("read-slack-date").textContent = fmtDateShort(series.U6_U3_SPREAD.latest.date);

    document.getElementById("read-gdp").textContent =
      `${fmtNum(gdpLat.value, 1, "%", true)} SAAR`;
    document.getElementById("read-gdp-date").textContent =
      `YoY: ${fmtNum(series.GDPC1_YOY.latest.value, 1, "%", true)} · GDPNow: ${fmtNum(gdpNow.value, 1, "%", true)}`;

    document.getElementById("read-gdppc").textContent = fmtCurrency(gdppcLat.value);
    document.getElementById("read-gdppc-date").textContent =
      `YoY: ${fmtNum(gdppcYoy.value, 1, "%", true)} (${fmtDateShort(gdppcLat.date)})`;

    // Scorecard table
    const scTbody = document.getElementById("scorecard-tbody");
    scTbody.innerHTML = "";
    for (const item of scorecard.items) {
      const tr = document.createElement("tr");
      const deltaStr =
        item.yoy_delta !== null ? fmtNum(item.yoy_delta, 2, "", true) : "--";
      tr.innerHTML = `
        <td><strong>${item.label}</strong></td>
        <td>${item.category}</td>
        <td class="num">${fmtNum(item.latest_value, 2)} ${item.unit}</td>
        <td class="num">${deltaStr}</td>
        <td class="num">${fmtOrdinal(item.percentile_50y)}</td>
        <td class="mono" style="font-size:0.78rem;">${item.threshold}</td>
        <td class="mono" style="font-size:0.78rem;">${fmtDateShort(item.latest_date)}</td>
        <td><span class="badge badge-${item.status}">${item.status}</span></td>
      `;
      scTbody.appendChild(tr);
    }

    // Historical Recessions Table + Cycle Zoom Dropdown
    const recTbody = document.getElementById("recessions-tbody");
    const zoomSelect = document.getElementById("cycle-zoom-select");
    recTbody.innerHTML = "";
    zoomSelect.innerHTML = '<option value="">Cycle Zoom: Full Window</option>';

    for (let i = recessions.length - 1; i >= 0; i--) {
      const rec = recessions[i];
      const opt = document.createElement("option");
      opt.value = `${rec.start}|${rec.end}|${rec.name}`;
      opt.textContent = `Cycle: ${rec.name}`;
      zoomSelect.appendChild(opt);

      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td><strong>${rec.name}</strong></td>
        <td class="mono">${fmtDateShort(rec.start)}</td>
        <td class="mono">${fmtDateShort(rec.end)}</td>
        <td class="num">${rec.duration_months} mo</td>
        <td class="num">${rec.peak_unemployment !== null ? rec.peak_unemployment.toFixed(1) + "%" : "--"}</td>
        <td class="num">${rec.gdp_peak_to_trough_pct !== null ? rec.gdp_peak_to_trough_pct.toFixed(2) + "%" : "--"}</td>
        <td class="num"><button type="button" class="zoom-btn" data-rec-start="${rec.start}" data-rec-end="${rec.end}" data-rec-name="${rec.name}">Inspect Cycle</button></td>
      `;
      recTbody.appendChild(tr);
    }

    recTbody.addEventListener("click", (e) => {
      const btn = e.target.closest(".zoom-btn");
      if (!btn) return;
      zoomToRecessionCycle(btn.dataset.recStart, btn.dataset.recEnd, btn.dataset.recName);
      document.getElementById("forecast").scrollIntoView({ behavior: "smooth" });
    });
  }

  /* ------------------------------------------------------------------------
     Chart Definitions & Rendering
     ------------------------------------------------------------------------ */
  function buildChartConfigs() {
    const p = PALETTES[STATE.theme];
    const s = STATE.data.series;
    const w = getActiveWindow();
    const isCovidFocused =
      STATE.customWindow && STATE.customWindow.start.startsWith("2018");

    return [
      {
        id: "chart-forecast",
        datasets: [
          {
            label: "12M Forecast Probability (%)",
            data: filterSeries(STATE.data.forecast.series, w),
            borderColor: p.primary,
            backgroundColor: p.primaryFill,
            fill: true,
            borderWidth: 2,
            pointRadius: 0,
            tension: 0.15,
          },
          {
            label: "Chauvet-Piger Smoothed Prob. (%)",
            data: filterSeries(s.RECPROUSM156N.data, w),
            borderColor: p.secondary,
            borderDash: p.dashSecondary,
            fill: false,
            borderWidth: 1.6,
            pointRadius: 0,
            tension: 0.1,
          },
        ],
        yMin: 0,
        yMax: 100,
        yTickSuffix: "%",
        thresholds: [
          { value: 30, label: "30% Watch", alert: false },
          { value: 50, label: "50% High Risk", alert: true },
        ],
      },
      {
        id: "chart-yields",
        datasets: [
          {
            label: "10Y − 3M Spread",
            data: filterSeries(s.T10Y3M.data, w),
            borderColor: p.primary,
            borderWidth: 1.9,
            pointRadius: 0,
          },
          {
            label: "10Y − 2Y Spread",
            data: filterSeries(s.T10Y2Y.data, w),
            borderColor: p.secondary,
            borderDash: p.dashSecondary,
            borderWidth: 1.5,
            pointRadius: 0,
          },
          {
            label: "10Y − Fed Funds",
            data: filterSeries(s.T10YFF.data, w),
            borderColor: p.tertiary,
            borderDash: p.dashTertiary,
            borderWidth: 1.35,
            pointRadius: 0,
          },
        ],
        yTickSuffix: "%",
        thresholds: [{ value: 0, label: "0.00 Inversion", alert: true, strong: true }],
      },
      {
        id: "chart-credit",
        datasets: [
          {
            label: "Moody's Baa − 10Y Treasury (50Y)",
            data: filterSeries(s.BAA10YM.data, w),
            borderColor: p.primary,
            backgroundColor: p.primaryFill,
            fill: true,
            borderWidth: 1.9,
            pointRadius: 0,
          },
          {
            label: "ICE BofA High-Yield OAS (Recent)",
            data: filterSeries(s.BAMLH0A0HYM2.data, w),
            borderColor: p.secondary,
            borderDash: p.dashSecondary,
            borderWidth: 2,
            pointRadius: 0,
          },
        ],
        yMin: 0,
        yTickSuffix: "%",
        thresholds: [{ value: 3.0, label: "3.0% Baa Stress", alert: true }],
      },
      {
        id: "chart-sloos",
        datasets: [
          {
            label: "Large & Mid-Market C&I Tightening (%)",
            data: filterSeries(s.DRTSCILM.data, w),
            borderColor: p.primary,
            backgroundColor: p.primaryFill,
            fill: true,
            borderWidth: 2,
            pointRadius: 0,
          },
          {
            label: "Small Firm C&I Tightening (%)",
            data: filterSeries(s.DRTSCIS.data, w),
            borderColor: p.secondary,
            borderDash: p.dashSecondary,
            borderWidth: 1.6,
            pointRadius: 0,
          },
        ],
        yTickSuffix: "%",
        thresholds: [
          { value: 0, label: "0% Neutral", alert: false, solid: true },
          { value: 25, label: "25% Tight Credit", alert: true },
        ],
      },
      {
        id: "chart-sentiment",
        datasets: [
          {
            label: "UMich Consumer Expectations (ICE)",
            data: filterSeries(s.UMICH_ICE.data, w),
            borderColor: p.primary,
            borderWidth: 1.9,
            pointRadius: 0,
          },
          {
            label: "UMich Consumer Sentiment (UMCSENT)",
            data: filterSeries(s.UMCSENT.data, w),
            borderColor: p.secondary,
            borderDash: p.dashSecondary,
            borderWidth: 1.5,
            pointRadius: 0,
          },
        ],
        thresholds: [{ value: 65, label: "65 Pessimism Zone", alert: true }],
      },
      {
        id: "chart-cli",
        datasets: [
          {
            label: "OECD Composite Leading Indicator (U.S.)",
            data: filterSeries(s.USALOLITOAASTSAM.data, w),
            borderColor: p.primary,
            backgroundColor: p.primaryFill,
            fill: true,
            borderWidth: 2,
            pointRadius: 0,
          },
        ],
        thresholds: [{ value: 100, label: "100 Long-Run Trend", alert: true, strong: true }],
      },
      {
        id: "chart-permits",
        datasets: [
          {
            label: "Total Building Permits (K, SAAR)",
            data: filterSeries(s.PERMIT.data, w),
            borderColor: p.primary,
            backgroundColor: p.primaryFill,
            fill: true,
            borderWidth: 1.9,
            pointRadius: 0,
          },
          {
            label: "Single-Family Permits (K, SAAR)",
            data: filterSeries(s.PERMIT1.data, w),
            borderColor: p.secondary,
            borderDash: p.dashSecondary,
            borderWidth: 1.5,
            pointRadius: 0,
          },
        ],
        yMin: 0,
        yTickSuffix: "K",
      },
      {
        id: "chart-mfg",
        datasets: [
          {
            label: "Philly Fed Mfg Outlook",
            data: filterSeries(s.GACDFSA066MSFRBPHI.data, w),
            borderColor: p.primary,
            borderWidth: 1.8,
            pointRadius: 0,
          },
          {
            label: "Philly Fed New Orders",
            data: filterSeries(s.NOCDFSA066MSFRBPHI.data, w),
            borderColor: p.secondary,
            borderDash: p.dashSecondary,
            borderWidth: 1.4,
            pointRadius: 0,
          },
        ],
        thresholds: [{ value: 0, label: "0 Contraction", alert: true, strong: true }],
      },
      {
        id: "chart-activity",
        datasets: [
          {
            label: "Service-Providing Payrolls (YoY %)",
            data: filterSeries(s.SRVPRD_YOY.data, w),
            borderColor: p.primary,
            borderWidth: 2,
            pointRadius: 0,
          },
          {
            label: "Manufacturing Output (YoY %)",
            data: filterSeries(s.IPMAN_YOY.data, w),
            borderColor: p.secondary,
            borderDash: p.dashSecondary,
            borderWidth: 1.6,
            pointRadius: 0,
          },
        ],
        yTickSuffix: "%",
        thresholds: [{ value: 0, label: "0% Contraction", alert: true, strong: true }],
      },
      {
        id: "chart-unemp",
        datasets: [
          {
            label: "Unemployment Rate (U-3)",
            data: filterSeries(s.UNRATE.data, w),
            borderColor: p.primary,
            borderWidth: 2,
            pointRadius: 0,
          },
          {
            label: "Underemployment Rate (U-6)",
            data: filterSeries(s.U6RATE.data, w),
            borderColor: p.secondary,
            borderDash: p.dashSecondary,
            borderWidth: 1.8,
            pointRadius: 0,
          },
        ],
        yMin: 0,
        yTickSuffix: "%",
      },
      {
        id: "chart-sahm",
        datasets: [
          {
            label: "Sahm Rule Indicator (pp)",
            data: filterSeries(s.SAHMREALTIME.data, w),
            borderColor: p.primary,
            backgroundColor: p.primaryFill,
            fill: true,
            borderWidth: 2,
            pointRadius: 0,
          },
        ],
        yMin: -1,
        yMax: isCovidFocused ? undefined : 5,
        yTickSuffix: " pp",
        thresholds: [{ value: 0.5, label: "0.50 Recession Trigger", alert: true, strong: true }],
      },
      {
        id: "chart-claims",
        datasets: [
          {
            label: "4-Week Moving Average (K)",
            data: filterSeries(s.IC4WSA.data, w),
            borderColor: p.primary,
            borderWidth: 2,
            pointRadius: 0,
          },
          {
            label: "Weekly Initial Claims (K)",
            data: filterSeries(s.ICSA.data, w),
            borderColor: p.secondary,
            borderDash: p.dashSecondary,
            borderWidth: 1.1,
            pointRadius: 0,
          },
        ],
        yMin: 0,
        yMax: isCovidFocused ? undefined : 900,
        yTickSuffix: "K",
      },
      {
        id: "chart-slack",
        datasets: [
          {
            label: "U-6 Minus U-3 Labor Slack (pp)",
            data: filterSeries(s.U6_U3_SPREAD.data, w),
            borderColor: p.primary,
            backgroundColor: p.primaryFill,
            fill: true,
            borderWidth: 2,
            pointRadius: 0,
          },
        ],
        yMin: 0,
        yTickSuffix: " pp",
      },
      {
        id: "chart-gdp",
        datasets: [
          {
            type: "bar",
            label: "Real GDP QoQ SAAR (%)",
            data: filterSeries(s.A191RL1Q225SBEA.data, w),
            backgroundColor: (ctx) => {
              const v = ctx.raw ? ctx.raw.y : 0;
              return v < 0 ? p.barNegative : p.barPositive;
            },
            borderWidth: 0,
            barPercentage: 0.85,
            categoryPercentage: 0.9,
          },
          {
            type: "line",
            label: "Real GDP YoY (%)",
            data: filterSeries(s.GDPC1_YOY.data, w),
            borderColor: p.secondary,
            borderDash: p.dashSecondary,
            borderWidth: 2,
            pointRadius: 0,
          },
          {
            type: "line",
            label: "Atlanta Fed GDPNow (%)",
            data: filterSeries(s.GDPNOW.data.slice(-1), w),
            borderColor: p.tertiary,
            backgroundColor: p.tertiary,
            pointRadius: 5,
            pointHoverRadius: 7,
            showLine: false,
          },
        ],
        yMin: isCovidFocused ? undefined : -10,
        yMax: isCovidFocused ? undefined : 12,
        yTickSuffix: "%",
        thresholds: [{ value: 0, label: "0% Contraction", alert: true, strong: true }],
      },
      {
        id: "chart-gdppc",
        datasets: [
          {
            label: "Real GDP per Capita (Chained 2017 $)",
            data: filterSeries(s.A939RX0Q048SBEA.data, w),
            borderColor: p.primary,
            backgroundColor: p.primaryFill,
            fill: true,
            borderWidth: 2,
            pointRadius: 0,
          },
        ],
        yTickPrefix: "$",
        yCompactCurrency: true,
      },
    ];
  }

  const CHART_FAN_MAP = {
    "chart-forecast": "FORECAST_PROB",
    "chart-yields": "T10Y3M",
    "chart-credit": "BAA10YM",
    "chart-sloos": "DRTSCILM",
    "chart-sentiment": "UMICH_ICE",
    "chart-cli": "USALOLITOAASTSAM",
    "chart-permits": "PERMIT",
    "chart-mfg": "GACDFSA066MSFRBPHI",
    "chart-activity": "SRVPRD_YOY",
    "chart-unemp": "UNRATE",
    "chart-sahm": "SAHMREALTIME",
    "chart-claims": "IC4WSA",
    "chart-slack": "U6_U3_SPREAD",
    "chart-gdp": "GDPC1_YOY",
    "chart-gdppc": "A939RX0Q048SBEA",
  };

  function formatChartValue(v, cfg) {
    if (v === null || v === undefined || Number.isNaN(v)) return "--";
    if (cfg.yCompactCurrency) {
      return "$" + Math.round(v).toLocaleString("en-US");
    }
    const dec = cfg.yTickSuffix === "K" ? 0 : 2;
    return `${cfg.yTickPrefix || ""}${Number(v).toFixed(dec)}${cfg.yTickSuffix || ""}`;
  }

  function buildFanDatasets(fanObj, palette) {
    const pts = fanObj.points;
    const toSeries = (colIdx) =>
      pts.map((row) => ({
        x: new Date(row[0] + "T00:00:00").getTime(),
        y: row[colIdx],
      }));

    // Lookup map by timestamp for clean consolidated fan tooltips
    const byTs = new Map();
    for (const row of pts) {
      const ts = new Date(row[0] + "T00:00:00").getTime();
      byTs.set(ts, { p05: row[1], p25: row[2], p50: row[3], p75: row[4], p95: row[5] });
    }

    const datasets = [
      {
        type: "line",
        label: "90% Upper",
        data: toSeries(5),
        borderWidth: 0,
        pointRadius: 0,
        pointHoverRadius: 0,
        fill: false,
        tension: 0.2,
        _hideLegend: true,
        _fanAux: true,
      },
      {
        type: "line",
        label: "90% Interval",
        data: toSeries(1),
        borderWidth: 0,
        pointRadius: 0,
        pointHoverRadius: 0,
        backgroundColor: palette.fanFill90,
        fill: "-1",
        tension: 0.2,
        _hideLegend: true,
        _fanAux: true,
      },
      {
        type: "line",
        label: "50% Upper",
        data: toSeries(4),
        borderWidth: 0,
        pointRadius: 0,
        pointHoverRadius: 0,
        fill: false,
        tension: 0.2,
        _hideLegend: true,
        _fanAux: true,
      },
      {
        type: "line",
        label: "50% Interval",
        data: toSeries(2),
        borderWidth: 0,
        pointRadius: 0,
        pointHoverRadius: 0,
        backgroundColor: palette.fanFill50,
        fill: "-1",
        tension: 0.2,
        _hideLegend: true,
        _fanAux: true,
      },
      {
        type: "line",
        label: "12M Forecast (50% / 90% Fan)",
        data: toSeries(3),
        borderColor: palette.fanMedian,
        borderDash: [5, 4],
        borderWidth: 2,
        pointRadius: 0,
        pointHoverRadius: 4,
        fill: false,
        tension: 0.2,
        _fanMedian: true,
        _fanLookup: byTs,
      },
    ];

    const anchorTs = new Date(pts[0][0] + "T00:00:00").getTime();
    const endTs = new Date(pts[pts.length - 1][0] + "T00:00:00").getTime();
    return { datasets, anchorTs, endTs, lastRow: pts[pts.length - 1] };
  }

  function updatePanelFanFooter(canvas, cfg, fanLastRow) {
    const panel = canvas.closest(".panel");
    if (!panel) return;
    const foot = panel.querySelector(".panel-foot");
    if (!foot) return;

    let pill = foot.querySelector(".fan-foot-pill");
    if (!STATE.showFan || STATE.customWindow || !fanLastRow) {
      if (pill) pill.remove();
      return;
    }
    if (!pill) {
      pill = document.createElement("span");
      pill.className = "fan-foot-pill";
      foot.appendChild(pill);
    }
    const med = formatChartValue(fanLastRow[3], cfg);
    const lo90 = formatChartValue(fanLastRow[1], cfg);
    const hi90 = formatChartValue(fanLastRow[5], cfg);
    pill.textContent = `12M Fan (${fmtDateShort(fanLastRow[0])}): ${med} [${lo90}–${hi90} 90% CI]`;
  }

  let interactionRegistered = false;
  function ensureMacroTimeInteraction() {
    if (interactionRegistered || typeof Chart === "undefined") return;
    Chart.Interaction.modes.macroTime = function (chart, e) {
      const xScale = chart.scales && chart.scales.x;
      if (!xScale) return [];
      const cursorTs = xScale.getValueForPixel(e.x);
      if (cursorTs === undefined || Number.isNaN(cursorTs)) return [];

      const pluginOpts =
        (chart.options.plugins && chart.options.plugins.macroAnnotations) || {};
      const fanAnchorTs = pluginOpts.fanAnchorTs || null;
      const inForecastZone = Boolean(fanAnchorTs && cursorTs > fanAnchorTs);

      // Tolerance proportional to visible span so sparse series (e.g. quarterly) match nearby cursor dates
      const spanMs = Math.max(1, xScale.max - xScale.min);
      const maxGapMs = Math.max(45 * 24 * 60 * 60 * 1000, spanMs * 0.04);

      const items = [];
      const datasets = chart.data.datasets || [];
      for (let dsIdx = 0; dsIdx < datasets.length; dsIdx++) {
        const ds = datasets[dsIdx];
        if (!chart.isDatasetVisible(dsIdx)) continue;
        if (ds._fanAux) continue;
        if (inForecastZone && !ds._fanMedian) continue;
        if (!inForecastZone && ds._fanMedian) continue;

        const meta = chart.getDatasetMeta(dsIdx);
        const rawData = ds.data || [];
        if (!rawData.length || !meta || !meta.data || !meta.data.length) continue;

        // Binary search nearest timestamp
        let lo = 0;
        let hi = rawData.length - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (rawData[mid].x < cursorTs) lo = mid + 1;
          else hi = mid;
        }
        let bestIdx = lo;
        if (lo > 0) {
          const dCur = Math.abs(rawData[lo].x - cursorTs);
          const dPrev = Math.abs(rawData[lo - 1].x - cursorTs);
          if (dPrev < dCur) bestIdx = lo - 1;
        }
        const bestPt = rawData[bestIdx];
        if (!bestPt || !meta.data[bestIdx]) continue;
        if (Math.abs(bestPt.x - cursorTs) <= maxGapMs) {
          items.push({
            element: meta.data[bestIdx],
            datasetIndex: dsIdx,
            index: bestIdx,
          });
        }
      }
      return items;
    };
    interactionRegistered = true;
  }

  function renderAllCharts() {
    ensureMacroTimeInteraction();
    const p = PALETTES[STATE.theme];
    const baseWindow = getActiveWindow();
    const configs = buildChartConfigs();
    const allFans = STATE.data.fans || {};

    for (const cfg of configs) {
      const canvas = document.getElementById(cfg.id);
      if (!canvas) continue;

      const existing = STATE.charts.get(cfg.id);
      if (existing) {
        existing.destroy();
      }

      const fanKey = CHART_FAN_MAP[cfg.id];
      const fanObj = fanKey ? allFans[fanKey] : null;
      const useFan =
        STATE.showFan &&
        !STATE.customWindow &&
        fanObj &&
        Array.isArray(fanObj.points) &&
        fanObj.points.length >= 2;

      const datasets = [...cfg.datasets];
      let fanAnchorTs = null;
      let chartMaxX = baseWindow.max;
      let fanLastRow = null;

      if (useFan) {
        const built = buildFanDatasets(fanObj, p);
        datasets.push(...built.datasets);
        fanAnchorTs = built.anchorTs;
        fanLastRow = built.lastRow;
        // Extend x-axis smoothly to fit the 12-month forecast horizon + subtle right breathing room
        const padMs = 20 * 24 * 60 * 60 * 1000;
        chartMaxX = Math.max(baseWindow.max, built.endTs + padMs);
      }

      updatePanelFanFooter(canvas, cfg, fanLastRow);

      const visibleLegendCount = datasets.filter((d) => !d._hideLegend).length;

      const chart = new Chart(canvas.getContext("2d"), {
        type: "line",
        data: {
          datasets,
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          interaction: {
            mode: "macroTime",
            intersect: false,
          },
          plugins: {
            legend: {
              display: visibleLegendCount > 1,
              position: "top",
              align: "start",
              labels: {
                color: p.axisText,
                boxWidth: 16,
                boxHeight: 2,
                padding: 12,
                filter(legendItem, chartData) {
                  const ds = chartData.datasets[legendItem.datasetIndex];
                  return !(ds && ds._hideLegend);
                },
                font: {
                  family: '"IBM Plex Sans", sans-serif',
                  size: 11,
                  weight: "500",
                },
              },
            },
            tooltip: {
              backgroundColor: p.tooltipBg,
              titleColor: p.tooltipFg,
              bodyColor: p.tooltipFg,
              borderColor: p.tooltipBorder,
              borderWidth: 1,
              padding: 10,
              cornerRadius: 3,
              titleFont: {
                family: '"IBM Plex Mono", monospace',
                size: 11,
                weight: "600",
              },
              bodyFont: {
                family: '"IBM Plex Mono", monospace',
                size: 11,
              },
              callbacks: {
                title(items) {
                  if (!items.length) return "";
                  const ts = items[0].parsed.x;
                  const dt = new Date(ts);
                  const iso = dt.toISOString().slice(0, 10);
                  const label = dt.toLocaleDateString("en-US", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                  });
                  if (fanAnchorTs && ts > fanAnchorTs) {
                    return `${label}  [12M FORECAST]`;
                  }
                  const inRec = STATE.data.recessions.some(
                    (r) => iso >= r.start && iso <= r.end
                  );
                  return inRec ? `${label}  [NBER RECESSION]` : label;
                },
                label(ctx) {
                  if (ctx.dataset._fanAux) return null;
                  const v = ctx.parsed.y;
                  if (v === null || v === undefined) return null;

                  if (ctx.dataset._fanMedian && ctx.dataset._fanLookup) {
                    const ts = ctx.parsed.x;
                    // Skip duplicating the anchor point where actuals already show the value
                    if (fanAnchorTs && ts === fanAnchorTs) return null;
                    const band = ctx.dataset._fanLookup.get(ts);
                    if (band) {
                      return [
                        ` 12M Median: ${formatChartValue(band.p50, cfg)}`,
                        ` 50% Band  : ${formatChartValue(band.p25, cfg)} – ${formatChartValue(band.p75, cfg)}`,
                        ` 90% Band  : ${formatChartValue(band.p05, cfg)} – ${formatChartValue(band.p95, cfg)}`,
                      ];
                    }
                  }
                  return ` ${ctx.dataset.label}: ${formatChartValue(v, cfg)}`;
                },
              },
            },
            macroAnnotations: {
              thresholds: cfg.thresholds || [],
              fanAnchorTs,
            },
          },
          scales: {
            x: {
              type: "time",
              min: baseWindow.min,
              max: chartMaxX,
              grid: {
                display: false,
              },
              border: {
                color: p.grid,
              },
              ticks: {
                color: p.axisText,
                maxTicksLimit: 8,
                font: {
                  family: '"IBM Plex Mono", monospace',
                  size: 10.5,
                },
              },
            },
            y: {
              min: cfg.yMin,
              max: cfg.yMax,
              grid: {
                color: p.grid,
                lineWidth: 1,
              },
              border: {
                display: false,
              },
              ticks: {
                color: p.axisText,
                maxTicksLimit: 6,
                font: {
                  family: '"IBM Plex Mono", monospace',
                  size: 10.5,
                },
                callback(value) {
                  if (cfg.yCompactCurrency) {
                    return "$" + Math.round(value / 1000) + "k";
                  }
                  return `${cfg.yTickPrefix || ""}${value}${cfg.yTickSuffix || ""}`;
                },
              },
            },
          },
        },
        plugins: [macroAnnotationsPlugin],
      });

      STATE.charts.set(cfg.id, chart);
    }
  }

  /* ------------------------------------------------------------------------
     Theme, Range, & Cycle Controls
     ------------------------------------------------------------------------ */
  function applyTheme(theme) {
    STATE.theme = theme === "dark" || theme === "bw" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", STATE.theme);
    try {
      localStorage.setItem("us-recession-theme", STATE.theme);
    } catch (_) {
      // ignore storage restrictions
    }
    document.querySelectorAll(".theme-btn").forEach((btn) => {
      btn.setAttribute(
        "aria-pressed",
        btn.dataset.themeChoice === STATE.theme ? "true" : "false"
      );
    });
    if (STATE.data) {
      renderAllCharts();
    }
  }

  function setTimeRangeYears(years) {
    STATE.years = years;
    STATE.customWindow = null;
    document.getElementById("cycle-zoom-select").value = "";
    document.querySelectorAll(".range-btn").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.years) === years);
    });
    if (STATE.data) renderAllCharts();
  }

  function zoomToRecessionCycle(startIso, endIso, name) {
    const sDate = new Date(startIso + "T00:00:00");
    const eDate = new Date(endIso + "T00:00:00");
    const padStart = new Date(sDate.getFullYear() - 2, sDate.getMonth(), 1);
    const padEnd = new Date(eDate.getFullYear() + 2, eDate.getMonth(), 28);
    const now = new Date();
    const clampedEnd = padEnd > now ? now : padEnd;

    STATE.customWindow = {
      start: padStart.toISOString().slice(0, 10),
      end: clampedEnd.toISOString().slice(0, 10),
      label: name,
    };

    document.querySelectorAll(".range-btn").forEach((b) => b.classList.remove("active"));
    document.getElementById("cycle-zoom-select").value = `${startIso}|${endIso}|${name}`;
    if (STATE.data) renderAllCharts();
  }

  function bindControls() {
    // Theme toggle buttons
    document.querySelectorAll(".theme-btn").forEach((btn) => {
      btn.addEventListener("click", () => applyTheme(btn.dataset.themeChoice));
    });

    // Keyboard shortcut 'T' for quick Light / Dark toggle
    document.addEventListener("keydown", (e) => {
      if (
        e.key.toLowerCase() === "t" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)
      ) {
        applyTheme(STATE.theme === "light" ? "dark" : "light");
      }
    });

    // Time range buttons
    document.querySelectorAll(".range-btn").forEach((btn) => {
      btn.addEventListener("click", () => setTimeRangeYears(Number(btn.dataset.years)));
    });

    // Historical cycle zoom select
    document.getElementById("cycle-zoom-select").addEventListener("change", (e) => {
      const val = e.target.value;
      if (!val) {
        setTimeRangeYears(STATE.years || 50);
        return;
      }
      const [startIso, endIso, name] = val.split("|");
      zoomToRecessionCycle(startIso, endIso, name);
    });

    // 12-Month Forecast Fan toggle
    document.getElementById("toggle-fan").addEventListener("change", (e) => {
      STATE.showFan = e.target.checked;
      if (STATE.data) renderAllCharts();
    });

    // NBER Recession shading toggle
    document.getElementById("toggle-recessions").addEventListener("change", (e) => {
      STATE.showRecessions = e.target.checked;
      if (STATE.data) renderAllCharts();
    });
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */
  async function init() {
    let savedTheme = "light";
    try {
      const stored = localStorage.getItem("us-recession-theme");
      if (stored) {
        savedTheme = stored;
      } else if (
        window.matchMedia &&
        window.matchMedia("(prefers-color-scheme: dark)").matches
      ) {
        savedTheme = "dark";
      }
    } catch (_) {
      savedTheme = "light";
    }
    applyTheme(savedTheme);
    bindControls();

    const loadingEl = document.getElementById("loading-banner");
    const errorEl = document.getElementById("error-banner");
    const contentEl = document.getElementById("dashboard-content");

    try {
      const resp = await fetch("data/dashboard_data.json", { cache: "no-cache" });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} while loading data/dashboard_data.json`);
      }
      STATE.data = await resp.json();

      loadingEl.classList.add("hidden");
      contentEl.classList.remove("hidden");

      renderStaticMetrics();
      renderAllCharts();
    } catch (err) {
      loadingEl.classList.add("hidden");
      errorEl.textContent = `Unable to load dashboard dataset: ${err.message}. Run 'python3 pipeline/fetch_data.py' to generate docs/data/dashboard_data.json.`;
      errorEl.classList.remove("hidden");
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
