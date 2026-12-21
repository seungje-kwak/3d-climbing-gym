"""datasets.yaml에서 enabled인 Roboflow 데이터셋을 YOLO 분할 형식으로 받음.

    ROBOFLOW_API_KEY=... python scripts/download_datasets.py

받은 곳: data/raw/<이름>/ (data.yaml, train/valid/test 폴더). 받을 때 본 이미지 수·클래스를 SOURCE.json에 적어
ml/DATASETS.md를 채울 때 씀.
"""
from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

import yaml

ML = Path(__file__).resolve().parent.parent


def slug(name: str) -> str:
    return re.sub(r"[^0-9A-Za-z]+", "-", name).strip("-").lower()


def count_images(root: Path) -> dict[str, int]:
    out = {}
    for split in ("train", "valid", "test"):
        d = root / split / "images"
        out[split] = len([p for p in d.glob("*") if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}]) if d.exists() else 0
    return out


def mask_ratio(root: Path) -> float:
    """라벨 줄 중 윤곽(좌표 6개 이상)인 비율. 0이면 상자만 있는 데이터셋이라 분할 학습에 못 씀"""
    total = poly = 0
    for f in root.glob("*/labels/*.txt"):
        for line in f.read_text().splitlines():
            v = line.split()
            if len(v) < 5:
                continue
            total += 1
            poly += len(v) > 5
    return poly / total if total else 0.0


def main() -> int:
    key = os.environ.get("ROBOFLOW_API_KEY")
    if not key:
        print("ROBOFLOW_API_KEY가 필요해요 (Roboflow 계정 설정에서)", file=sys.stderr)
        return 1
    from roboflow import Roboflow  # 무거워서 여기서 불러옴

    rf = Roboflow(api_key=key)
    cfg = yaml.safe_load((ML / "datasets.yaml").read_text())
    for ds in cfg["datasets"]:
        if not ds.get("enabled") or ds.get("source") != "roboflow":
            continue
        dest = ML / "data" / "raw" / slug(ds.get("id") or ds["name"])
        print(f"받는 중: {ds['name']} → {dest}")
        version = rf.workspace(ds["workspace"]).project(ds["project"]).version(int(ds["version"]))
        version.download("yolov8", location=str(dest), overwrite=True)
        names = yaml.safe_load((dest / "data.yaml").read_text()).get("names")
        info = {
            "name": ds["name"],
            "url": ds.get("url"),
            "license": ds.get("license"),
            "classes": names,
            "images": count_images(dest),
            "maskRatio": round(mask_ratio(dest), 3),
        }
        (dest / "SOURCE.json").write_text(json.dumps(info, ensure_ascii=False, indent=2))
        print(json.dumps(info, ensure_ascii=False))
        if info["maskRatio"] < 0.5:
            print("  ⚠ 윤곽(마스크) 라벨이 거의 없어요. 분할 학습에는 맞지 않음 (DATASETS.md에 적기)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
