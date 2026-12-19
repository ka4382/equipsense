# EquipSense — Intelligent Equipment Health Monitoring & Predictive Maintenance

EquipSense is an end-to-end industrial equipment health monitoring and predictive maintenance application combining a **scikit-learn failure classifier**, a **FastAPI + SQLite backend**, a **native C# .NET 10 WPF desktop client**, and a **Next.js App Router web application** sharing a single transactional API and database.

> **Scope note:** The classifier is trained on the synthetic [UCI AI4I 2020 Predictive Maintenance Dataset](https://archive.ics.uci.edu/dataset/601/ai4i+2020+predictive+maintenance+dataset). It performs **current operating-condition failure classification** on a single set of sensor readings. It does **not** forecast remaining useful life (RUL), predict exact future failure dates, or establish mechanical root causes. Fleet telemetry and schedules are simulated for demonstration.

---

## Product Screenshots

| Public Landing Page | Operations Dashboard |
| --- | --- |
| ![EquipSense homepage](docs/screenshots/home.png) | ![EquipSense dashboard](docs/screenshots/dashboard.png) |

| Reports & Power BI CSV Exports | Native Windows Desktop (C# .NET 10 WPF) |
| --- | --- |
| ![EquipSense reports](docs/screenshots/reports.png) | ![EquipSense WPF desktop](docs/screenshots/desktop.png) |

Additional captured views in [`docs/screenshots/`](docs/screenshots/): `login.png`, `equipment-details.png`, `predictions.png`, `maintenance.png`, `analytics.png`, `troubleshooting.png`.

---

## Architecture

```mermaid
flowchart LR
    subgraph Clients
        Web["Next.js Web App<br/>(React 19 · TypeScript · Tailwind 4)"]
        Desktop["Windows Desktop App<br/>(C# · .NET 10 · WPF · MVVM)"]
    end

    subgraph Backend["FastAPI Service (127.0.0.1:8000)"]
        Proxy["Cookie & CSRF Auth<br/>(Argon2id + RBAC)"]
        API["REST API<br/>Fleet · Predictions · Orders · Reports"]
        Rules["Rule-Based Diagnostics<br/>& Preventive Scheduler"]
        Sim["Bounded Telemetry<br/>Simulator"]
        ML["scikit-learn Pipeline<br/>HistGradientBoostingClassifier"]
    end

    DB[("SQLite WAL<br/>equipsense.sqlite")]
    Tour[("Isolated Read-Only<br/>Demo Tour DB")]

    Web -->|/api proxy| Proxy
    Desktop -->|HttpClient + CookieContainer| Proxy
    Proxy --> API
    API --> ML
    API --> Rules
    API --> Sim
    API --> DB
    API --> Tour
```

---

## Technology Stack

| Layer                      | Technologies                                                                                                                                                               |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Machine Learning** | Python 3.11, pandas, NumPy, scikit-learn (`HistGradientBoostingClassifier`, `RandomForestClassifier`, `LogisticRegression`, `DummyClassifier`), joblib, matplotlib |
| **Backend API**      | FastAPI, Pydantic v2, Uvicorn, SQLite (WAL, foreign keys, views, partial unique indexes), Argon2id (`argon2-cffi`), `email-validator`                                  |
| **Windows Desktop**  | C#, .NET 10 (`net10.0-windows`), WPF, XAML, `CommunityToolkit.Mvvm`, ScottPlot 5, async `HttpClient`, xUnit                                                          |
| **Web Frontend**     | Next.js 16 (App Router), React 19, TypeScript 5, Tailwind CSS 4, Radix UI, TanStack Query & Table, React Hook Form, Zod, Recharts, Lucide React, Vitest, Playwright        |
| **Automation & QA**  | PowerShell scripts, pytest + coverage, ruff, ESLint, GitHub Actions CI                                                                                                     |

---

## Key Features

- **Equipment Management:** Register, edit, search, filter, sort, and archive industrial assets (admin-restricted writes) with commissioning dates, inspection intervals, and computed next due dates.
- **Sensor Ingestion & Simulation:** Manual reading entry, atomic CSV batch import (UTF-8, max 500 rows / 512 KB, rollback on any invalid row), and a bounded deterministic telemetry simulator (`normal`, `heat`, `wear`, `torque`, `combined` scenarios at 1×/2×/5× speed).
- **Trained ML Failure Classification:** Real `HistGradientBoostingClassifier` inference with strict schema validation, SHA-256 artifact integrity verification, validation-selected threshold, and one-at-a-time median-reference sensitivity notes plus extrapolation warnings.
- **Maintenance & Work Orders:** Interval-based preventive scheduling (off the read path), alert-driven suggestions, human-approved work order creation, partial unique indexes preventing duplicate concurrent orders, status transitions (`Open → Scheduled → In Progress → Completed` or `Cancelled` with reason), and full event history.
- **Guided Rule-Based Troubleshooting:** Independent, explainable checks for temperature, tool wear, torque, speed, inverted channels, and combined conditions, with verification guidance and one-click suggestion creation.
- **Alerts, Analytics & Reporting:** Threshold alerts with acknowledgement workflow, date/equipment-scoped dashboards and trend charts, 7 paginated reports (`equipment`, `readings`, `predictions`, `maintenance`, `performance`, `alerts`, `model`), UTF-8 BOM CSV exports neutralized against spreadsheet formula injection, and print views.
- **Authentication & Role-Based Access:** Argon2id password hashing, opaque expiring sessions stored as SHA-256 digests, CSRF tokens, same-origin checks, login throttling, remember-me, password change/reset (local outbox or optional STARTTLS SMTP), user administration, audit logs, and isolated read-only demo tour mode. Roles: `admin`, `engineer`, `viewer`, and read-only `demo`.

---

## Database Schema

```mermaid
erDiagram
    users ||--o{ sessions : owns
    users ||--o| resets : requests
    equipment ||--o{ readings : logs
    readings ||--|| predictions : scored_by
    equipment ||--o{ alerts : raises
    predictions ||--o| alerts : triggers
    equipment ||--o{ diagnostics : inspected_by
    equipment ||--o{ suggestions : receives
    predictions ||--o{ suggestions : proposes
    equipment ||--o{ orders : maintains
    suggestions ||--o| orders : approved_into
    orders ||--o{ events : records
```

Two SQLite views (`observations` and `fleet`) join the latest reading/prediction and compute each asset's `next_due` date directly from commissioning, last inspection, completed preventive/inspection/overhaul orders, and `interval_days`.

---

## Machine Learning Methodology & Verified Results

### Dataset Provenance & Data Quality

- **Source:** [UCI AI4I 2020 Predictive Maintenance Dataset](https://archive.ics.uci.edu/dataset/601/ai4i+2020+predictive+maintenance+dataset) (CC BY 4.0, DOI `10.24432/C5HS5C`).
- **Size:** 10,000 rows × 14 columns — **339 failures (3.39%)** and 9,661 non-failures (96.61%).
- **Splits (stratified, seed 42):** 7,000 train (237 failures) · 1,500 validation (51 failures) · 1,500 untouched test (51 failures).
- **Leakage prevention:** Excludes `UDI`, `Product ID`, `Machine failure` target, and all five mode flags (`TWF`, `HDF`, `PWF`, `OSF`, `RNF`). Only 6 raw inputs enter the pipeline: `product_type`, `air_temp`, `process_temp`, `rpm`, `torque`, `tool_wear`.
- **Engineered features (continuous physics proxies, no binary failure flags):**
  - Thermal gap: `process_temp − air_temp` (K)
  - Mechanical power: `torque × rpm × 2π / 60` (W)
  - Wear–torque interaction: `tool_wear × torque` (min·N·m)
- **Data quality finding:** 27 rows disagree between the published `Machine failure` target and the union of individual mode flags (`9` failure without flag, `18` flag without failure). The published `Machine failure` column is preserved and documented in `ml/reports/data_quality.json`.

### Validation Model Comparison (1,500 rows, 51 failures)

Threshold selection requires **≥ 50% validation precision** and maximizes **F2** (weighting recall over precision). Models tie-break on average precision, precision, and simpler feature sets.

| Model                                           | Features             |        Threshold |         Accuracy |        Precision |           Recall |               F1 |               F2 |   Avg. Precision |          ROC-AUC |     Size (bytes) |
| ----------------------------------------------- | -------------------- | ---------------: | ---------------: | ---------------: | ---------------: | ---------------: | ---------------: | ---------------: | ---------------: | ---------------: |
| `DummyClassifier`                             | raw                  |           0.5000 |           96.60% |            0.00% |            0.00% |            0.00% |            0.00% |            3.40% |           50.00% |            1,306 |
| `LogisticRegression`                          | raw                  |           0.9148 |           96.73% |           52.78% |           37.25% |           43.68% |           39.58% |           38.29% |           87.50% |            1,683 |
| `LogisticRegression`                          | engineered           |           0.9698 |           96.60% |           50.00% |           23.53% |           32.00% |           26.32% |           35.61% |           90.48% |            1,979 |
| `RandomForestClassifier`                      | raw                  |           0.3763 |           98.00% |           69.81% |           72.55% |           71.15% |           71.98% |           65.49% |           96.96% |          832,993 |
| `RandomForestClassifier`                      | engineered           |           0.4168 |           99.27% |           91.67% |           86.27% |           88.89% |           87.30% |           87.35% |           98.10% |          561,659 |
| `HistGradientBoostingClassifier`              | raw                  |           0.4923 |           96.80% |           51.76% |           86.27% |           64.71% |           76.12% |           75.33% |           98.40% |           82,333 |
| **`HistGradientBoostingClassifier`** ✅ | **engineered** | **0.7435** | **99.07%** | **84.91%** | **88.24%** | **86.54%** | **87.55%** | **91.69%** | **98.91%** | **84,184** |

### Held-Out Test Evaluation (`ai4i-v1-95ec65a97e`, 1,500 rows, 51 failures)

- **Accuracy:** 99.07% · **Precision:** 87.76% · **Recall:** 84.31% · **F1:** 86.00% · **F2:** 84.98%
- **Average Precision:** 90.41% · **ROC-AUC:** 98.52% · **Brier Loss:** 0.0127
- **Confusion Matrix:** `[[1443, 6], [8, 43]]` (6 false positives, 8 false negatives)
- **Reload Verification:** `0.0` max absolute score difference between fitted and reloaded pipeline
- **Local Model Inference (100 samples, 3 warmups):** median **3.89 ms**, p95 **6.16 ms**, batch **39,814 rows/s**

Test detection by failure mode: `OSF` 15/15 (0 missed), `HDF` 17/18 (1 missed), `PWF` 12/13 (1 missed), `TWF` 2/8 (6 missed — random tool-wear failures remain harder to separate from normal operating conditions).

Charts generated locally in `ml/reports/`: `distributions.png`, `confusion_matrix.png`, `precision_recall.png`, `model_comparison.csv`, `permutation_importance.csv`.

| Test Confusion Matrix | Precision–Recall Curve |
| --- | --- |
| ![Confusion matrix](ml/reports/confusion_matrix.png) | ![Precision-recall curve](ml/reports/precision_recall.png) |

---

## Performance Benchmarks (Real Trained Model, Loopback API)

Measured via `python -m scripts.benchmark` on Windows 11 / Python 3.11.6 (`50` samples, `5` warmups, `ai4i-v1-95ec65a97e`):

| Operation                                                                        |   Median |      P95 |
| -------------------------------------------------------------------------------- | -------: | -------: |
| `POST /api/predictions` (validation + ML + sensitivity + SQLite write + audit) | 24.82 ms | 45.06 ms |
| `GET /api/dashboard/summary`                                                   | 14.68 ms | 17.18 ms |
| `GET /api/dashboard/trends`                                                    | 25.31 ms | 29.46 ms |
| Dashboard pair (summary + trends)                                                | 34.22 ms | 47.48 ms |
| SQLite history query (20 rows)                                                   | 0.044 ms | 0.053 ms |

---

## Setup & One-Command Usage (Windows PowerShell)

Prerequisites: Python 3.11, Node.js 22+, Git, and Windows 10/11 (the setup script installs the local `.NET 10` SDK inside `.dotnet/` if missing).

```powershell
# 1. Install dependencies, initialize SQLite & local demo credentials, build desktop & web
.\scripts\setup.ps1

# 2. Validate UCI AI4I 2020, train, benchmark, reload-check, and publish ml/reports/
.\scripts\train.ps1 -PublishReports

# 3. Launch Backend + Web + Windows Desktop (or use -WebOnly / -DesktopOnly)
.\scripts\start.ps1 -All

# 4. Run lint and test suites
.\scripts\test.ps1

# 5. Stop EquipSense-owned processes cleanly
.\scripts\stop.ps1
```

- **Web App:** `http://localhost:3000`
- **Backend API:** `http://127.0.0.1:8000` · **Swagger UI:** `http://127.0.0.1:8000/docs`
- **Windows Desktop Binary:** `desktop\EquipSense.Desktop\bin\Release\net10.0-windows\EquipSense.Desktop.exe`
- **Local Demo Credentials:** Generated uniquely on first bootstrap and stored privately in Git-ignored `.local-prep/DEMO_CREDENTIALS.md` (`admin@equipsense.test`, `engineer@equipsense.test`, `viewer@equipsense.test`). Never commit credentials.

---

## Power BI Export Guide

All 7 reports (`/reports` in Web, **Alerts & reports** in Desktop, or `GET /api/reports/{kind}/export`) download UTF-8 BOM CSV files safe for Excel and Power BI. Load them via *Get Data → Text/CSV* and configure these suggested relationships:

- `equipment[id]` (1) → (*) `readings[equipment_id]`
- `equipment[id]` (1) → (*) `predictions[equipment_id]`
- `equipment[id]` (1) → (*) `maintenance[equipment_id]`
- `predictions[id]` (1) → (*) `alerts[prediction_id]`
- Optional Date table linked to `recorded_at`, `due_date`, and `created_at` (UTC).

---

## Verification Summary

| Suite                                                | Result                                                                 | Notes                                                                                                                         |
| ---------------------------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Machine learning (`pytest ml/tests`)               | **32 passed**                                                    | Schema, leakage, splitting, reload, extrapolation, tamper detection                                                           |
| Backend API (`pytest backend/tests`)               | **41 passed** (97% stmt coverage on 40 core + 1 real-model test) | Accounts, RBAC, CSRF, concurrent duplicate work orders, preventive scheduling, CSV import/export, direct trained-model parity |
| Python lint (`ruff check`)                         | **0 issues**                                                     | `backend`, `ml`, `scripts`                                                                                              |
| Windows desktop (`dotnet build` + `dotnet test`) | **22 passed**                                                    | ApiClient security/serialization, Prediction, Troubleshooting, Reports/Export, Settings, RBAC                                 |
| Web frontend (`tsc`, `eslint`, `vitest`, `next build`) | **0 TS errors, 0 lint warnings, 6 passed, 30/30 routes built** | API client, CSRF, validation sanitization, redirect safety, production build |
| Browser E2E (`playwright` on system Edge) | **3 passed (16.3s)** | Public routes, auth & demo isolation, RBAC, troubleshooting run, CSV export download, dark/light toggle, 6 responsive viewports (1920 → 360 px), logout |
| Cross-client & live WPF desktop | **Verified** | Live REST → Next.js proxy prediction parity (`score` match within `1e-10`), `EquipSense.Desktop.exe` launched cleanly against real FastAPI backend (`PrintWindow` captured) |

---

## Documentation

- [API Reference](docs/api-reference.md) — shared REST contract for Web and Desktop
- [Machine Learning Details](docs/machine-learning.md) — feature pipeline, operating point, calibration, sensitivity notes
- [Research Review](docs/research-review.md) — literature context, imbalanced evaluation, explainability limits
- [Data Provenance](data/README.md) — UCI AI4I 2020 checksums, column mapping, data quality findings

---

## Limitations & Future Improvements

- Synthetic dataset: results on physical machinery remain unvalidated; engineered features likely benefit from the synthetic generator's structure.
- Operating-condition classification only — no RUL estimation, time-to-failure horizon, or causal root-cause identification.
- Uncalibrated ranking scores; threshold (`0.7435`) uses an illustrative 50% precision floor rather than site-specific downtime/inspection cost modeling.
- `TWF` (tool-wear) failures had lower held-out recall (2/8) than `OSF` (15/15), `HDF` (17/18), and `PWF` (12/13).
- Single-process SQLite & in-memory rate limiter/simulator suit local workstation demonstrations; multi-node deployment would require PostgreSQL, Redis, and a dedicated worker queue.
- Future work: real plant time-series ingestion (MQTT/OPC-UA), probability calibration (isotonic/Platt), cost-sensitive threshold tuning, multi-site RBAC, and scheduled background exports.

---

## License

See [LICENSE](LICENSE).
