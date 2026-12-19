"""Fetch the official UCI archive once. Only the expected CSV is read, never extracted."""

import hashlib
import io
import urllib.request
import zipfile
from pathlib import Path

from ml.schema import ROOT

ARCHIVE = ROOT.parent / "data" / "raw" / "ai4i.zip"
SOURCE = (
    "https://archive.ics.uci.edu/static/public/601/ai4i+2020+predictive+maintenance+dataset.zip"
)
CSV_NAME = "ai4i2020.csv"
CSV_SHA256 = "dc6630cd9b1f0f853922fad78a1b6436570d3f1ec863f1dd5c4340ac56bc8a8e"
MAX_SIZE = 2_000_000


def checked_csv(content: bytes) -> bytes:
    """The CSV hash pins the experiment even if UCI repackages the ZIP."""
    if len(content) > MAX_SIZE:
        raise ValueError("AI4I archive exceeds the download limit")
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        if archive.namelist() != [CSV_NAME] or archive.getinfo(CSV_NAME).file_size > MAX_SIZE:
            raise ValueError("Unexpected AI4I archive members or size")
        csv_bytes = archive.read(CSV_NAME)
    if hashlib.sha256(csv_bytes).hexdigest() != CSV_SHA256:
        raise ValueError("AI4I CSV checksum changed. Verify the upstream dataset before training.")
    return csv_bytes


def load_csv(path: Path = ARCHIVE) -> bytes:
    if path.exists():
        return checked_csv(path.read_bytes())

    # UCI serves both the literal plus and percent-encoded forms.
    failures = []
    for url in (SOURCE, SOURCE.replace("+", "%2B")):
        try:
            with urllib.request.urlopen(url, timeout=35) as response:
                content = response.read(MAX_SIZE + 1)
            csv_bytes = checked_csv(content)
        except (OSError, ValueError, zipfile.BadZipFile) as exc:
            failures.append(str(exc))
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
        return csv_bytes
    raise RuntimeError(
        f"Download the official ZIP from {SOURCE} to {path}. " + " | ".join(failures)
    )


if __name__ == "__main__":
    content = load_csv()
    print(f"Verified {CSV_NAME}: {len(content):,} bytes, SHA256 {CSV_SHA256}")
