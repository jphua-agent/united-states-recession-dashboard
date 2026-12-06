#!/usr/bin/env python3
"""
United States Macroeconomic & Recession Forecasting Data Pipeline
=================================================================
Fetches 50+ years of U.S. leading and macroeconomic time series from
public Federal Reserve (FRED) and University of Michigan endpoints,
computes derived series and a 12-month recession forecasting model,
and outputs a compact JSON bundle for the static GitHub Pages dashboard.

Zero third-party dependencies (Python 3.10+ standard library only).
"""

from __future__ import annotations

import csv
import io
import json
import math
import os
import socket
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

# Prefer IPv4 to avoid slow/broken IPv6 routing to FRED in cloud/CI runners.
_ORIG_GETADDRINFO = socket.getaddrinfo


def _ipv4_getaddrinfo(host: Any, port: Any, family: int = 0, *args: Any, **kwargs: Any) -> Any:
    try:
        return _ORIG_GETADDRINFO(
            host, port, socket.AF_INET if family == 0 else family, *args, **kwargs
        )
    except socket.gaierror:
        return _ORIG_GETADDRINFO(host, port, family, *args, **kwargs)


socket.getaddrinfo = _ipv4_getaddrinfo

REPO_ROOT = Path(__file__).resolve().parent.parent
OUTPUT_PATH = REPO_ROOT / "docs" / "data" / "dashboard_data.json"

YEARS_BACK = 50
TODAY = date.today()
DISPLAY_START = date(TODAY.year - YEARS_BACK, 1, 1)
FETCH_START = date(TODAY.year - YEARS_BACK - 2, 1, 1)  # extra buffer for YoY/MA calculations

FRED_API_KEY = os.environ.get("FRED_API_KEY", "").strip()

