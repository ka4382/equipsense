"""Run the locked AI4I protocol and create a local trusted inference artifact."""

import argparse
import hashlib
import json
import platform
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter

import numpy as np
import pandas as pd
import sklearn
from sklearn.base import clone
from sklearn.calibration import calibration_curve
from sklearn.inspection import permutation_importance
from threadpoolctl import threadpool_limits

from ml.download_data import CSV_SHA256
from ml.evaluate import (
    MIN_PRECISION,
    TIMING_RUNS,
    WARMUPS,
    choose_model,
    operating_point,
    scores_at,
    serialize,
    test_diagnostics,
    times_ms,
)
from ml.predict import Predictor
from ml.preprocess import SEED, model_data, read_source, split_indices
from ml.schema import ARTIFACTS, BOUNDS, DERIVED, FEATURES, REPORTS, TYPES, UNITS


def write_json(path: Path, value: dict) -> None:
    path.write_text(json.dumps(value, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def save_model(folder, pipeline, x_train, selected, metrics):
    content = serialize(pipeline)
    checksum = hashlib.sha256(content).hexdigest()
    model_version = f"ai4i-v1-{checksum[:10]}"
    identity = {
        "model": selected["model"],
        "version": model_version,
        "threshold": selected["threshold"],
        "features": list(FEATURES),
    }
    metadata = {
        **identity,
        "feature_set": selected["features"],
        "engineered_features": list(DERIVED) if selected["features"] == "engineered" else [],
        "units": UNITS,
        "product_types": list(TYPES),
        "reference": {col: float(x_train[col].median()) for col in BOUNDS},
        "training_ranges": {
            col: [float(x_train[col].min()), float(x_train[col].max())] for col in BOUNDS
        },
        "dataset_sha256": CSV_SHA256,
        "pipeline_sha256": checksum,
        "size_bytes": len(content),
        "sklearn": sklearn.__version__,
        "score_type": "uncalibrated ranking score",
    }
    metrics.update(identity)
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "pipeline.joblib").write_bytes(content)
    write_json(folder / "metadata.json", metadata)
    write_json(folder / "metrics.json", metrics)
    return metadata


def ordered_check(pipeline, x, y):
    """Sensitivity diagnostic confined to original training rows in source order."""
    cut = int(0.7 * len(x))
    end = int(0.85 * len(x))
    fitted = clone(pipeline).fit(x.iloc[:cut], y.iloc[:cut])
    cutoff, eligible = operating_point(y.iloc[cut:end], fitted.predict_proba(x.iloc[cut:end])[:, 1])
    scores = fitted.predict_proba(x.iloc[end:])[:, 1]
    return {
        "train": cut,
        "validation": end - cut,
        "holdout": len(x) - end,
        "failures": int(y.iloc[end:].sum()),
        "threshold": cutoff,
        "eligible": eligible,
        **scores_at(y.iloc[end:], scores, cutoff),
    }


def benchmark(folder: Path, predictor: Predictor, x_valid: pd.DataFrame) -> dict:
    """Warm paths, then time repeated calls including input validation and conversion."""
    one = x_valid.head(1).to_dict("records")
    batch = x_valid.head(256).to_dict("records")
    latency = times_ms(lambda: predictor.predict(one), 100)
    explained = times_ms(lambda: predictor.explain(one))
    throughput = times_ms(lambda: predictor.predict(batch))
    return {
        "samples": len(latency),
        "warmups": WARMUPS,
        "median_ms": float(np.median(latency)),
        "p95_ms": float(np.percentile(latency, 95)),
        "explain_median_ms": float(np.median(explained)),
        "batch_rows": len(batch),
        "batch_samples": TIMING_RUNS,
        "batch_rows_per_second": float(len(batch) * 1000 / np.median(throughput)),
        "load_samples": 10,
        "load_ms": float(np.median(times_ms(lambda: Predictor(folder), 10))),
    }


def experiment(folder: Path, publish_reports: bool):
    frame = read_source()
    x, y = model_data(frame)
    split = split_indices(y)
    train_x, train_y = x.iloc[split.train], y.iloc[split.train]
    valid_x, valid_y = x.iloc[split.validation], y.iloc[split.validation]
    start = perf_counter()
    selected, winner, comparison = choose_model(train_x, train_y, valid_x, valid_y)
    elapsed = perf_counter() - start

    # All selection is complete. Freeze the pipeline and cutoff before opening test.
    print(
        f"Locked {winner['model']} ({winner['features']}), threshold {winner['threshold']:.8f}",
        flush=True,
    )
    metrics = {
        "dataset_size": len(x),
        "split": {"train": len(train_x), "validation": len(valid_x), "test": len(split.test)},
        "validation": comparison,
        "selection_seconds": elapsed,
    }
    metadata = save_model(folder, selected, train_x, winner, metrics)
    predictor = Predictor(folder)
    before = selected.predict_proba(valid_x)[:, 1]
    after = predictor.predict(valid_x.to_dict("records"))
    np.testing.assert_allclose(before, after, rtol=0, atol=1e-12)
    metrics["reload_max_abs_diff"] = float(np.max(np.abs(before - after)))

    test_x, test_y = x.iloc[split.test], y.iloc[split.test]
    scores = np.asarray(predictor.predict(test_x.to_dict("records")))
    metrics["test"] = scores_at(test_y, scores, winner["threshold"])
    metrics["failures"] = {
        "train": int(train_y.sum()),
        "validation": int(valid_y.sum()),
        "test": int(test_y.sum()),
    }
    observed, mean = calibration_curve(test_y, scores, n_bins=10, strategy="uniform")
    bins = np.searchsorted(np.linspace(0, 1, 11)[1:-1], scores)
    counts = np.bincount(bins)
    metrics["calibration"] = {
        "mean_score": mean.tolist(),
        "observed_rate": observed.tolist(),
        "counts": counts[counts > 0].tolist(),
    }
    metrics["test_diagnostics"] = test_diagnostics(
        frame.iloc[split.test], scores, winner["threshold"]
    )
    print(f"Held-out confusion matrix {metrics['test']['confusion_matrix']}", flush=True)

    ordered = np.sort(split.train)
    metrics["ordered_diagnostic"] = ordered_check(selected, x.iloc[ordered], y.iloc[ordered])
    importance = permutation_importance(
        selected,
        valid_x,
        valid_y,
        scoring="average_precision",
        n_repeats=10,
        random_state=SEED,
        n_jobs=1,
    )
    metrics["importance"] = [
        {"feature": name, "drop_ap": float(drop), "std": float(std)}
        for name, drop, std in zip(
            FEATURES, importance.importances_mean, importance.importances_std, strict=True
        )
    ]
    metrics["latency"] = benchmark(folder, predictor, valid_x)
    write_json(folder / "metrics.json", metrics)
    config = {
        "seed": SEED,
        "selection": "Validation F2, then average precision, precision and simpler features",
        "minimum_precision": MIN_PRECISION,
        "parameters": selected.named_steps["classifier"].get_params(),
        "python": platform.python_version(),
        "sklearn": sklearn.__version__,
        "numpy": np.__version__,
        "pandas": pd.__version__,
        "thread_limit": 2,
    }
    write_json(folder / "training.json", config)
    if publish_reports:
        from ml.report import publish

        publish(REPORTS, frame, metadata, metrics, config, test_y, scores)
    print(
        f"Verified reload, saved {metadata['size_bytes']:,} bytes, "
        f"median inference {metrics['latency']['median_ms']:.2f} ms.",
        flush=True,
    )
    return metrics


def run(publish_reports: bool = False):
    """Keep the previous local model intact if an experiment or check fails."""
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    with threadpool_limits(limits=2), TemporaryDirectory(dir=ARTIFACTS) as temp:
        folder = Path(temp)
        metrics = experiment(folder, publish_reports)
        for name in ("training.json", "metrics.json", "pipeline.joblib", "metadata.json"):
            (folder / name).replace(ARTIFACTS / name)
    return metrics


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--publish-reports", action="store_true", help="Also refresh tracked figures and metrics"
    )
    args = parser.parse_args()
    print("Validating the official UCI AI4I data...", flush=True)
    run(args.publish_reports)
