"""Shared, unit-specific model input contract. Deliberately excludes all IDs and labels."""

from math import isfinite
from numbers import Real
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ARTIFACTS = ROOT / "artifacts"
REPORTS = ROOT / "reports"
TYPES = ("L", "M", "H")

# Demonstration input guardrails, wider than the training sample's observed range.
BOUNDS = {
    "air_temp": (250, 350),
    "process_temp": (250, 400),
    "rpm": (1, 5000),
    "torque": (0, 150),
    "tool_wear": (0, 500),
}
FEATURES = ("product_type", *BOUNDS)
UNITS = {"air_temp": "K", "process_temp": "K", "rpm": "rpm", "torque": "Nm", "tool_wear": "min"}
DERIVED = ("thermal_gap_k", "power_w", "wear_torque")
COLUMNS = dict(
    zip(
        (
            "Type",
            "Air temperature [K]",
            "Process temperature [K]",
            "Rotational speed [rpm]",
            "Torque [Nm]",
            "Tool wear [min]",
        ),
        FEATURES,
        strict=True,
    )
)
TARGET = "Machine failure"
MODES = ("TWF", "HDF", "PWF", "OSF", "RNF")
HEADER = ("UDI", "Product ID", *COLUMNS, TARGET, *MODES)


def check_row(row: dict) -> None:
    """Reject schema drift, extra labels, NaNs and physically implausible inputs."""
    if not isinstance(row, dict) or row.keys() != set(FEATURES):
        raise ValueError(f"Expected exactly these features: {', '.join(FEATURES)}")
    if not isinstance(row["product_type"], str) or row["product_type"] not in TYPES:
        raise ValueError("product_type must be L, M or H")
    for name, (low, high) in BOUNDS.items():
        value = row[name]
        if (
            isinstance(value, bool)
            or not isinstance(value, Real)
            or not low <= value <= high
            or not isfinite(value)
        ):
            raise ValueError(f"Expected {name} between {low} and {high} {UNITS[name]}")
