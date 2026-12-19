"""Aggregate quality checks and figures, generated only after the benchmark is locked."""

import json
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from matplotlib.colors import LinearSegmentedColormap
from matplotlib.ticker import PercentFormatter
from sklearn.metrics import precision_recall_curve

from ml.preprocess import model_data
from ml.schema import BOUNDS, COLUMNS, MODES, TARGET, TYPES, UNITS

plt.switch_backend("Agg")

INK = "#102A43"
BLUE = "#155EEF"
TEAL = "#087F8C"
GRID = "#DFE7F0"


def quality(frame: pd.DataFrame) -> dict:
    x, y = model_data(frame)
    measurements = x.loc[:, list(BOUNDS)]
    flags = frame.loc[:, list(MODES)].any(axis=1)
    correlations = measurements.assign(**{TARGET: y}).corr()
    return {
        "rows": len(frame),
        "columns": len(frame.columns),
        "missing": frame.isna().sum().to_dict(),
        "duplicate_rows": int(frame.duplicated().sum()),
        "duplicate_measurements": int(frame.duplicated(subset=list(COLUMNS)).sum()),
        "failures": int(y.sum()),
        "non_failures": int((y == 0).sum()),
        "failure_rate": float(y.mean()),
        "by_type": y.groupby(x.product_type)
        .agg(["size", "sum", "mean"])
        .rename(columns={"size": "rows", "sum": "failures", "mean": "failure_rate"})
        .to_dict("index"),
        "mode_counts": frame.loc[:, list(MODES)].sum().to_dict(),
        "failure_without_flag": int(((y == 1) & ~flags).sum()),
        "flag_without_failure": int(((y == 0) & flags).sum()),
        "numeric_summary": measurements.describe().to_dict(),
        # Constant columns have undefined correlations. Represent them as JSON null.
        "pearson_correlations": correlations.astype(object)
        .where(correlations.notna(), None)
        .to_dict(),
    }


def style(axis) -> None:
    axis.grid(axis="y", color=GRID, linewidth=0.8)
    axis.set_axisbelow(True)
    axis.spines[["top", "right"]].set_visible(False)
    axis.spines[["left", "bottom"]].set_color(GRID)


def save(figure, path):
    figure.savefig(path, dpi=140, facecolor="white", bbox_inches="tight", pad_inches=0.25)
    plt.close(figure)


def distributions(frame: pd.DataFrame, path: Path):
    x, y = model_data(frame)
    figure, panels = plt.subplots(2, 3, figsize=(11.8, 6.3), layout="constrained")
    figure.suptitle(
        f"AI4I 2020   /   {len(x):,} synthetic observations", fontsize=16, fontweight="bold"
    )
    for name, axis in zip(BOUNDS, panels.flat, strict=False):
        style(axis)
        axis.hist(x[name], bins=25, color=TEAL, rwidth=0.94)
        label = name.replace("_", " ").capitalize() if name != "rpm" else "Rotational speed"
        axis.set_title(f"{label} ({UNITS[name]})", loc="left")
        axis.set_ylabel("Rows")
    axis = panels[1, 2]
    style(axis)
    rates = y.groupby(x.product_type).mean().reindex(TYPES)
    bars = axis.bar(TYPES, rates, color=BLUE, width=0.65)
    axis.set_title("Failure rate by product type", loc="left")
    axis.set_ylim(0, rates.max() * 1.25)
    axis.yaxis.set_major_formatter(PercentFormatter(1))
    axis.bar_label(bars, labels=[f"{r:.2%}" for r in rates], padding=4)
    save(figure, path)


def matrix(test: dict, path: Path):
    figure, axis = plt.subplots(figsize=(5.6, 4.6), layout="constrained")
    counts = np.array(test["confusion_matrix"])
    fractions = counts / counts.sum(axis=1, keepdims=True)
    palette = LinearSegmentedColormap.from_list("navy", ["#EDF4FF", INK])
    axis.imshow(fractions, vmin=0, vmax=1, cmap=palette)
    for (i, j), count in np.ndenumerate(counts):
        share = fractions[i, j]
        axis.text(
            j,
            i,
            f"{count:,}\n{share:.1%}",
            ha="center",
            va="center",
            color="white" if share > 0.6 else INK,
            fontsize=15,
            fontweight="bold",
        )
    labels = ["No failure", "Failure"]
    axis.set_xticks([0, 1], labels)
    axis.set_yticks([0, 1], labels)
    axis.tick_params(length=0, pad=8)
    axis.spines[:].set_visible(False)
    axis.set_xlabel("Predicted", labelpad=10)
    axis.set_ylabel("Actual", labelpad=10)
    axis.set_title("Test counts and share of each actual class", pad=15, fontweight="bold")
    save(figure, path)


def pr_curve(test_y, scores, test, path):
    precision, recall, _ = precision_recall_curve(test_y, scores)
    figure, axis = plt.subplots(figsize=(6.5, 4.6), layout="constrained")
    style(axis)
    axis.step(
        recall,
        precision,
        where="post",
        color=BLUE,
        linewidth=2.2,
        label=f"Average precision {test['average_precision']:.3f}",
    )
    axis.axhline(test_y.mean(), color=INK, linestyle="--", label=f"Prevalence {test_y.mean():.1%}")
    axis.scatter(
        test["recall"],
        test["precision"],
        s=85,
        c=TEAL,
        edgecolors="white",
        linewidths=1.2,
        zorder=3,
        label="Validation-selected cutoff",
    )
    axis.set(xlim=(0, 1.02), ylim=(0, 1.04), xlabel="Recall", ylabel="Precision")
    axis.xaxis.set_major_formatter(PercentFormatter(1))
    axis.yaxis.set_major_formatter(PercentFormatter(1))
    axis.legend(frameon=False, loc="lower left", bbox_to_anchor=(0.02, 0.10))
    axis.set_title("Failure detection on the held-out test set", pad=12, fontweight="bold")
    save(figure, path)


def publish(folder: Path, frame, metadata, metrics, config, test_y, scores):
    folder.mkdir(parents=True, exist_ok=True)
    for name, content in (
        ("metrics", metrics),
        ("metadata", metadata),
        ("training", config),
        ("data_quality", quality(frame)),
    ):
        (folder / f"{name}.json").write_text(
            json.dumps(content, indent=2, allow_nan=False) + "\n", encoding="utf-8"
        )
    pd.DataFrame(metrics["validation"]).to_csv(
        folder / "model_comparison.csv", index=False, lineterminator="\n"
    )
    importance = pd.DataFrame(metrics["importance"]).sort_values("drop_ap", ascending=False)
    importance.to_csv(folder / "permutation_importance.csv", index=False, lineterminator="\n")
    with plt.rc_context(
        {"text.color": INK, "axes.labelcolor": INK, "xtick.color": INK, "ytick.color": INK}
    ):
        distributions(frame, folder / "distributions.png")
        matrix(metrics["test"], folder / "confusion_matrix.png")
        pr_curve(test_y, scores, metrics["test"], folder / "precision_recall.png")
