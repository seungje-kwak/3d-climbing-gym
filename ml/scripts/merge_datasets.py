"""datasets.yaml의 데이터셋을 하나로 합쳐 클래스를 hold(0)·volume(1)로 맞춤.

    python scripts/merge_datasets.py [--extra data/corrections ...] [--val 0.15] [--seed 7]

- Roboflow 데이터셋: data/raw/<이름>/{train,valid,test}/{images,labels} → train은 train, valid·test는 val로
- local 데이터셋(직접 라벨링): images/ + labels/ 를 --val 비율로 나눔
- --extra: npm run ml:export-corrections로 내보낸 폴더 (세터가 확인한 정답). train에 넣음
- 상자만 있는 줄(좌표 4개)은 버림 (분할 학습에는 윤곽이 필요)
- data/ara-test (평가용)는 절대 넣지 않음 (PRD US-018: 학습에 쓰지 않은 사진으로 평가)
결과: data/merged/{train,val}/{images,labels}, data/merged/data.yaml
"""
from __future__ import annotations

import argparse
import random
import re
import shutil
import sys
from collections import Counter
from pathlib import Path

import yaml

ML = Path(__file__).resolve().parent.parent
OUR = {"hold": 0, "volume": 1}
IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp"}


def slug(name: str) -> str:
    return re.sub(r"[^0-9A-Za-z]+", "-", name).strip("-").lower()


def remap(text: str, names: list[str], mapping: dict[str, str], stats: Counter) -> str:
    out = []
    for line in text.splitlines():
        v = line.split()
        if len(v) < 5:
            continue
        cls = names[int(v[0])] if int(v[0]) < len(names) else None
        ours = mapping.get(cls) if cls is not None else None
        if ours not in OUR:
            stats["버린 클래스"] += 1
            continue
        if len(v) == 5:
            stats["상자만 (버림)"] += 1
            continue
        out.append(" ".join([str(OUR[ours]), *v[1:]]))
        stats[ours] += 1
    return "\n".join(out) + ("\n" if out else "")


def pairs(images: Path, labels: Path):
    for img in sorted(images.glob("*")):
        if img.suffix.lower() in IMAGE_EXT:
            yield img, labels / f"{img.stem}.txt"


def put(img: Path, label_text: str, dest: Path, split: str, prefix: str) -> None:
    (dest / split / "images").mkdir(parents=True, exist_ok=True)
    (dest / split / "labels").mkdir(parents=True, exist_ok=True)
    shutil.copy2(img, dest / split / "images" / f"{prefix}__{img.name}")
    (dest / split / "labels" / f"{prefix}__{img.stem}.txt").write_text(label_text)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--extra", nargs="*", default=[], help="세터가 확인한 정답 폴더 (images/ + labels/, 클래스는 이미 0·1)")
    ap.add_argument("--val", type=float, default=0.15, help="직접 라벨링한 사진 중 검증용 비율")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--out", default=str(ML / "data" / "merged"))
    a = ap.parse_args()

    dest = Path(a.out)
    test_dir = (ML / "data" / "ara-test").resolve()
    if dest.exists():
        shutil.rmtree(dest)
    rnd = random.Random(a.seed)
    cfg = yaml.safe_load((ML / "datasets.yaml").read_text())
    total = Counter()
    for ds in cfg["datasets"]:
        if not ds.get("enabled"):
            continue
        stats = Counter()
        prefix = slug(ds.get("id") or ds["name"])
        mapping = ds.get("classes") or {}
        if ds["source"] == "roboflow":
            root = ML / "data" / "raw" / prefix
            if not (root / "data.yaml").exists():
                print(f"⚠ {ds['name']}: {root}가 없어요. 먼저 download_datasets.py", file=sys.stderr)
                continue
            names = yaml.safe_load((root / "data.yaml").read_text())["names"]
            names = list(names.values()) if isinstance(names, dict) else list(names)
            for split, ours in (("train", "train"), ("valid", "val"), ("test", "val")):
                for img, lab in pairs(root / split / "images", root / split / "labels"):
                    text = remap(lab.read_text() if lab.exists() else "", names, mapping, stats)
                    put(img, text, dest, ours, prefix)
                    stats[f"사진 {ours}"] += 1
        else:
            root = (ML / ds["path"]).resolve()
            if root == test_dir or test_dir in root.parents:
                print(f"평가용 폴더는 학습에 넣지 않아요: {root}", file=sys.stderr)
                return 1
            names = list(OUR)
            items = list(pairs(root / "images", root / "labels"))
            rnd.shuffle(items)
            n_val = max(1, round(len(items) * a.val)) if len(items) > 3 else 0
            for i, (img, lab) in enumerate(items):
                split = "val" if i < n_val else "train"
                put(img, remap(lab.read_text() if lab.exists() else "", names, mapping, stats), dest, split, prefix)
                stats[f"사진 {split}"] += 1
        print(f"{ds['name']}: {dict(stats)}")
        total.update(stats)
    for extra in a.extra:
        root = Path(extra).resolve()
        stats = Counter()
        for img, lab in pairs(root / "images", root / "labels"):
            put(img, remap(lab.read_text() if lab.exists() else "", list(OUR), {k: k for k in OUR}, stats), dest, "train", f"fix-{root.name}")
            stats["사진 train"] += 1
        print(f"세터 확인 {root}: {dict(stats)}")
        total.update(stats)
    if not total["사진 train"]:
        print("학습할 사진이 없어요 (datasets.yaml의 enabled, data/ 폴더 확인)", file=sys.stderr)
        return 1
    (dest / "data.yaml").write_text(
        yaml.safe_dump({"path": str(dest), "train": "train/images", "val": "val/images", "names": {v: k for k, v in OUR.items()}}, allow_unicode=True)
    )
    print(f"합계: {dict(total)} → {dest / 'data.yaml'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