# Metadata catalog for FRED series
FRED_SERIES: dict[str, dict[str, Any]] = {
    # Leading / Cycle Composite
    "USALOLITOAASTSAM": {
        "name": "OECD Composite Leading Indicator (LEI Proxy)",
        "short_name": "Composite Leading Index",
        "category": "leading",
        "unit": "Index (100 = trend)",
        "frequency": "monthly",
        "source": "OECD via FRED (USALOLITOAASTSAM)",
        "note": "Free open-data proxy for the proprietary Conference Board LEI; values below 100 or falling 6M momentum signal slowing growth.",
    },
    # Labor Market Leading
    "ICSA": {
        "name": "Initial Jobless Claims",
        "short_name": "Initial Claims",
        "category": "labor",
        "unit": "Thousands",
        "scale": 0.001,
        "frequency": "weekly",
        "source": "U.S. Dept. of Labor via FRED (ICSA)",
    },
    "IC4WSA": {
        "name": "Initial Jobless Claims (4-Week Avg)",
        "short_name": "4-Wk Initial Claims",
        "category": "labor",
        "unit": "Thousands",
        "scale": 0.001,
        "frequency": "weekly",
        "source": "U.S. Dept. of Labor via FRED (IC4WSA)",
    },
    # Housing Leading
    "PERMIT": {
        "name": "Building Permits (Total Private Housing)",
        "short_name": "Building Permits",
        "category": "housing",
        "unit": "Thousands (SAAR)",
        "frequency": "monthly",
        "source": "U.S. Census / HUD via FRED (PERMIT)",
    },
    "PERMIT1": {
        "name": "Single-Family Building Permits",
        "short_name": "Single-Family Permits",
        "category": "housing",
        "unit": "Thousands (SAAR)",
        "frequency": "monthly",
        "source": "U.S. Census / HUD via FRED (PERMIT1)",
    },
    # Yield Curves & Rates
    "T10YFF": {
        "name": "10-Year Treasury Minus Fed Funds Rate",
        "short_name": "10Y − Fed Funds",
        "category": "financial",
        "unit": "Percentage Points",
        "frequency": "daily_to_weekly",
        "source": "Federal Reserve via FRED (T10YFF)",
    },
    "T10Y3M": {
        "name": "10-Year Minus 3-Month Treasury Spread",
        "short_name": "10Y − 3M Spread",
        "category": "financial",
        "unit": "Percentage Points",
        "frequency": "daily_to_weekly",
        "source": "Federal Reserve via FRED (T10Y3M)",
    },
    "T10Y2Y": {
        "name": "10-Year Minus 2-Year Treasury Spread",
        "short_name": "10Y − 2Y Spread",
        "category": "financial",
        "unit": "Percentage Points",
        "frequency": "daily_to_weekly",
        "source": "Federal Reserve via FRED (T10Y2Y)",
    },
    # Consumer Sentiment
    "UMCSENT": {
        "name": "University of Michigan Consumer Sentiment",
        "short_name": "Consumer Sentiment",
        "category": "sentiment",
        "unit": "Index (1966:Q1 = 100)",
        "frequency": "monthly",
        "source": "University of Michigan via FRED (UMCSENT)",
    },
    # Credit Spreads
    "BAMLH0A0HYM2": {
        "name": "ICE BofA U.S. High-Yield OAS",
        "short_name": "High-Yield OAS",
        "category": "credit",
        "unit": "Percentage Points",
        "frequency": "daily_to_weekly",
        "source": "ICE BofA via FRED (BAMLH0A0HYM2)",
        "note": "Free FRED feed retains a rolling ~3-year window; paired with 50-year Moody's Baa−10Y corporate credit spread (BAA10YM).",
    },
    "BAA10YM": {
        "name": "Moody's Baa Corporate Bond Spread (vs 10Y Treasury)",
        "short_name": "Baa Corporate Spread",
        "category": "credit",
        "unit": "Percentage Points",
        "frequency": "monthly",
        "source": "Moody's / Fed via FRED (BAA10YM)",
    },
    # Bank Lending Standards (SLOOS)
    "DRTSCILM": {
        "name": "SLOOS Tightening: Large & Mid-Market C&I Loans",
        "short_name": "SLOOS Large/Mid C&I",
        "category": "credit",
        "unit": "Net % Tightening",
        "frequency": "quarterly",
        "source": "Federal Reserve Board via FRED (DRTSCILM)",
    },
    "DRTSCIS": {
        "name": "SLOOS Tightening: Small Firm C&I Loans",
        "short_name": "SLOOS Small C&I",
        "category": "credit",
        "unit": "Net % Tightening",
        "frequency": "quarterly",
        "source": "Federal Reserve Board via FRED (DRTSCIS)",
    },
    # Manufacturing & Services Activity (PMI Proxies)
    "GACDFSA066MSFRBPHI": {
        "name": "Philly Fed Manufacturing Outlook (ISM Mfg Proxy)",
        "short_name": "Mfg Business Outlook",
        "category": "activity",
        "unit": "Diffusion Index (0 = neutral)",
        "frequency": "monthly",
        "source": "Philadelphia Fed via FRED (GACDFSA066MSFRBPHI)",
        "note": "50-year open Federal Reserve diffusion proxy for proprietary ISM Manufacturing PMI; readings below 0 indicate contraction.",
    },
    "NOCDFSA066MSFRBPHI": {
        "name": "Philly Fed Manufacturing New Orders",
        "short_name": "Mfg New Orders",
        "category": "activity",
        "unit": "Diffusion Index (0 = neutral)",
        "frequency": "monthly",
        "source": "Philadelphia Fed via FRED (NOCDFSA066MSFRBPHI)",
    },
    "IPMAN": {
        "name": "Industrial Production: Manufacturing",
        "short_name": "Mfg Output",
        "category": "activity",
        "unit": "Index (2017 = 100)",
        "frequency": "monthly",
        "source": "Federal Reserve Board via FRED (IPMAN)",
    },
    "SRVPRD": {
        "name": "Service-Providing Employees (Services Proxy)",
        "short_name": "Services Employment",
        "category": "activity",
        "unit": "Thousands",
        "frequency": "monthly",
        "source": "U.S. BLS via FRED (SRVPRD)",
    },
    # Recession Triggers & Probabilities
    "SAHMREALTIME": {
        "name": "Sahm Rule Recession Indicator",
        "short_name": "Sahm Rule",
        "category": "recession",
        "unit": "Percentage Points",
        "frequency": "monthly",
        "source": "Claudia Sahm / BLS via FRED (SAHMREALTIME)",
    },
    "USREC": {
        "name": "NBER U.S. Recession Indicator",
        "short_name": "NBER Recession",
        "category": "recession",
        "unit": "Binary (0 / 1)",
        "frequency": "monthly",
        "source": "NBER via FRED (USREC)",
    },
    "RECPROUSM156N": {
        "name": "Smoothed U.S. Recession Probability (Chauvet-Piger)",
        "short_name": "Smoothed Recession Prob.",
        "category": "recession",
        "unit": "Percent (%)",
        "frequency": "monthly",
        "source": "Chauvet & Piger via FRED (RECPROUSM156N)",
    },
    # Macroeconomic Growth & Living Standards
    "A191RL1Q225SBEA": {
        "name": "Real GDP Growth (QoQ Annualized)",
        "short_name": "Real GDP Growth",
        "category": "macro",
        "unit": "% Change (SAAR)",
        "frequency": "quarterly",
        "source": "U.S. BEA via FRED (A191RL1Q225SBEA)",
    },
    "GDPC1": {
        "name": "Real Gross Domestic Product",
        "short_name": "Real GDP",
        "category": "macro",
        "unit": "Billions of Chained 2017 $",
        "frequency": "quarterly",
        "source": "U.S. BEA via FRED (GDPC1)",
    },
    "GDPNOW": {
        "name": "Atlanta Fed GDPNow Real-Time Estimate",
        "short_name": "GDPNow",
        "category": "macro",
        "unit": "% Change (SAAR)",
        "frequency": "quarterly",
        "source": "Atlanta Fed via FRED (GDPNOW)",
    },
    "A939RX0Q048SBEA": {
        "name": "Real GDP per Capita",
        "short_name": "Real GDP / Capita",
        "category": "macro",
        "unit": "Chained 2017 Dollars",
        "frequency": "quarterly",
        "source": "U.S. BEA via FRED (A939RX0Q048SBEA)",
    },
    # Unemployment & Underemployment
    "UNRATE": {
        "name": "Unemployment Rate (U-3)",
        "short_name": "Unemployment (U-3)",
        "category": "labor",
        "unit": "Percent (%)",
        "frequency": "monthly",
        "source": "U.S. BLS via FRED (UNRATE)",
    },
    "U6RATE": {
        "name": "Underemployment Rate (U-6)",
        "short_name": "Underemployment (U-6)",
        "category": "labor",
        "unit": "Percent (%)",
        "frequency": "monthly",
        "source": "U.S. BLS via FRED (U6RATE)",
    },
}

RECESSION_NAMES: dict[str, str] = {
    "1973": "1973–75 Oil Shock Recession",
    "1980": "1980 Energy / Volcker I Recession",
    "1981": "1981–82 Volcker Disinflation Recession",
    "1990": "1990–91 Gulf War / S&L Recession",
    "2001": "2001 Dot-Com Recession",
    "2007": "2007–09 Great Recession",
    "2008": "2007–09 Great Recession",
    "2020": "2020 COVID-19 Recession",
}

