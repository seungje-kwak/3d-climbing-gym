"""학습한 모델을 ONNX로 내보내고 앱에 쓸 수 있는지 확인.

    python scripts/export_onnx.py --weights runs/hold-seg/weights/best.pt [--imgsz 1024]

- 브라우저 ONNX Runtime Web(WebGPU·WASM)에서 돌도록 opset 17, 고정 입력 크기, fp32
- 15MB를 넘으면 실패 (PRD US-018). 넘으면 더 작은 모델(n)로 다시 학습
- 출력 모양 확인: output0 = [1, 4 + 2 + 32, 후보 수], output1 = [1, 32, imgsz/4, imgsz/4]
- 앱 정보 화면에 나올 모델·데이터셋 출처를 src/data/holdModel.json에 적음
다음: 모델 파일을 R2 공개 버킷 등에 올리고 VITE_HOLD_MODEL_URL, VITE_HOLD_MODEL_SIZE(=imgsz)를 설정,
      npm run ml:eval -- --data ml/data/ara-test --model <파일> --imgsz <imgsz> 로 평가 (ml/REPORT.md)
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import shutil
import sys
from pathlib import Path

import yaml

ML = Path(__file__).resolve().parent.parent
ROOT = ML.parent
MAX_BYTES = 15 * 1024 * 1024


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--weights", required=True)
    ap.add_argument("--imgsz", type=int, default=1024)
    ap.add_argument("--out", default=str(ML / "runs" / "hold-seg.onnx"))
    a = ap.parse_args()

    import onnx
    from ultralytics import YOLO

    model = YOLO(a.weights)
    names = [model.names[i] for i in sorted(model.names)]
    if names != ["hold", "volume"]:
        print(f"클래스가 hold, volume 순서여야 해요 (지금 {names}). merge_datasets.py로 합친 데이터로 학습했는지 확인", file=sys.stderr)
        return 1
    path = Path(model.export(format="onnx", imgsz=a.imgsz, opset=17, simplify=True, dynamic=False, half=False, nms=False))
    out = Path(a.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(path, out)

    size = out.stat().st_size
    print(f"{out}: {size / 1024 / 1024:.1f}MB")
    if size > MAX_BYTES:
        print("15MB를 넘어요. 더 작은 모델로 다시 학습해 주세요", file=sys.stderr)
        return 1
    m = onnx.load(str(out))
    dims = [[d.dim_value for d in o.type.tensor_type.shape.dim] for o in m.graph.output]
    if len(dims) != 2 or dims[0][1] != 4 + 2 + 32 or dims[1][1] != 32 or dims[1][2] != a.imgsz // 4:
        print(f"출력 모양이 앱이 기대하는 YOLO 분할 모양과 달라요: {dims}", file=sys.stderr)
        return 1
    inp = [d.dim_value for d in m.graph.input[0].type.tensor_type.shape.dim]
    print(f"입력 {inp}, 출력 {dims}")

    cfg = yaml.safe_load((ML / "datasets.yaml").read_text())
    credits = {
        "model": {
            "name": f"홀드·볼륨 분할 ({Path(a.weights).parent.parent.name}, Ultralytics YOLO 기반)",
            "license": "AGPL-3.0",
            "imgsz": a.imgsz,
            "exportedAt": dt.date.today().isoformat(),
            "sizeMB": round(size / 1024 / 1024, 1),
        },
        "datasets": [
            {"name": d["name"], "url": d.get("url"), "license": d.get("license"), "credit": d.get("credit")}
            for d in cfg["datasets"]
            if d.get("enabled") and d.get("credit")
        ],
    }
    target = ROOT / "src" / "data" / "holdModel.json"
    target.write_text(json.dumps(credits, ensure_ascii=False, indent=2) + "\n")
    print(f"앱 정보 화면 출처 → {target}")
    print(f"다음: 모델을 올리고 VITE_HOLD_MODEL_URL=<주소>, VITE_HOLD_MODEL_SIZE={a.imgsz}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
