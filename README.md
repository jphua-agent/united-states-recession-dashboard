# United States Macroeconomic & Recession Forecasting Dashboard

An interactive 50-year U.S. macroeconomic and recession forecasting dashboard built with **Python** (zero third-party dependencies) and static **HTML / CSS / JavaScript**, updated automatically **every Friday** via GitHub Actions and published with **GitHub Pages**.

**Live Dashboard:** https://jphua-agent.github.io/united-states-recession-dashboard/

---

## Features

- **50-Year Historical Coverage (1976–Present):** Every chart supports interactive `3Y`, `5Y`, `10Y`, `20Y`, `30Y`, and `50Y` time windows, NBER recession shading, hover crosshairs, and one-click historical recession cycle zoom.
- **12-Month Forecast Fan Intervals:** All 15 macroeconomic and leading charts include a toggleable 12-month forward fan chart displaying median projections alongside empirical **50%** and **90%** prediction intervals (damped AR(1) in levels / log-drift AR(1) for Real GDP per capita).
- **Quantitative 12-Month Recession Forecast:** Pure-Python L2-regularized logistic regression trained on 50 years of leading indicators (`T10YFF`, OECD CLI momentum, Initial Claims YoY, Building Permits YoY, Consumer Expectations, Philly Fed Mfg Outlook), plotted alongside the Chauvet-Piger Smoothed Recession Probability (`RECPROUSM156N`).
- **Leading Indicator Risk Scorecard:** 10-indicator weighted composite risk score (`0–100`) with Expansion / Watch / Warning statuses, 1-year deltas, and 50-year percentiles.
- **Light & Dark Themes:** Instant switch between the default Editorial Light theme and a high-contrast institutional **Dark** theme (respects system `prefers-color-scheme`, persisted in `localStorage`, press `T` to toggle).
- **Automated Weekly Friday Updates:** GitHub Actions runs every Friday at `14:30 UTC` (after 8:30 AM ET U.S. macro releases), refreshes `docs/data/dashboard_data.json`, runs schema/freshness validation, commits changes, and redeploys GitHub Pages.

---

## Indicators & Data Sources

| Indicator | Source / Series ID | Notes |
| :--- | :--- | :--- |
| **Composite Leading Index (LEI Proxy)** | FRED `USALOLITOAASTSAM` | 50Y OECD CLI open proxy for proprietary Conference Board LEI |
| **Initial Jobless Claims** | FRED `ICSA`, `IC4WSA` | Weekly & 4-week moving average (U.S. Dept. of Labor) |
| **Housing Building Permits** | FRED `PERMIT`, `PERMIT1` | Total & single-family private units authorized (Census / HUD) |
| **10Y Treasury − Fed Funds** | FRED `T10YFF` | Daily spread (downsampled to weekly + latest daily print) |
| **Treasury Yield Curves** | FRED `T10Y3M`, `T10Y2Y` | Classic recession inversion curves |
| **Consumer Expectations** | UMich `tbmiccice.csv` (`ICE`) & FRED `UMCSENT` | University of Michigan Index of Consumer Expectations & Sentiment |
| **Corporate Credit Spreads** | FRED `BAA10YM`, `BAMLH0A0HYM2` | 50Y Moody's Baa−10Y spread + recent ICE BofA High-Yield OAS |
| **Bank Lending Standards (SLOOS)** | FRED `DRTSCILM`, `DRTSCIS` | Federal Reserve quarterly C&I loan tightening (large/mid & small firms) |
| **Manufacturing & Services (PMI Proxies)** | FRED `GACDFSA066MSFRBPHI`, `NOCDFSA066MSFRBPHI`, `IPMAN`, `SRVPRD` | 50Y open Federal Reserve & BLS proxies for proprietary ISM PMIs |
| **The Sahm Rule** | FRED `SAHMREALTIME` | Real-time recession onset trigger (≥ 0.50 pp) |
| **Real GDP Growth & GDPNow** | FRED `A191RL1Q225SBEA`, `GDPC1`, `GDPNOW` | BEA quarterly SAAR %, YoY %, and Atlanta Fed real-time nowcast |
| **Real GDP per Capita** | FRED `A939RX0Q048SBEA` | Chained 2017 dollars (BEA) |
| **Official Recessions** | FRED `USREC`, `RECPROUSM156N` | NBER peak/trough intervals & Chauvet-Piger recession probability |
| **Unemployment & Underemployment** | FRED `UNRATE` (U-3), `U6RATE` (U-6) | BLS CPS rates + derived `U-6 − U-3` labor slack spread |

---

## Local Usage

No `pip install` required—the pipeline uses Python 3.10+ standard library modules only.

```bash
# 1. Fetch 50+ years of live data and compute forecasts
python3 pipeline/fetch_data.py

# 2. Validate generated JSON dataset
python3 pipeline/validate_data.py

# 3. Preview locally
python3 -m http.server 8000 --directory docs
```

Optionally export `FRED_API_KEY` (or add it as a GitHub Actions Repository Secret) to query the official FRED JSON API instead of the zero-key FRED CSV endpoint.

---

## Project Structure

```text
├── .github/workflows/update-data.yml   # Automated Friday refresh & GitHub Pages deploy
├── pipeline/
│   ├── fetch_data.py                   # Data fetcher, derived metrics & logistic recession model
│   └── validate_data.py                # Automated CI schema & freshness checks
├── docs/                               # GitHub Pages static site
│   ├── index.html
│   ├── styles.css                      # Color & Black/White monochrome design tokens
│   ├── app.js                          # Interactive Chart.js charts & NBER annotations
│   └── data/dashboard_data.json        # Generated 50-year dataset
└── requirements.txt
```

> **Disclaimer:** Provided for macroeconomic research and educational purposes only; not financial or investment advice.
