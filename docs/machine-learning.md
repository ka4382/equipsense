# How the failure classifier works

The model ranks one set of equipment readings for the **current** `Machine failure` label in UCI AI4I. A high score gives the operator a reason to inspect the observation. It cannot say how long an asset will last, forecast the next failure date, establish the cause, or certify operation.

## Reproduce the experiment

Run from the repository root after setup.

```powershell
.\.venv\Scripts\python.exe -m ml.train
.\.venv\Scripts\python.exe -m pytest -q ml/tests
```

Training downloads the [official data](../data/README.md) if needed. The CLI writes `pipeline.joblib`, `metadata.json`, `metrics.json` and `training.json` into ignored `ml/artifacts/`. To regenerate the published charts and aggregate reports as well, run `.\.venv\Scripts\python.exe -m ml.train --publish-reports`. Machine timings will vary. The offline tests use small artificial fixtures in isolated directories and contribute no benchmark measurements.

The pipeline includes feature generation, encoding, optional scaling and the fitted classifier. [Joblib deserialization can run arbitrary code](https://scikit-learn.org/stable/model_persistence.html). Use only the pipeline trained locally from reviewed source. A digest check catches accidental damage but does not establish the origin of a file.

## Experiment design

```mermaid
flowchart TD
    A[Verify UCI file and schema] --> B[Allow six features and isolate target]
    B --> C[Stratified partition with seed 42]
    C --> D[Fit seven candidate pipelines on 7,000 rows]
    C --> E[1,500 validation observations]
    D --> F[Select pipeline and threshold]
    E --> F
    F --> G[Save and reload the fitted pipeline]
    G --> H[Check scores on the same validation rows]
    C --> I[1,500 held-out rows]
    H --> J[Compute final test metrics]
    I --> J
```

[Preprocessing](../ml/preprocess.py) selects six columns by name. The identifiers, outcome and five mode labels never enter a fitted transform. We reject incomplete records, changed units or duplicate feature vectors before the split. A fixed encoder represents L, M and H separately. Only logistic regression standardizes numeric features, using statistics learned from training rows.

All learned classifiers use class balancing. The forest computes weights within each bootstrap sample. There is one majority-class baseline plus a raw-vs-engineered comparison for each of logistic regression, random forest and histogram gradient boosting. Each pair uses identical observations and hyperparameters. The three derived values have no binary flags or failure cutoffs.

| Feature | Formula | Interpretation |
| --- | --- | --- |
| Thermal gap | process temperature − air temperature | Difference in K |
| Mechanical power | torque × RPM × 2π / 60 | Watts, using angular speed in radians per second |
| Wear × torque | tool wear × torque | Interaction in min·N·m, an exposure proxy |

The synthetic generator itself uses related quantities, so this comparison is especially favorable to domain-informed features. Benefits on real equipment remain unknown.

## Selecting an operating point

[Model comparison code](../ml/evaluate.py) scans each model's distinct validation scores as candidate cutoffs. A row is classified positive if its score is greater than or equal to the chosen cutoff. We require at least 50% validation precision and maximize F2 within that constraint. F2 = 5PR / (4P + R), where P is precision and R is recall. This emphasizes catching failures while limiting false alarms. The floor is a demonstration choice, with no site-specific cost model behind it.

Ties between thresholds favor precision, then the higher cutoff. Candidates with no eligible cutoff are shown at 0.5 and excluded from selection. Models tie-break on average precision, precision and fewer engineered inputs. The winning **training-only fit** and cutoff are frozen before test scoring. Retraining on the validation rows would change the score scale and invalidate that selection protocol.

The classifier score is an uncalibrated ranking signal. We report [Brier loss and empirical failure frequency](https://scikit-learn.org/stable/modules/calibration.html) in ten equal-width score bins with sample counts for nonempty bins. Sparse bins can give unstable estimates, and Brier loss also reflects discrimination. The service's configurable review and alert bands belong to the operational workflow. They do not change the validation-selected classification threshold.

## How to read the evidence

- [Validation comparison](../ml/reports/model_comparison.csv) contains candidate metrics, compressed sizes, fit times and warm one-row pipeline timings. [Training configuration](../ml/reports/training.json) records the selected parameters and software versions.
- [Data quality](../ml/reports/data_quality.json) summarizes all observations after selection. It includes numeric distributions, Pearson correlations, failure rates by type and discrepancies between target and mode flags.
- [Permutation importance](../ml/reports/permutation_importance.csv) quantifies the mean drop in validation average precision over ten shuffles per original input. Each shuffle recomputes derived values. Correlation can lead to implausible combinations or apparent redundancy.
- [Inference](../ml/predict.py) changes one numeric input at a time to its training median, recomputes the model score and reports the two largest absolute changes. A positive change means the original observation scored higher than its single-field reference. A warning marks values outside the training range. These comparisons are descriptive. The separate troubleshooting rules supply human-readable observations and checks.
- [Research context](research-review.md) discusses decision support, class imbalance and limits on inference.