MONTH_MAP = {
    "January": 1,
    "February": 2,
    "March": 3,
    "April": 4,
    "May": 5,
    "June": 6,
    "July": 7,
    "August": 8,
    "September": 9,
    "October": 10,
    "November": 11,
    "December": 12,
}


def http_get_text(url: str, retries: int = 4, timeout: int = 20) -> str:
    """Fetch text over HTTP with retries and exponential backoff.
    Note: Uses Python-urllib's default User-Agent, which FRED responds to quickly.
    """
    last_err: Exception | None = None
    for attempt in range(1, retries + 1):
        try:
            with urllib.request.urlopen(url, timeout=timeout) as resp:
                return resp.read().decode("utf-8", errors="replace")
        except (urllib.error.URLError, TimeoutError, socket.timeout, OSError) as exc:
            last_err = exc
            if attempt < retries:
                sleep_s = min(1.5 * (2 ** (attempt - 1)), 10.0)
                print(f"  [retry {attempt}/{retries}] {url} -> {exc}; waiting {sleep_s:.1f}s")
                time.sleep(sleep_s)
    raise RuntimeError(f"Failed to fetch {url}: {last_err}")


def fetch_fred_series(series_id: str, start_date: date) -> list[tuple[str, float]]:
    """Fetch a single FRED series using FRED API (if key set) or fredgraph.csv."""
    start_str = start_date.isoformat()
    if FRED_API_KEY:
        params = urllib.parse.urlencode(
            {
                "series_id": series_id,
                "api_key": FRED_API_KEY,
                "file_type": "json",
                "observation_start": start_str,
            }
        )
        url = f"https://api.stlouisfed.org/fred/series/observations?{params}"
        payload = json.loads(http_get_text(url))
        rows: list[tuple[str, float]] = []
        for obs in payload.get("observations", []):
            val = obs.get("value", "")
            if val not in ("", "."):
                rows.append((obs["date"], float(val)))
        return rows

    url = f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series_id}&cosd={start_str}"
    text = http_get_text(url)
    reader = csv.reader(io.StringIO(text))
    next(reader, None)  # skip header
    rows = []
    for row in reader:
        if len(row) >= 2 and row[1] not in ("", "."):
            try:
                rows.append((row[0].strip(), float(row[1])))
            except ValueError:
                continue
    return rows


def fetch_umich_expectations(start_date: date) -> list[tuple[str, float]]:
    """Fetch University of Michigan Index of Consumer Expectations (ICE) directly."""
    url = "https://www.sca.isr.umich.edu/files/tbmiccice.csv"
    text = http_get_text(url)
    reader = csv.DictReader(io.StringIO(text))
    rows: list[tuple[str, float]] = []
    start_iso = start_date.isoformat()
    for rec in reader:
        month_name = (rec.get("Month") or "").strip()
        year_str = (rec.get("YYYY") or "").strip()
        ice_str = (rec.get("ICE") or "").strip()
        if month_name not in MONTH_MAP or not year_str or not ice_str:
            continue
        try:
            iso = f"{int(year_str):04d}-{MONTH_MAP[month_name]:02d}-01"
            val = float(ice_str)
        except ValueError:
            continue
        if iso >= start_iso:
            rows.append((iso, val))
    rows.sort(key=lambda x: x[0])
    return rows


def downsample_weekly(points: list[tuple[str, float]]) -> list[tuple[str, float]]:
    """Reduce daily observations to ISO-week last values while keeping the exact latest print."""
    if not points:
        return []
    buckets: dict[tuple[int, int], tuple[str, float]] = {}
    for dt_str, val in points:
        d = date.fromisoformat(dt_str)
        iso_year, iso_week, _ = d.isocalendar()
        buckets[(iso_year, iso_week)] = (dt_str, val)
    out = sorted(buckets.values(), key=lambda x: x[0])
    if out[-1][0] != points[-1][0]:
        out.append(points[-1])
    return out


def to_monthly_map(points: list[tuple[str, float]]) -> dict[str, float]:
    """Map YYYY-MM -> last observation in that month."""
    m: dict[str, float] = {}
    for dt_str, val in points:
        m[dt_str[:7]] = val
    return m


def compute_yoy(points: list[tuple[str, float]], periods_per_year: int) -> list[tuple[str, float]]:
    """Compute year-over-year percentage change aligned by calendar offset."""
    if periods_per_year == 12:
        lookup = {d[:7]: v for d, v in points}
        out: list[tuple[str, float]] = []
        for d, v in points:
            yr, mo = int(d[:4]), int(d[5:7])
            prev_key = f"{yr - 1:04d}-{mo:02d}"
            prev = lookup.get(prev_key)
            if prev is not None and prev != 0:
                out.append((d, round(((v - prev) / abs(prev)) * 100.0, 2)))
        return out
    if periods_per_year == 4:
        lookup = {d[:7]: v for d, v in points}
        out = []
        for d, v in points:
            yr, mo = int(d[:4]), int(d[5:7])
            prev_key = f"{yr - 1:04d}-{mo:02d}"
            prev = lookup.get(prev_key)
            if prev is not None and prev != 0:
                out.append((d, round(((v - prev) / abs(prev)) * 100.0, 2)))
        return out
    # Weekly fallback: ~52 observations back
    out = []
    for i in range(periods_per_year, len(points)):
        prev = points[i - periods_per_year][1]
        if prev != 0:
            out.append((points[i][0], round(((points[i][1] - prev) / abs(prev)) * 100.0, 2)))
    return out


