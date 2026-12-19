"""A small plumbing test with artificial labels, fully isolated from benchmark outputs."""

import json

import numpy as np
import pandas as pd
import pytest
from sklearn.dummy import DummyClassifier
from sklearn.linear_model import LogisticRegression

from ml import evaluate, train
from ml.predict import Predictor
from ml.preprocess import model_data, split_indices, validate_source
from ml.schema import HEADER


def synthetic_fixture():
    # Deliberately simple, separable fixture to test control flow only.
    rng = np.random.default_rng(18)
    samples = []
    for i in range(1, 401):
        kind = "LMH"[i % 3]
        label = int(i % 5 == 0)
        samples.append(
            [
                i,
                f"{kind}{i}",
                kind,
                300 + rng.normal(),
                310 + rng.normal(),
                1500,
                20 + 40 * label,
                i % 200,
                label,
                0,
                0,
                0,
                0,
                0,
            ]
        )
    return pd.DataFrame(samples, columns=HEADER)


def test_pipeline_runs_offline_and_keeps_test_out_of_selection(monkeypatch, tmp_path):
    fixture = synthetic_fixture()
    validate_source(fixture)
    x, y = model_data(fixture)
    split = split_indices(y)
    seen = set()

    def inspect_selection(x_train, y_train, x_valid, y_valid):
        seen.update(x_train.index)
        seen.update(x_valid.index)
        return evaluate.choose_model(x_train, y_train, x_valid, y_valid)

    monkeypatch.setattr(train, "ARTIFACTS", tmp_path)
    monkeypatch.setattr(train, "read_source", lambda: fixture)
    monkeypatch.setattr(train, "choose_model", inspect_selection)
    monkeypatch.setattr(
        evaluate,
        "candidates",
        lambda: [
            (DummyClassifier(strategy="prior"), False),
            (LogisticRegression(max_iter=100), True),
        ],
    )
    metrics = train.run()
    assert seen == set(split.train) | set(split.validation)
    assert seen.isdisjoint(set(split.test))
    assert metrics["split"] == {"train": 280, "validation": 60, "test": 60}
    assert metrics["model"] == "LogisticRegression"
    assert metrics["reload_max_abs_diff"] <= 1e-12
    assert sum(metrics["calibration"]["counts"]) == len(split.test)
    assert metrics["test_diagnostics"]["by_mode"]["no_flag"]["failures"] == 12
    assert np.array_equal(
        np.sum(list(metrics["test_diagnostics"]["by_type"].values()), axis=0),
        metrics["test"]["confusion_matrix"],
    )
    loaded = Predictor(tmp_path)
    test_data = x.iloc[split.test].to_dict("records")
    scores = loaded.predict(test_data)
    assert metrics["test"] == evaluate.scores_at(y.iloc[split.test], scores, metrics["threshold"])
    assert json.loads((tmp_path / "metrics.json").read_text(encoding="utf-8")) == metrics

    def fail_after_selection(*_):
        raise RuntimeError("fixture interruption")

    monkeypatch.setattr(train, "benchmark", fail_after_selection)
    with pytest.raises(RuntimeError, match="interruption"):
        train.run()
    assert Predictor(tmp_path).metrics == metrics


def test_constant_measurement_is_null_in_quality_report():
    from ml.report import quality

    result = quality(synthetic_fixture())
    assert result["pearson_correlations"]["rpm"]["torque"] is None
    assert result["failure_without_flag"] == 80
    assert json.loads(json.dumps(result, allow_nan=False))["rows"] == 400
