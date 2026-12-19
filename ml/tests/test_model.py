"""Small offline pipeline checks. Exercises persistence without the UCI archive."""

import json

import numpy as np
import pandas as pd
import pytest
from sklearn.linear_model import LogisticRegression
from threadpoolctl import threadpool_limits

from ml.evaluate import operating_point, pipeline_for, scores_at
from ml.predict import Predictor
from ml.schema import FEATURES
from ml.train import save_model


@pytest.fixture
def rows():
    return [
        dict(zip(FEATURES, values, strict=True))
        for values in (
            ("L", 300.0, 310.0, 1500, 40.0, 60),
            ("M", 302.0, 310.0, 1300, 70.0, 220),
            ("H", 299.0, 309.0, 1600, 38.0, 50),
            ("L", 301.0, 309.0, 1400, 66.0, 225),
        )
    ]


@pytest.fixture
def fitted(rows, tmp_path):
    x = pd.DataFrame.from_records(rows)
    model = pipeline_for(LogisticRegression(max_iter=100), engineered=True)
    with threadpool_limits(limits=2):
        model.fit(x, [0, 1, 0, 1])
    winner = {"model": "LogisticRegression", "threshold": 0.43, "features": "engineered"}
    save_model(tmp_path, model, x, winner, {})
    return model


def test_selection_prefers_recall_with_precision_floor():
    y = [1, 0, 1, 0, 0, 1, 0]
    scores = [0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65]
    assert operating_point(y, scores) == (0.7, True)
    metrics = scores_at(y, scores, 0.7)
    assert metrics["precision"] == 0.5
    assert metrics["recall"] == 1
    assert metrics["confusion_matrix"] == [[1, 3], [0, 3]]
    assert metrics["f2"] == pytest.approx(5 / 6)
    assert metrics["false_positives"] == 3
    assert metrics["false_negatives"] == 0
    assert operating_point([0, 0, 1], [0.1] * 3) == (0.5, False)


def test_reload_and_sensitivity_agree_with_pipeline(rows, fitted, tmp_path):
    predictor = Predictor(tmp_path)
    expected = fitted.predict_proba(pd.DataFrame.from_records(rows))[:, 1]
    np.testing.assert_allclose(expected, predictor.predict(rows), rtol=0, atol=1e-12)
    explained = predictor.explain(rows)
    np.testing.assert_allclose(expected, [score for score, _ in explained])
    assert all(len(notes) == 2 and "reference" in notes[0] for _, notes in explained)
    assert predictor.predict([]) == predictor.explain([]) == []
    assert predictor.metadata["reference"]["torque"] == 53
    assert predictor.metrics["threshold"] == 0.43
    assert predictor.predict(rows[:1])[0] == pytest.approx(expected[0])
    with pytest.raises(ValueError, match="features"):
        predictor.explain([{**rows[0], "HDF": 1}])


def test_training_scaler_ignores_inference_distribution(rows, fitted):
    scaler = fitted.named_steps["encode"].named_transformers_["measurements"]
    expected = np.mean([r["air_temp"] for r in rows])
    assert scaler.mean_[0] == expected
    fitted.predict_proba(pd.DataFrame.from_records([{**rows[0], "air_temp": 350.0}]))
    assert scaler.mean_[0] == expected


def test_warns_about_extrapolation_and_preserves_score(rows, fitted, tmp_path):
    predictor = Predictor(tmp_path)
    sample = {**rows[0], "air_temp": 320, "rpm": 2200}
    ((score, notes),) = predictor.explain([sample])
    assert score == pytest.approx(predictor.predict([sample])[0])
    assert notes[0] == "Outside the training range: Air temp 320 K, Speed 2200 rpm"
    assert len(notes) == 3


def test_reject_damaged_pipeline_before_loading(fitted, tmp_path):
    (tmp_path / "pipeline.joblib").write_bytes(b"bad data")
    with pytest.raises(ValueError, match="Damaged"):
        Predictor(tmp_path)


@pytest.mark.parametrize("field", ["threshold", "version", "model"])
def test_reject_inconsistent_metadata(fitted, tmp_path, field):
    path = tmp_path / "metrics.json"
    metrics = json.loads(path.read_text(encoding="utf-8"))
    metrics[field] = None
    path.write_text(json.dumps(metrics), encoding="utf-8")
    with pytest.raises(ValueError, match="Inconsistent"):
        Predictor(tmp_path)
