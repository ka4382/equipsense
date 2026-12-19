"""Local inference with a fitted pipeline and an explicit input schema."""

import hashlib
import io
import json
from pathlib import Path

import joblib
import pandas as pd
import sklearn

from ml.schema import ARTIFACTS, FEATURES, UNITS, check_row


class Predictor:
    """Construct once per process. Load only artifacts generated locally by ml.train."""

    def __init__(self, directory: Path = ARTIFACTS):
        self.metadata = json.loads((directory / "metadata.json").read_text(encoding="utf-8"))
        self.metrics = json.loads((directory / "metrics.json").read_text(encoding="utf-8"))
        if self.metadata["sklearn"] != sklearn.__version__:
            raise RuntimeError("scikit-learn version changed. Rebuild with python -m ml.train")
        if self.metadata["features"] != list(FEATURES) or any(
            self.metrics[key] != self.metadata[key] for key in ("model", "version", "threshold")
        ):
            raise ValueError("Inconsistent model artifacts. Rebuild with python -m ml.train")
        content = (directory / "pipeline.joblib").read_bytes()
        if hashlib.sha256(content).hexdigest() != self.metadata["pipeline_sha256"]:
            raise ValueError("Damaged model artifact. Rebuild with python -m ml.train")
        self._pipeline = joblib.load(io.BytesIO(content))

    def predict(self, rows: list[dict]) -> list[float]:
        """Return uncalibrated failure scores, in input order."""
        if not rows:
            return []
        for row in rows:
            check_row(row)
        return self._scores(rows)

    def _scores(self, rows: list[dict]) -> list[float]:
        frame = pd.DataFrame.from_records(rows, columns=FEATURES)
        return self._pipeline.predict_proba(frame)[:, 1].tolist()

    def explain(self, rows: list[dict]) -> list[tuple[float, list[str]]]:
        """Report sensitivity to replacing one measurement with its training median.

        Derived features are recomputed by the pipeline after each change. These
        comparisons do not identify causes or recommend changes to a machine.
        """
        if not rows:
            return []
        reference = self.metadata["reference"]
        evaluation = []
        for row in rows:
            check_row(row)
            evaluation.append(row)
            evaluation.extend({**row, name: reference[name]} for name in UNITS)
        scores = self._scores(evaluation)
        result = []
        for i, row in enumerate(rows):
            offset = i * (len(UNITS) + 1)
            actual = scores[offset]
            impacts = []
            outside = []
            for j, (name, unit) in enumerate(UNITS.items(), 1):
                delta = actual - scores[offset + j]
                label = name.replace("_", " ").capitalize() if name != "rpm" else "Speed"
                lower, upper = self.metadata["training_ranges"][name]
                if not lower <= row[name] <= upper:
                    outside.append(f"{label} {row[name]:g} {unit}")
                message = (
                    f"{label} {row[name]:g} {unit}: score {delta:+.4f} "
                    f"vs {reference[name]:g} {unit} reference"
                )
                impacts.append((abs(delta), message))
            notes = [text for _, text in sorted(impacts, reverse=True)[:2]]
            if outside:
                notes.insert(0, "Outside the training range: " + ", ".join(outside))
            result.append((actual, notes))
        return result
