"""Validation-only model and operating-point selection for the minority class."""

from io import BytesIO
from time import perf_counter

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.dummy import DummyClassifier
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    brier_score_loss,
    confusion_matrix,
    f1_score,
    fbeta_score,
    precision_recall_curve,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import FunctionTransformer, OneHotEncoder, StandardScaler

from ml.preprocess import SEED, derive_features
from ml.schema import BOUNDS, DERIVED, MODES, TARGET, TYPES

MIN_PRECISION = 0.50
WARMUPS = 3
TIMING_RUNS = 20


def candidates():
    """The same hyperparameters and split are used for each feature comparison."""
    yield DummyClassifier(strategy="prior"), False
    for engineered in (False, True):
        yield (
            LogisticRegression(class_weight="balanced", max_iter=500, random_state=SEED),
            engineered,
        )
        yield (
            RandomForestClassifier(
                n_estimators=100,
                min_samples_leaf=2,
                class_weight="balanced_subsample",
                random_state=SEED,
                n_jobs=1,
            ),
            engineered,
        )
        yield (
            HistGradientBoostingClassifier(
                max_iter=120,
                max_leaf_nodes=15,
                learning_rate=0.08,
                l2_regularization=1.0,
                early_stopping=False,
                class_weight="balanced",
                random_state=SEED,
            ),
            engineered,
        )


def pipeline_for(classifier, engineered: bool) -> Pipeline:
    numeric = [*BOUNDS, *(DERIVED if engineered else ())]
    transform = StandardScaler() if isinstance(classifier, LogisticRegression) else "passthrough"
    steps = []
    if engineered:
        steps.append(("physics", FunctionTransformer(derive_features, validate=False)))
    encode = ColumnTransformer(
        [
            ("measurements", transform, numeric),
            (
                "type",
                OneHotEncoder(categories=[list(TYPES)], sparse_output=False),
                ["product_type"],
            ),
        ]
    )
    return Pipeline([*steps, ("encode", encode), ("classifier", classifier)])


def operating_point(y, scores) -> tuple[float, bool]:
    """Maximize F2 above the precision floor. Break ties by precision, then cutoff."""
    precision, recall, thresholds = precision_recall_curve(y, scores)
    precision = precision[:-1]
    recall = recall[:-1]
    denominator = 4 * precision + recall
    f2 = np.divide(
        5 * precision * recall, denominator, out=np.zeros_like(precision), where=denominator > 0
    )
    eligible = np.flatnonzero(precision >= MIN_PRECISION)
    if not len(eligible):
        # A noncompetitive baseline still gets an interpretable operating point.
        return 0.5, False
    best = max(eligible, key=lambda i: (f2[i], precision[i], thresholds[i]))
    return float(thresholds[best]), True


def scores_at(y, scores, threshold: float) -> dict:
    prediction = np.asarray(scores) >= threshold
    matrix = confusion_matrix(y, prediction, labels=[0, 1])
    return {
        "accuracy": float(accuracy_score(y, prediction)),
        "precision": float(precision_score(y, prediction, zero_division=0)),
        "recall": float(recall_score(y, prediction, zero_division=0)),
        "f1": float(f1_score(y, prediction, zero_division=0)),
        "f2": float(fbeta_score(y, prediction, beta=2, zero_division=0)),
        "average_precision": float(average_precision_score(y, scores)),
        "roc_auc": float(roc_auc_score(y, scores)),
        "brier": float(brier_score_loss(y, scores)),
        "confusion_matrix": matrix.tolist(),
        "false_positives": int(matrix[0, 1]),
        "false_negatives": int(matrix[1, 0]),
    }


def test_diagnostics(frame: pd.DataFrame, scores: np.ndarray, threshold: float) -> dict:
    """Describe errors after model selection. Mode flags are never model inputs."""
    failures = frame[TARGET].to_numpy() == 1
    flagged = scores >= threshold
    modes = {name: frame[name].to_numpy() == 1 for name in MODES}
    modes["no_flag"] = ~np.logical_or.reduce(list(modes.values()))
    by_mode = {}
    for name, mask in modes.items():
        by_mode[name] = {
            "failures": int(np.sum(mask & failures)),
            "detected": int(np.sum(mask & failures & flagged)),
            "missed": int(np.sum(mask & failures & ~flagged)),
        }
    by_type = {}
    for variant in TYPES:
        mask = frame["Type"].to_numpy() == variant
        by_type[variant] = confusion_matrix(failures[mask], flagged[mask], labels=[0, 1]).tolist()
    return {"by_mode": by_mode, "by_type": by_type}


def times_ms(action, count=TIMING_RUNS) -> np.ndarray:
    for _ in range(WARMUPS):
        action()
    times = []
    for _ in range(count):
        start = perf_counter()
        action()
        times.append((perf_counter() - start) * 1000)
    return np.asarray(times)


def serialize(pipeline: Pipeline) -> bytes:
    buffer = BytesIO()
    joblib.dump(pipeline, buffer, compress=3)
    return buffer.getvalue()


def choose_model(
    train_x: pd.DataFrame, train_y: pd.Series, valid_x: pd.DataFrame, valid_y: pd.Series
):
    """Return the selected fitted training pipeline, its row and all validation rows."""
    comparison = []
    best = None
    best_rank = None
    one = valid_x.head(1)
    for classifier, engineered in candidates():
        pipeline = pipeline_for(classifier, engineered)
        start = perf_counter()
        pipeline.fit(train_x, train_y)
        training = perf_counter() - start
        scores = pipeline.predict_proba(valid_x)[:, 1]
        cutoff, eligible = operating_point(valid_y, scores)
        row = {
            "model": classifier.__class__.__name__,
            "features": "engineered" if engineered else "raw",
            "threshold": cutoff,
            "eligible": eligible,
            **scores_at(valid_y, scores, cutoff),
            "train_seconds": training,
            "inference_ms": float(np.median(times_ms(lambda p=pipeline: p.predict_proba(one)))),
            "size_bytes": len(serialize(pipeline)),
        }
        comparison.append(row)
        rank = (row["f2"], row["average_precision"], row["precision"], not engineered)
        if eligible and (best_rank is None or rank > best_rank):
            best = (pipeline, row)
            best_rank = rank
        print(
            f"{row['model']} ({row['features']}) validation F2 {row['f2']:.4f} "
            f"| precision {row['precision']:.4f} | recall {row['recall']:.4f}",
            flush=True,
        )
    if best is None:
        raise RuntimeError("No validation operating point met the minimum precision")
    return *best, comparison