def trim_display(points: list[tuple[str, float]], start_iso: str, decimals: int = 2) -> list[list[Any]]:
    return [[d, round(v, decimals)] for d, v in points if d >= start_iso]


def extract_recessions(
    usrec: list[tuple[str, float]],
    unrate: list[tuple[str, float]],
    gdpc1: list[tuple[str, float]],
    start_iso: str,
) -> list[dict[str, Any]]:
    """Extract contiguous NBER recession episodes with peak unemployment & GDP drop."""
    episodes: list[tuple[str, str]] = []
    in_rec = False
    rec_start = ""
    last_date = ""
    for d, v in usrec:
        if d < start_iso:
            continue
        if v >= 0.5 and not in_rec:
            in_rec = True
            rec_start = d
        elif v < 0.5 and in_rec:
            in_rec = False
            episodes.append((rec_start, last_date))
        last_date = d
    if in_rec:
        episodes.append((rec_start, last_date))

    results: list[dict[str, Any]] = []
    for start_d, end_d in episodes:
        sd = date.fromisoformat(start_d)
        ed = date.fromisoformat(end_d)
        duration = (ed.year - sd.year) * 12 + (ed.month - sd.month) + 1
        # Expand search window +6 months after trough for lagging unemployment peak
        end_plus = date(ed.year + (ed.month + 6 - 1) // 12, ((ed.month + 6 - 1) % 12) + 1, 1).isoformat()
        unemp_vals = [v for d, v in unrate if start_d <= d <= end_plus]
        peak_unemp = round(max(unemp_vals), 1) if unemp_vals else None

        # Peak-to-trough Real GDP change around the recession window
        pre_start = date(sd.year - (1 if sd.month <= 3 else 0), ((sd.month - 4) % 12) + 1, 1).isoformat()
        post_end = date(ed.year + (1 if ed.month >= 10 else 0), ((ed.month + 3 - 1) % 12) + 1, 1).isoformat()
        gdp_win = [v for d, v in gdpc1 if pre_start <= d <= post_end]
        gdp_drop = None
        if len(gdp_win) >= 2:
            # Find worst peak-to-trough drop within the episode window
            running_max = gdp_win[0]
            worst = 0.0
            for val in gdp_win:
                if val > running_max:
                    running_max = val
                dd = ((val - running_max) / running_max) * 100.0
                if dd < worst:
                    worst = dd
            gdp_drop = round(worst, 2)

        label = RECESSION_NAMES.get(start_d[:4], f"{start_d[:4]} U.S. Recession")
        results.append(
            {
                "name": label,
                "start": start_d,
                "end": end_d,
                "duration_months": duration,
                "peak_unemployment": peak_unemp,
                "gdp_peak_to_trough_pct": gdp_drop,
            }
        )
    return results


def sigmoid(z: float) -> float:
    if z >= 0:
        ez = math.exp(-z)
        return 1.0 / (1.0 + ez)
    ez = math.exp(z)
    return ez / (1.0 + ez)


def build_recession_forecast_model(
    raw_series: dict[str, list[tuple[str, float]]],
    umich_ice: list[tuple[str, float]],
    display_start_iso: str,
) -> dict[str, Any]:
    """
    Train a transparent L2-regularized logistic regression on 50 years of monthly data
    to estimate 12-month-ahead recession probability (recession occurring within the next 1–12 months).

    Features (all available across the full 50-year history):
      1. Yield Curve: 10Y - Fed Funds spread (T10YFF, inverted sign -> higher risk when negative)
      2. Leading Momentum: OECD CLI 6-month change (USALOLITOAASTSAM)
      3. Labor Trend: 4-Week Initial Claims YoY % change (IC4WSA)
      4. Housing Trend: Building Permits YoY % change (PERMIT)
      5. Consumer Expectations: UMich Index of Consumer Expectations (ICE, fallback UMCSENT)
      6. Manufacturing Diffusion: Philly Fed Outlook 3-month avg (GACDFSA066MSFRBPHI)
    """
    m_usrec = to_monthly_map(raw_series["USREC"])
    m_t10yff = to_monthly_map(raw_series["T10YFF"])
    m_cli = to_monthly_map(raw_series["USALOLITOAASTSAM"])
    m_claims = to_monthly_map(raw_series["IC4WSA"])
    m_permit = to_monthly_map(raw_series["PERMIT"])
    m_ice = to_monthly_map(umich_ice) if umich_ice else to_monthly_map(raw_series["UMCSENT"])
    m_mfg = to_monthly_map(raw_series["GACDFSA066MSFRBPHI"])

    all_months = sorted(set(m_usrec.keys()) | set(m_t10yff.keys()))

    def shift_month(ym: str, delta: int) -> str:
        y, m = int(ym[:4]), int(ym[5:7])
        idx = y * 12 + (m - 1) + delta
        return f"{idx // 12:04d}-{(idx % 12) + 1:02d}"

    def latest_up_to(mp: dict[str, float], ym: str, max_lag: int = 3) -> float | None:
        for lag in range(max_lag + 1):
            k = shift_month(ym, -lag)
            if k in mp:
                return mp[k]
        return None

    feature_names = [
        "10Y − Fed Funds Spread",
        "OECD CLI 6M Momentum",
        "Initial Claims YoY %",
        "Building Permits YoY %",
        "Consumer Expectations",
        "Philly Fed Mfg (3M Avg)",
    ]

    # Build monthly feature matrix
    rows: list[tuple[str, list[float], int | None]] = []
    latest_usrec_month = max(m_usrec.keys())

    for ym in all_months:
        if ym < "1976-01":
            continue
        t10yff = latest_up_to(m_t10yff, ym, 1)
        cli_now = latest_up_to(m_cli, ym, 2)
        cli_6m = latest_up_to(m_cli, shift_month(ym, -6), 2)
        cl_now = latest_up_to(m_claims, ym, 1)
        cl_12m = latest_up_to(m_claims, shift_month(ym, -12), 1)
        pm_now = latest_up_to(m_permit, ym, 2)
        pm_12m = latest_up_to(m_permit, shift_month(ym, -12), 2)
        ice_now = latest_up_to(m_ice, ym, 2)
        mfg_vals = [
            v
            for k in (ym, shift_month(ym, -1), shift_month(ym, -2))
            if (v := m_mfg.get(k)) is not None
        ]

        if (
            t10yff is None
            or cli_now is None
            or cli_6m is None
            or cl_now is None
            or cl_12m is None
            or cl_12m == 0
            or pm_now is None
            or pm_12m is None
            or pm_12m == 0
            or ice_now is None
            or not mfg_vals
        ):
            continue

        cli_mom = cli_now - cli_6m
        claims_yoy = max(-60.0, min(120.0, ((cl_now - cl_12m) / cl_12m) * 100.0))
        permit_yoy = max(-60.0, min(80.0, ((pm_now - pm_12m) / pm_12m) * 100.0))
        mfg_3m = sum(mfg_vals) / len(mfg_vals)

        feats = [t10yff, cli_mom, claims_yoy, permit_yoy, ice_now, mfg_3m]

        # Target y = 1 if NBER recession occurs in any of the next 1..12 months
        # Only label if we have at least 12 months of forward USREC history
        horizon_end = shift_month(ym, 12)
        if horizon_end <= latest_usrec_month:
            future_rec = any(m_usrec.get(shift_month(ym, k), 0.0) >= 0.5 for k in range(1, 13))
            y: int | None = 1 if future_rec else 0
        else:
            y = None

        rows.append((ym, feats, y))

    train = [(x, y) for _, x, y in rows if y is not None]
    n_train = len(train)
    n_feats = len(feature_names)

    # Standardize features
    means = [sum(x[j] for x, _ in train) / n_train for j in range(n_feats)]
    stds = [
        math.sqrt(sum((x[j] - means[j]) ** 2 for x, _ in train) / n_train) or 1.0
        for j in range(n_feats)
    ]

    def standardize(x: list[float]) -> list[float]:
        return [(x[j] - means[j]) / stds[j] for j in range(n_feats)]

    X_train = [standardize(x) for x, _ in train]
    y_train = [y for _, y in train]

    # Fit L2-regularized logistic regression via batch gradient descent
    w = [0.0] * n_feats
    b = -1.5
    lr = 0.25
    l2 = 0.08  # strong L2 prevents overfitting on 6 recession cycles
    for _ in range(1200):
        grad_w = [0.0] * n_feats
        grad_b = 0.0
        for xi, yi in zip(X_train, y_train):
            p = sigmoid(b + sum(wj * xj for wj, xj in zip(w, xi)))
            err = p - yi
            grad_b += err
            for j in range(n_feats):
                grad_w[j] += err * xi[j]
        b -= lr * (grad_b / n_train)
        for j in range(n_feats):
            w[j] -= lr * ((grad_w[j] / n_train) + l2 * w[j])

    # Compute historical & current probabilities
    prob_series: list[list[Any]] = []
    latest_contributions: list[dict[str, Any]] = []
    for ym, feats, _ in rows:
        xs = standardize(feats)
        logit = b + sum(wj * xj for wj, xj in zip(w, xs))
        prob_pct = round(sigmoid(logit) * 100.0, 1)
        if f"{ym}-01" >= display_start_iso:
            prob_series.append([f"{ym}-01", prob_pct])

    # Compute AUC-ROC on training set for model transparency
    scored = sorted(
        (
            sigmoid(b + sum(wj * xj for wj, xj in zip(w, xi))),
            yi,
        )
        for xi, yi in zip(X_train, y_train)
    )
    pos = sum(y_train)
    neg = n_train - pos
    rank_sum = sum(idx + 1 for idx, (_, yi) in enumerate(scored) if yi == 1)
    auc = round((rank_sum - pos * (pos + 1) / 2.0) / (pos * neg), 3) if pos and neg else 0.0

    # Latest factor contributions
    latest_ym, latest_feats, _ = rows[-1]
    latest_xs = standardize(latest_feats)
    for j, name in enumerate(feature_names):
        latest_contributions.append(
            {
                "feature": name,
                "raw_value": round(latest_feats[j], 2),
                "z_score": round(latest_xs[j], 2),
                "weight": round(w[j], 3),
                "risk_contribution": round(w[j] * latest_xs[j], 3),
            }
        )

    return {
        "series": prob_series,
        "latest_date": f"{latest_ym}-01",
        "latest_probability_pct": prob_series[-1][1] if prob_series else None,
        "training_samples": n_train,
        "in_sample_auc": auc,
        "intercept": round(b, 3),
        "factors": latest_contributions,
    }


def percentile_rank(values: list[float], target: float) -> float:
    if not values:
        return 50.0
    below = sum(1 for v in values if v < target)
    equal = sum(1 for v in values if v == target)
    return round(((below + 0.5 * equal) / len(values)) * 100.0, 1)


def compute_scorecard(
    series_map: dict[str, list[tuple[str, float]]],
    derived_map: dict[str, list[tuple[str, float]]],
) -> dict[str, Any]:
    """
    Build a transparent 10-indicator Recession Risk Scorecard (0–100 composite risk score)
    with explicit Expansion / Watch / Warning statuses.
    """

    def latest_and_prev(pts: list[tuple[str, float]], lookback_months: int = 12) -> tuple[str, float, float | None]:
        d_last, v_last = pts[-1]
        dt_last = date.fromisoformat(d_last)
        target_y = dt_last.year - (lookback_months // 12)
        target_m = dt_last.month - (lookback_months % 12)
        while target_m <= 0:
            target_m += 12
            target_y -= 1
        target_iso = f"{target_y:04d}-{target_m:02d}-{min(dt_last.day, 28):02d}"
        prev_val = None
        for d, v in pts:
            if d <= target_iso:
                prev_val = v
            else:
                break
        return d_last, v_last, prev_val

    def evaluate(
        ind_id: str,
        label: str,
        category: str,
        pts: list[tuple[str, float]],
        unit: str,
        threshold_desc: str,
        risk_fn: Any,
        weight: float,
    ) -> dict[str, Any]:
        d_last, v_last, v_prev = latest_and_prev(pts)
        risk_score, status = risk_fn(v_last, pts)
        all_vals = [v for _, v in pts]
        return {
            "id": ind_id,
            "label": label,
            "category": category,
            "latest_date": d_last,
            "latest_value": round(v_last, 2),
            "yoy_delta": round(v_last - v_prev, 2) if v_prev is not None else None,
            "unit": unit,
            "percentile_50y": percentile_rank(all_vals, v_last),
            "threshold": threshold_desc,
            "status": status,  # expansion | watch | warning
            "risk_score": round(risk_score, 1),
            "weight": weight,
        }

    # Risk evaluators returning (0..100 risk, status)
    def risk_yield_spread(val: float, _: Any) -> tuple[float, str]:
        if val < 0:
            return min(100.0, 75.0 + abs(val) * 25.0), "warning"
        if val < 0.5:
            return 40.0 + (0.5 - val) * 60.0, "watch"
        return max(5.0, 35.0 - (val - 0.5) * 15.0), "expansion"

    def risk_sahm(val: float, _: Any) -> tuple[float, str]:
        if val >= 0.50:
            return min(100.0, 80.0 + (val - 0.50) * 40.0), "warning"
        if val >= 0.30:
            return 45.0 + (val - 0.30) * 150.0, "watch"
        return max(5.0, max(0.0, val) * 130.0), "expansion"

    def risk_cli(val: float, pts: list[tuple[str, float]]) -> tuple[float, str]:
        prev6 = pts[-7][1] if len(pts) >= 7 else val
        mom = val - prev6
        if val < 99.0 and mom < -0.3:
            return min(100.0, 75.0 + abs(mom) * 15.0), "warning"
        if val < 100.0 or mom < -0.2:
            return 50.0, "watch"
        return max(10.0, 30.0 - (val - 100.0) * 10.0), "expansion"

    def risk_claims_yoy(val: float, _: Any) -> tuple[float, str]:
        if val >= 15.0:
            return min(100.0, 70.0 + (val - 15.0) * 1.2), "warning"
        if val >= 5.0:
            return 40.0 + (val - 5.0) * 3.0, "watch"
        return max(10.0, 25.0 + val), "expansion"

    def risk_permits_yoy(val: float, _: Any) -> tuple[float, str]:
        if val <= -15.0:
            return min(100.0, 70.0 + abs(val + 15.0) * 1.5), "warning"
        if val <= -5.0:
            return 45.0 + abs(val + 5.0) * 2.5, "watch"
        return max(10.0, 30.0 - val * 0.8), "expansion"

    def risk_credit_baa(val: float, _: Any) -> tuple[float, str]:
        if val >= 3.0:
            return min(100.0, 75.0 + (val - 3.0) * 15.0), "warning"
        if val >= 2.2:
            return 45.0 + (val - 2.2) * 35.0, "watch"
        return max(10.0, (val / 2.2) * 35.0), "expansion"

    def risk_sloos(val: float, _: Any) -> tuple[float, str]:
        if val >= 25.0:
            return min(100.0, 70.0 + (val - 25.0) * 0.8), "warning"
        if val >= 10.0:
            return 45.0 + (val - 10.0) * 1.6, "watch"
        return max(10.0, 25.0 + val), "expansion"

    def risk_consumer_exp(val: float, _: Any) -> tuple[float, str]:
        if val < 60.0:
            return min(95.0, 70.0 + (60.0 - val) * 1.2), "warning"
        if val < 72.0:
            return 45.0 + (72.0 - val) * 2.0, "watch"
        return max(10.0, 35.0 - (val - 72.0) * 1.0), "expansion"

    def risk_philly_mfg(val: float, pts: list[tuple[str, float]]) -> tuple[float, str]:
        avg3 = sum(v for _, v in pts[-3:]) / min(3, len(pts))
        if avg3 < -10.0:
            return min(100.0, 72.0 + abs(avg3 + 10.0) * 1.5), "warning"
        if avg3 < 0.0:
            return 45.0 + abs(avg3) * 2.5, "watch"
        return max(10.0, 35.0 - avg3 * 1.2), "expansion"

    def risk_gdp_growth(val: float, _: Any) -> tuple[float, str]:
        if val < 0.0:
            return min(100.0, 78.0 + abs(val) * 8.0), "warning"
        if val < 1.2:
            return 45.0 + (1.2 - val) * 25.0, "watch"
        return max(8.0, 30.0 - (val - 1.2) * 8.0), "expansion"

    ice_pts = derived_map.get("UMICH_ICE") or series_map["UMCSENT"]

    items = [
        evaluate("T10Y3M", "Yield Curve (10Y − 3M)", "Financial", series_map["T10Y3M"], "pp", "< 0.00 pp inversion", risk_yield_spread, 0.14),
        evaluate("T10Y2Y", "Yield Curve (10Y − 2Y)", "Financial", series_map["T10Y2Y"], "pp", "< 0.00 pp inversion", risk_yield_spread, 0.10),
        evaluate("SAHMREALTIME", "Sahm Rule Trigger", "Labor", series_map["SAHMREALTIME"], "pp", "≥ 0.50 pp trigger", risk_sahm, 0.14),
        evaluate("USALOLITOAASTSAM", "OECD Leading Index (LEI Proxy)", "Composite", series_map["USALOLITOAASTSAM"], "idx", "< 99.0 & falling", risk_cli, 0.12),
        evaluate("IC4WSA_YOY", "Initial Claims (4-Wk YoY)", "Labor", derived_map["IC4WSA_YOY"], "%", "≥ +15% YoY surge", risk_claims_yoy, 0.10),
        evaluate("PERMIT_YOY", "Building Permits (YoY)", "Housing", derived_map["PERMIT_YOY"], "%", "≤ −15% YoY drop", risk_permits_yoy, 0.08),
        evaluate("BAA10YM", "Corporate Credit Spread (Baa−10Y)", "Credit", series_map["BAA10YM"], "pp", "≥ 3.00 pp stress", risk_credit_baa, 0.10),
        evaluate("DRTSCILM", "Bank Lending Standards (SLOOS)", "Credit", series_map["DRTSCILM"], "net %", "≥ +25% tightening", risk_sloos, 0.08),
        evaluate("UMICH_ICE", "Consumer Expectations (UMich ICE)", "Sentiment", ice_pts, "idx", "< 60 pessimistic", risk_consumer_exp, 0.07),
        evaluate("GACDFSA066MSFRBPHI", "Manufacturing Outlook (Philly Fed)", "Activity", series_map["GACDFSA066MSFRBPHI"], "idx", "3M avg < −10", risk_philly_mfg, 0.07),
    ]

    # Normalize weights and compute composite score
    total_w = sum(it["weight"] for it in items)
    composite = round(sum(it["risk_score"] * it["weight"] for it in items) / total_w, 1)
    counts = {
        "expansion": sum(1 for it in items if it["status"] == "expansion"),
        "watch": sum(1 for it in items if it["status"] == "watch"),
        "warning": sum(1 for it in items if it["status"] == "warning"),
    }
    if composite >= 62:
        regime = "Elevated Recession Risk"
    elif composite >= 40:
        regime = "Late-Cycle / Caution"
    else:
        regime = "Expansion"

    return {
        "composite_risk_score": composite,
        "regime": regime,
        "counts": counts,
        "items": items,
    }


def main() -> int:
    print(f"Fetching U.S. macroeconomic data ({FETCH_START.isoformat()} -> {TODAY.isoformat()})...")
    existing_data: dict[str, Any] = {}
    if OUTPUT_PATH.exists():
        try:
            existing_data = json.loads(OUTPUT_PATH.read_text(encoding="utf-8"))
        except Exception:
            existing_data = {}

    raw_series: dict[str, list[tuple[str, float]]] = {}
    failed: list[str] = []

    for idx, (sid, meta) in enumerate(FRED_SERIES.items(), start=1):
        try:
            pts = fetch_fred_series(sid, FETCH_START)
            scale = meta.get("scale", 1.0)
            if scale != 1.0:
                pts = [(d, v * scale) for d, v in pts]
            raw_series[sid] = pts
            print(f"  [{idx:02d}/{len(FRED_SERIES)}] {sid:20s} OK ({len(pts):5d} pts, latest {pts[-1][0]} = {pts[-1][1]:.2f})")
        except Exception as exc:
            print(f"  [{idx:02d}/{len(FRED_SERIES)}] {sid:20s} WARN: {exc}")
            prev = existing_data.get("series", {}).get(sid, {}).get("data")
            if prev:
                raw_series[sid] = [(d, float(v)) for d, v in prev]
                print(f"       -> Preserved {len(prev)} cached points from previous build.")
            else:
                failed.append(sid)
        time.sleep(0.18)

    if failed:
        print(f"ERROR: Could not load required FRED series: {failed}", file=sys.stderr)
        return 1

    # Fetch University of Michigan Consumer Expectations (ICE)
    umich_ice: list[tuple[str, float]] = []
    try:
        umich_ice = fetch_umich_expectations(FETCH_START)
        print(f"  [UMich] ICE                  OK ({len(umich_ice):5d} pts, latest {umich_ice[-1][0]} = {umich_ice[-1][1]:.1f})")
    except Exception as exc:
        print(f"  [UMich] ICE                  WARN: {exc} (falling back to UMCSENT)")
        prev_ice = existing_data.get("series", {}).get("UMICH_ICE", {}).get("data")
        if prev_ice:
            umich_ice = [(d, float(v)) for d, v in prev_ice]

    # Compute derived time series
    derived_raw: dict[str, list[tuple[str, float]]] = {
        "UMICH_ICE": umich_ice if umich_ice else raw_series["UMCSENT"],
        "GDPC1_YOY": compute_yoy(raw_series["GDPC1"], 4),
        "GDP_PC_YOY": compute_yoy(raw_series["A939RX0Q048SBEA"], 4),
        "IC4WSA_YOY": compute_yoy(raw_series["IC4WSA"], 52),
        "PERMIT_YOY": compute_yoy(raw_series["PERMIT"], 12),
        "IPMAN_YOY": compute_yoy(raw_series["IPMAN"], 12),
        "SRVPRD_YOY": compute_yoy(raw_series["SRVPRD"], 12),
    }

    # Underemployment slack spread (U6 - U3)
    unrate_map = to_monthly_map(raw_series["UNRATE"])
    u6_slack: list[tuple[str, float]] = []
    for d, v in raw_series["U6RATE"]:
        u3 = unrate_map.get(d[:7])
        if u3 is not None:
            u6_slack.append((d, round(v - u3, 2)))
    derived_raw["U6_U3_SPREAD"] = u6_slack

    display_start_iso = DISPLAY_START.isoformat()

    # Build recession episodes & forecasting model
    recessions = extract_recessions(
        raw_series["USREC"], raw_series["UNRATE"], raw_series["GDPC1"], display_start_iso
    )
    forecast = build_recession_forecast_model(raw_series, umich_ice, display_start_iso)
    scorecard = compute_scorecard(raw_series, derived_raw)

    # Package output series (downsampling daily series to weekly for fast web rendering)
    packaged_series: dict[str, Any] = {}
    for sid, meta in FRED_SERIES.items():
        pts = raw_series[sid]
        latest_exact = {"date": pts[-1][0], "value": round(pts[-1][1], 2)}
        if meta.get("frequency") == "daily_to_weekly":
            pts_out = downsample_weekly(pts)
        else:
            pts_out = pts
        packaged_series[sid] = {
            **meta,
            "latest": latest_exact,
            "data": trim_display(pts_out, display_start_iso, 2),
        }

    # Add derived series to payload
    derived_meta: dict[str, dict[str, Any]] = {
        "UMICH_ICE": {
            "name": "Consumer Expectations for Business Conditions (UMich ICE)",
            "short_name": "Consumer Expectations",
            "category": "sentiment",
            "unit": "Index (1966:Q1 = 100)",
            "frequency": "monthly",
            "source": "University of Michigan Surveys of Consumers (tbmiccice.csv)",
        },
        "GDPC1_YOY": {
            "name": "Real GDP Growth (Year-over-Year)",
            "short_name": "Real GDP YoY",
            "category": "macro",
            "unit": "% Change YoY",
            "frequency": "quarterly",
            "source": "Derived from U.S. BEA Real GDP (GDPC1)",
        },
        "GDP_PC_YOY": {
            "name": "Real GDP per Capita Growth (YoY)",
            "short_name": "GDP/Capita YoY",
            "category": "macro",
            "unit": "% Change YoY",
            "frequency": "quarterly",
            "source": "Derived from U.S. BEA Real GDP per Capita (A939RX0Q048SBEA)",
        },
        "IC4WSA_YOY": {
            "name": "Initial Claims 4-Week Avg (YoY %)",
            "short_name": "Claims YoY %",
            "category": "labor",
            "unit": "% Change YoY",
            "frequency": "weekly",
            "source": "Derived from U.S. Dept. of Labor (IC4WSA)",
        },
        "PERMIT_YOY": {
            "name": "Building Permits (YoY %)",
            "short_name": "Permits YoY %",
            "category": "housing",
            "unit": "% Change YoY",
            "frequency": "monthly",
            "source": "Derived from U.S. Census / HUD (PERMIT)",
        },
        "IPMAN_YOY": {
            "name": "Manufacturing Industrial Production (YoY %)",
            "short_name": "Mfg Output YoY",
            "category": "activity",
            "unit": "% Change YoY",
            "frequency": "monthly",
            "source": "Derived from Federal Reserve (IPMAN)",
        },
        "SRVPRD_YOY": {
            "name": "Service-Providing Payrolls Growth (YoY %)",
            "short_name": "Services YoY",
            "category": "activity",
            "unit": "% Change YoY",
            "frequency": "monthly",
            "source": "Derived from U.S. BLS (SRVPRD)",
        },
        "U6_U3_SPREAD": {
            "name": "Underemployment Slack Spread (U-6 Minus U-3)",
            "short_name": "U-6 − U-3 Slack",
            "category": "labor",
            "unit": "Percentage Points",
            "frequency": "monthly",
            "source": "Derived from U.S. BLS (U6RATE − UNRATE)",
        },
    }
    for sid, meta in derived_meta.items():
        pts = derived_raw[sid]
        packaged_series[sid] = {
            **meta,
            "latest": {"date": pts[-1][0], "value": round(pts[-1][1], 2)} if pts else None,
            "data": trim_display(pts, display_start_iso, 2),
        }

    # Build top-level summary metrics
    payload = {
        "metadata": {
            "title": "United States Macroeconomic & Recession Forecasting Dashboard",
            "generated_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "window_years": YEARS_BACK,
            "display_start": display_start_iso,
            "update_schedule": "Every Friday at 14:30 UTC (after 8:30 AM ET U.S. macro releases)",
            "series_count": len(packaged_series),
        },
        "scorecard": scorecard,
        "forecast": forecast,
        "recessions": recessions,
        "series": packaged_series,
    }

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    size_kb = OUTPUT_PATH.stat().st_size / 1024.0
    print(f"\nWrote {OUTPUT_PATH.relative_to(REPO_ROOT)} ({size_kb:.1f} KB)")
    print(f"Composite Risk Score : {scorecard['composite_risk_score']}/100 ({scorecard['regime']})")
    print(f"12M Recession Prob.  : {forecast['latest_probability_pct']}% (AUC={forecast['in_sample_auc']})")
    print(f"NBER Recessions (50Y): {len(recessions)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
