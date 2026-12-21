# 홀드 인식 모델 (PRD US-018)

세팅 사진에서 홀드·볼륨 윤곽을 찾는 작은 분할 모델을 학습해 ONNX로 내보내고, 브라우저(ONNX Runtime Web: WebGPU, 안 되면 WASM)에서 돌려요.

## 지금 상태

- 학습한 모델은 **아직 없어요**.
  - 아라점 사진 라벨링과 GPU 학습이 필요해서 이 저장소의 개발 환경에서는 하지 않았어요.
- 모델이 없는 동안 앱은 **색으로 찾는 대체 검출기**(`src/domain/holdDetect.ts`의 `detectByColor`)를 써요.
  - 벽 맞추기로 알게 된 면마다 벽 색을 재고, 벽 색과 다른 덩어리를 홀드로 봐요.
  - 벽과 색이 비슷한 홀드(검정 홀드 + 그늘진 면 등)는 놓쳐요. 그래서 세터 확인 단계(US-021)를 건너뛸 수 없어요.
- 학습·내보내기·평가 도구와 앱 쪽 연결(모델 받기·캐시·실행·후처리)은 다 되어 있어요.
  - 모델 파일 주소만 넣으면 바로 모델로 바뀌어요.
- 평가 결과는 [REPORT.md](REPORT.md)에 있어요.
  - 지금은 합성 사진에서 잰 대체 검출기 숫자예요. PRD 기준 판정은 아직이에요.

## 순서

```bash
cd ml
python -m venv .venv && .venv/bin/pip install -r requirements.txt
```

1. **데이터셋 고르기**: [DATASETS.md](DATASETS.md)의 후보를 확인해요.
   - 쓸 것을 `datasets.yaml`에서 `enabled: true`로 하고 클래스 이름 매핑을 맞춰요.
2. **받기**:

   ```bash
   ROBOFLOW_API_KEY=... .venv/bin/python scripts/download_datasets.py
   ```

   → `data/raw/<id>/`, 받은 이미지 수·윤곽 라벨 비율은 `SOURCE.json`에 적혀요.
3. **아라점 사진 라벨링**: 학습용 30장 이상은 `data/ara-train/`, 평가용 5장 이상은 `data/ara-test/`에 넣어요.
   - 형식은 YOLO 분할이고, 도구와 규칙은 DATASETS.md에 있어요.
4. **합치기**:

   ```bash
   .venv/bin/python scripts/merge_datasets.py [--extra data/corrections]
   ```

   → `data/merged/data.yaml`, 클래스는 0 = hold, 1 = volume이에요.
5. **학습** (GPU 권장):

   ```bash
   .venv/bin/python scripts/train.py --device 0
   ```

   → `runs/hold-seg/weights/best.pt`
   - 기본은 `yolo11n-seg.pt`에서 시작하고 입력 1024px이에요.
6. **내보내기**:

   ```bash
   .venv/bin/python scripts/export_onnx.py --weights runs/hold-seg/weights/best.pt
   ```

   - ONNX(opset 17, 고정 1024px, fp32)로 내보내요. **15MB를 넘으면 실패**해요.
   - 출력 모양이 앱이 기대하는 것과 같은지 확인해요.
   - 앱 정보 화면에 나올 모델·데이터셋 출처를 `src/data/holdModel.json`에 적어요.
7. **평가** (웹에서 돌리는 코드 그대로):

   ```bash
   npm i -D onnxruntime-web
   npm run ml:eval -- --data ml/data/ara-test --model ml/runs/hold-seg.onnx --imgsz 1024
   ```

   - 결과는 `ml/REPORT.md`에 적혀요.
   - 기준: 학습에 안 쓴 아라점 사진 5장 이상에서 **홀드 재현율 90% 이상, 정밀도 85% 이상** (윤곽 IoU 0.5).
   - 못 미치면 라벨을 더 넣고 다시 학습해요.
8. **배포**:
   - `runs/hold-seg.onnx`를 R2 공개 버킷 등에 올려요. 파일 이름에 버전을 넣으면 앱 캐시가 새로 받아요.
   - 환경 변수 `VITE_HOLD_MODEL_URL`과 `VITE_HOLD_MODEL_SIZE=1024`를 설정해요.
   - 바뀐 `src/data/holdModel.json`과 함께 다시 빌드해요.

## 세터 수정으로 다시 학습 (US-021)

```bash
npm run ml:export-corrections          # .env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, VITE_FILES_BASE_URL
cd ml && .venv/bin/python scripts/merge_datasets.py --extra data/corrections && .venv/bin/python scripts/train.py
```

- 공개된 사진 세트의 홀드 윤곽(세터가 확인·고친 것)이 정답이에요.
  - 여러 사진에 찍힌 홀드는 사진마다 그 사진의 윤곽으로 라벨해요.
- `corrections.json`은 사진마다 모델이 한 일을 세요: 남김·고침·지움(잘못 찾음)·더함(놓침).
- `types.csv`는 홀드 종류 분류를 따로 학습할 때 써요.

## 앱 쪽 연결

| 파일 | 하는 일 |
|---|---|
| `src/media/holdModel.ts` | ONNX Runtime Web을 `VITE_ORT_URL`(기본 jsDelivr)에서 필요할 때만 받음, 모델 받기(15MB 제한)·Cache API 캐시, WebGPU → WASM |
| `src/media/holdModelRun.ts` | 사진 → 모델 입력 → 실행 → 윤곽. 브라우저와 `ml:eval`이 같이 씀 |
| `src/domain/holdDetect.ts` | YOLO 분할 출력 후처리(점수 0.3 미만 버림, 겹침 정리, 마스크 → 윤곽), 색 대체 검출기 |
| `src/domain/mlData.ts` | YOLO 라벨 읽고 쓰기, 윤곽 IoU, 재현율·정밀도, 세터 수정 → 라벨 |
| `scripts/ml-eval.ts` | `npm run ml:eval` |
| `scripts/ml-export-corrections.ts` | `npm run ml:export-corrections` |

## 라이선스

- Ultralytics YOLO는 **AGPL-3.0**이에요. PRD 9.1절 17번에서 소스 공개가 괜찮다고 정했어요.
  - 그래서 저장소에 `LICENSE`(AGPL-3.0)를 두었어요.
  - 앱 정보 화면에 소스 코드 링크(`VITE_SOURCE_URL`, 비우면 GitHub 저장소)를 두었어요.
- 데이터셋이 CC BY 4.0이면 출처 표시가 조건이에요.
  - `datasets.yaml`의 `credit`이 앱 정보 화면에 나와요.
