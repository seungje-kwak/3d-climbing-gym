"""홀드·볼륨 분할 모델 학습 (Ultralytics YOLO, AGPL-3.0).

    python scripts/train.py [--weights yolo11n-seg.pt] [--imgsz 1024] [--epochs 150] [--device 0]

- 작은 모델(n)을 씀: ONNX가 15MB 이하여야 하고(PRD US-018), 폰 브라우저에서 돌아야 함
- 입력 1024px: 앱은 사진을 긴 변 1280px로 줄여 넣음. 작은 풋홀드가 몇 픽셀밖에 안 되므로 640보다 크게
- 결과: runs/hold-seg/weights/best.pt → scripts/export_onnx.py
"""
from __future__ import annotations

import argparse
from pathlib import Path

ML = Path(__file__).resolve().parent.parent


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=str(ML / "data" / "merged" / "data.yaml"))
    ap.add_argument("--weights", default="yolo11n-seg.pt", help="시작 가중치 (COCO로 미리 학습된 것)")
    ap.add_argument("--imgsz", type=int, default=1024)
    ap.add_argument("--epochs", type=int, default=150)
    ap.add_argument("--batch", type=int, default=8)
    ap.add_argument("--device", default=None, help="0 (GPU), cpu, mps")
    ap.add_argument("--name", default="hold-seg")
    a = ap.parse_args()

    from ultralytics import YOLO

    model = YOLO(a.weights)
    model.train(
        data=a.data,
        imgsz=a.imgsz,
        epochs=a.epochs,
        batch=a.batch,
        device=a.device,
        project=str(ML / "runs"),
        name=a.name,
        exist_ok=True,
        patience=30,
        # 벽 사진: 좌우 뒤집기는 괜찮고 위아래는 안 됨. 색이 곧 난이도라 색조(hue)는 조금만 바꿈
        fliplr=0.5,
        flipud=0.0,
        hsv_h=0.005,
        hsv_s=0.5,
        hsv_v=0.4,
        degrees=5.0,
        perspective=0.0005,
        mosaic=1.0,
        close_mosaic=15,
        overlap_mask=True,
    )
    metrics = model.val(data=a.data, imgsz=a.imgsz)
    print("검증 mask mAP50:", getattr(metrics.seg, "map50", None))
    print("다음: python scripts/export_onnx.py --weights", ML / "runs" / a.name / "weights" / "best.pt")


if __name__ == "__main__":
    main()
