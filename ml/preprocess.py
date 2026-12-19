"""Validate the source, project the allowed columns and partition before fitting."""

import io
from dataclasses import dataclass

import numpy as np
import pandas as pd
from sklearn.model_selection import train_test_split

from ml.download_data import load_csv
from ml.schema import BOUNDS, COLUMNS, FEATURES, HEADER, MODES, TARGET, TYPES

SEED = 42


@dataclass(frozen=True)
class Split:
    train: np.ndarray
    validation: np.ndarray
    test: np.ndarray


def read_source() -> pd.DataFrame:
    frame = pd.read_csv(io.BytesIO(load_csv()), encoding="utf-8-sig")
    if len(frame) != 10_000:
        raise ValueError("Expected the pinned 10,000 AI4I observations")
    validate_source(frame)
    return frame


def validate_source(frame: pd.DataFrame) -> None:
    if tuple(frame.columns) != HEADER:
        raise ValueError("Unexpected AI4I columns, order or physical units")
    if frame.empty or frame.isna().any().any():
        raise ValueError("Empty or incomplete AI4I observations")
    if not frame["UDI"].is_unique or not frame["Product ID"].is_unique:
        raise ValueError("Duplicate observation identifier")
    if not pd.api.types.is_integer_dtype(frame["UDI"]) or (frame["UDI"] < 1).any():
        raise ValueError("Expected positive integer UDI")
    if frame.duplicated(subset=list(COLUMNS)).any():
        raise ValueError("Duplicate feature vectors would risk overlap between splits")
    if not frame["Type"].isin(TYPES).all():
        raise ValueError("Unknown product type")
    product = frame["Product ID"].astype(str)
    if not (product.str.fullmatch(r"[LMH][0-9]+") & (product.str[0] == frame["Type"])).all():
        raise ValueError("Product ID and type are inconsistent")
    if not frame[[TARGET, *MODES]].isin([0, 1]).all().all():
        raise ValueError("Expected binary outcomes")
    for column, feature in COLUMNS.items():
        if feature == "product_type":
            continue
        series = frame[column]
        if (
            not pd.api.types.is_numeric_dtype(series)
            or pd.api.types.is_bool_dtype(series)
            or not series.between(*BOUNDS[feature]).all()
        ):
            raise ValueError(f"Invalid numeric values in {column}")
        if feature in {"rpm", "tool_wear"} and (series % 1 != 0).any():
            raise ValueError(f"Expected integer observations in {column}")


def model_data(frame: pd.DataFrame) -> tuple[pd.DataFrame, pd.Series]:
    """Positive allowlist. No identifier, outcome or failure subtype can enter X."""
    x = frame.loc[:, list(COLUMNS)].rename(columns=COLUMNS)
    return x, frame[TARGET].astype(int)


def split_indices(y: pd.Series) -> Split:
    train, holdout = train_test_split(
        np.arange(len(y)), test_size=0.30, random_state=SEED, stratify=y
    )
    validation, test = train_test_split(
        holdout, test_size=0.5, random_state=SEED, stratify=y.iloc[holdout]
    )
    return Split(train, validation, test)


def derive_features(x: pd.DataFrame) -> pd.DataFrame:
    """Continuous relationships, with no failure flags or published cutoffs."""
    if tuple(x.columns) != FEATURES:
        raise ValueError("Unexpected model input schema")
    # Eliminate binary floating-point noise when subtracting decimal kelvin values.
    return x.assign(
        thermal_gap_k=(x.process_temp - x.air_temp).round(10),
        power_w=x.torque * x.rpm * (2.0 * np.pi / 60.0),
        wear_torque=(x.torque * x.tool_wear).round(10),
    )
