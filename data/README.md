# Data provenance

[AI4I 2020 Predictive Maintenance Dataset](https://archive.ics.uci.edu/dataset/601/ai4i+2020+predictive+maintenance+dataset), UCI Machine Learning Repository, 2020. [DOI 10.24432/C5HS5C](https://doi.org/10.24432/C5HS5C). Licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). EquipSense renames six columns, derives three continuous values and publishes aggregate statistics and evaluation outputs. The original synthetic observations remain unchanged.

From the repository root, run `.\.venv\Scripts\python.exe -m ml.download_data`. Training performs the same check automatically. The first run downloads the [official ZIP](https://archive.ics.uci.edu/static/public/601/ai4i+2020+predictive+maintenance+dataset.zip) into the ignored `data/raw/ai4i.zip` cache. For an offline machine, copy the original ZIP to that location. The loader validates the CSV every time, including the UTF-8 byte-order mark.

| Item | Verified value |
| --- | --- |
| ZIP SHA-256 at download | `f601f14294bcf190f9d720676b7f0aea46a26cde9ab8ebc7b4f8174d9d26b252` |
| `ai4i2020.csv` SHA-256 | `dc6630cd9b1f0f853922fad78a1b6436570d3f1ec863f1dd5c4340ac56bc8a8e` |
| CSV size | 522,048 bytes |
| Dimensions | 10,000 rows × 14 columns |
| Outcome | 339 failures and 9,661 non-failures |
| Distinct six-feature tuples | 10,000 |

## Column mapping

| CSV column | Model field | Unit or domain | Observed range, all rows |
| --- | --- | --- | --- |
| Type | product_type | L, M, H | 6,000 / 3,000 / 1,000 observations |
| Air temperature [K] | air_temp | K | 295.3–304.5 |
| Process temperature [K] | process_temp | K | 305.7–313.8 |
| Rotational speed [rpm] | rpm | rpm | 1,168–2,886 |
| Torque [Nm] | torque | N·m | 3.8–76.6 |
| Tool wear [min] | tool_wear | min | 0–253 |

The binary target is `Machine failure`. The six inputs exclude `UDI`, `Product ID`, the target, and the mode flags `TWF`, `HDF`, `PWF`, `OSF`, `RNF`. In 27 rows the combined mode flags disagree with the supplied target. We preserve the supplied label and count those discrepancies in the quality report.

The source has no timestamped asset history from which to infer remaining useful life. Its order reflects a synthetic generator that includes random walks. Operational timestamps and equipment identities belong to the separate application demonstrator. A score outside the observed ranges deserves extra scrutiny even if it passes the broader application bounds.

The ingestion checks reject changed schema or units, missing values, duplicate identifiers or observations, inconsistent product types, invalid measurements and non-binary labels. A checksum failure requires inspection of the upstream file before reuse. No silent substitutions or synthetic fallback are used for the benchmark.
