#!/usr/bin/env python3
"""Validate docs/data/dashboard_data.json before publishing to GitHub Pages."""

from __future__ import annotations

import json
import sys
from pathlib import Path

DATA_PATH = Path(__file__).resolve().parent.parent / "docs" / "data" / "dashboard_data.json"

REQUIRED_SERIES = [
    "USALOLITOAASTSAM",
    "ICSA",
    "IC4WSA",
    "PERMIT",
    "PERMIT1",
    "T10YFF",
    "T10Y3M",
    "T10Y2Y",
    "UMCSENT",
    "UMICH_ICE",
    "BAMLH0A0HYM2",
    "BAA10YM",
    "DRTSCILM",
    "DRTSCIS",
    "GACDFSA066MSFRBPHI",
    "NOCDFSA066MSFRBPHI",
    "IPMAN_YOY",
    "SRVPRD_YOY",
    "SAHMREALTIME",
    "USREC",
    "RECPROUSM156N",
    "A191RL1Q225SBEA",
    "GDPC1_YOY",
    "GDPNOW",
    "A939RX0Q048SBEA",
    "UNRATE",
    "U6RATE",
    "U6_U3_SPREAD",
]


def main() -> int:
    if not DATA_PATH.exists():
        print(f"FAIL: {DATA_PATH} does not exist", file=sys.stderr)
        return 1

    data = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    errors: list[str] = []

    for top_key in ("metadata", "scorecard", "forecast", "fans", "recessions", "series"):
        if top_key not in data:
            errors.append(f"Missing top-level key: {top_key}")

    fans = data.get("fans", {})
    if len(fans) < 12:
        errors.append(f"Expected >= 12 fan forecasts, got {len(fans)}")
    for fid, fobj in fans.items():
        fpts = fobj.get("points", [])
        if len(fpts) < 5:
            errors.append(f"Fan forecast {fid} has too few points: {len(fpts)}")
            continue
        for row in fpts:
            if len(row) != 6 or not (row[1] <= row[2] <= row[3] <= row[4] <= row[5]):
                errors.append(f"Fan forecast {fid} invalid quantile order: {row}")
                break

    series = data.get("series", {})
    for sid in REQUIRED_SERIES:
        if sid not in series:
            errors.append(f"Missing required series: {sid}")
            continue
        pts = series[sid].get("data", [])
        if len(pts) < 20:
            errors.append(f"Series {sid} has too few points: {len(pts)}")
        elif not isinstance(pts[-1][1], (int, float)):
            errors.append(f"Series {sid} latest value is not numeric: {pts[-1]}")

    # Check 50-year span on long-history anchor series
    for anchor in ("UNRATE", "PERMIT", "T10YFF", "A191RL1Q225SBEA", "USALOLITOAASTSAM"):
        pts = series.get(anchor, {}).get("data", [])
        if pts:
            first_year = int(pts[0][0][:4])
            last_year = int(pts[-1][0][:4])
            if last_year - first_year < 48:
                errors.append(f"Anchor series {anchor} spans {first_year}–{last_year} (<48y)")

    forecast = data.get("forecast", {})
    prob = forecast.get("latest_probability_pct")
    if prob is None or not (0.0 <= prob <= 100.0):
        errors.append(f"Invalid forecast probability: {prob}")
    if len(forecast.get("series", [])) < 400:
        errors.append(f"Forecast history too short: {len(forecast.get('series', []))}")

    score = data.get("scorecard", {}).get("composite_risk_score")
    if score is None or not (0.0 <= score <= 100.0):
        errors.append(f"Invalid composite risk score: {score}")

    if len(data.get("recessions", [])) < 5:
        errors.append(f"Expected >= 5 NBER recessions in 50y window, got {len(data.get('recessions', []))}")

    if errors:
        print("VALIDATION FAILED:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print(
        f"VALIDATION PASSED: {len(series)} series, "
        f"{len(data['recessions'])} NBER recessions, "
        f"score={score}/100, 12M prob={prob}%"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
