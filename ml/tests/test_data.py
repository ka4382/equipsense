"""Offline checks. All records here are test fixtures, never benchmark results."""

import io
import zipfile

import numpy as np
import pandas as pd
import pytest

from ml.download_data import checked_csv
from ml.preprocess import derive_features, model_data, split_indices, validate_source
from ml.schema import FEATURES, HEADER, MODES, TARGET, check_row


@pytest.fixture
def valid_frame():
    return pd.DataFrame(
        [
            [1, "L101", "L", 300.0, 310.0, 1500, 40.0, 60, 0, 0, 0, 0, 0, 0],
            [2, "M102", "M", 301.0, 309.0, 1300, 70.0, 220, 1, 0, 1, 0, 0, 0],
        ],
        columns=HEADER,
    )


def test_archive_must_contain_pinned_csv():
    for filename in ("../unknown.csv", "ai4i2020.csv"):
        stream = io.BytesIO()
        with zipfile.ZipFile(stream, "w") as archive:
            archive.writestr(filename, b"fixture,not UCI")
        with pytest.raises(ValueError):
            checked_csv(stream.getvalue())


def test_source_contract_and_units(valid_frame):
    validate_source(valid_frame)
    with pytest.raises(ValueError, match="units"):
        validate_source(valid_frame.rename(columns={"Air temperature [K]": "Air temperature [C]"}))
    with pytest.raises(ValueError, match="incomplete"):
        validate_source(valid_frame.assign(TWF=np.nan))
    with pytest.raises(ValueError, match="identifier"):
        validate_source(valid_frame.assign(UDI=1))
    with pytest.raises(ValueError, match="Duplicate feature"):
        validate_source(
            pd.concat([valid_frame, valid_frame.assign(UDI=[3, 4], **{"Product ID": ["L3", "M4"]})])
        )


@pytest.mark.parametrize(
    "column,value",
    [
        ("Type", "X"),
        ("Product ID", "H011"),
        ("Air temperature [K]", 26.85),
        ("Rotational speed [rpm]", 5.1),
        ("Tool wear [min]", -1),
        ("Torque [Nm]", "ten"),
        ("Machine failure", -1),
    ],
)
def test_reject_invalid_dataset_values(valid_frame, column, value):
    with pytest.raises(ValueError):
        validate_source(valid_frame.assign(**{column: value}))


def test_allowlist_blocks_identifiers_modes_and_other_columns(valid_frame):
    x, y = model_data(valid_frame)
    assert tuple(x.columns) == FEATURES
    assert y.tolist() == [0, 1]
    changed = valid_frame.assign(UDI=84, extra_target=1, **{"Product ID": "H9", TARGET: 1})
    changed[list(MODES)] = 1
    pd.testing.assert_frame_equal(x, model_data(changed)[0])
    with pytest.raises(ValueError, match="schema"):
        derive_features(x.assign(HDF=1))


def test_feature_engineering_physics(valid_frame):
    x, _ = model_data(valid_frame)
    transformed = derive_features(x)
    assert transformed.thermal_gap_k.tolist() == [10.0, 8.0]
    assert transformed.power_w.iloc[0] == pytest.approx(2000 * np.pi)
    assert transformed.wear_torque.tolist() == [2400.0, 15400.0]
    assert x.shape[1] == 6
    same_gap = x.assign(air_temp=[299.9, 300.0], process_temp=[307.8, 307.9])
    assert derive_features(same_gap).thermal_gap_k.tolist() == [7.9, 7.9]


@pytest.mark.parametrize(
    "field,value",
    [
        ("product_type", "A"),
        ("torque", np.inf),
        ("torque", np.nan),
        ("tool_wear", -1),
        ("air_temp", 27),
        ("rpm", True),
        ("rpm", "1500"),
        ("UDI", 1),
        ("TWF", 0),
        ("Machine failure", 0),
    ],
)
def test_reject_invalid_model_inputs(valid_frame, field, value):
    row = model_data(valid_frame)[0].iloc[0].to_dict()
    check_row(row)
    with pytest.raises(ValueError):
        check_row({**row, field: value})
    with pytest.raises(ValueError):
        check_row({k: v for k, v in row.items() if k != "rpm"})


def test_split_is_reproducible_stratified_and_disjoint():
    y = pd.Series([0] * 960 + [1] * 40)
    first = split_indices(y)
    second = split_indices(y)
    members = [first.train, first.validation, first.test]
    assert [len(i) for i in members] == [700, 150, 150]
    assert [int(y.iloc[i].sum()) for i in members] == [28, 6, 6]
    assert sorted(np.concatenate(members)) == list(range(len(y)))
    for a, b in zip(members, (second.train, second.validation, second.test), strict=True):
        np.testing.assert_array_equal(a, b)
