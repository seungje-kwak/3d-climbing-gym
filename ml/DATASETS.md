# 홀드 인식 학습 데이터셋 (PRD US-018)

학습에 쓸 공개 데이터셋 후보와 직접 라벨링할 아라점 사진을 정리해요.
고른 것은 `ml/datasets.yaml`에서 `enabled: true`로 바꾸고, 출처 문구(`credit`)는 앱 정보 화면에 그대로 나와요.

## 고르는 기준

- **윤곽(마스크) 라벨**이 있어야 해요. 상자만 있으면 분할 학습에 못 써요.
  - `download_datasets.py`가 받은 뒤 `SOURCE.json`의 `maskRatio`로 알려 줘요.
- **라이선스**: CC BY 4.0이면 써도 돼요. 출처 표시가 조건이라 앱 정보 화면에 적어요.
  - 상업 이용 금지(NC)나 라이선스 표시가 없는 것은 쓰지 않아요.
- **클래스**: 홀드와 볼륨이 나뉘어 있으면 좋아요.
  - 홀드 종류(크림프·저그…)로 나뉜 데이터셋은 모두 `hold`로 합쳐요 (`classes` 매핑).
  - 종류는 크기 규칙과 세터 수정으로 정해요.
- **사진**: 실내 볼더링 벽을 정면에서 찍은 것이 좋아요. 실외 바위나 스프레이월만 있는 것은 비중을 낮춰요.

## 후보 (확인 필요)

> 2026-12-21에 웹 검색 결과로 찾은 목록이에요. 이 개발 환경에서는 Roboflow 페이지를 열 수 없었어요.
> 그래서 라이선스·마스크 라벨·이미지 수는 **아직 확인하지 않았어요**.
> 각 페이지에서 확인해 채우거나, `download_datasets.py`를 돌린 뒤 `SOURCE.json` 값으로 채워 주세요.

| 이름 | 주소 | 라이선스 | 윤곽 라벨 | 이미지 수 | 클래스 | 판단 |
|---|---|---|---|---|---|---|
| ClimbingCollective (PRD 후보) | [wynclimbing/climbingcollective](https://universe.roboflow.com/wynclimbing/climbingcollective) | 확인 필요 (PRD에는 CC BY 4.0으로 표시됨) | 확인 필요 | 확인 필요 | 확인 필요 | 1순위 후보 |
| Climbing.12 (PRD 후보) | 검색으로 못 찾음 | 확인 필요 | 확인 필요 | 확인 필요 | 확인 필요 | Universe에서 이름으로 다시 찾기 |
| climbing (spraywall-id) | [spraywall-id/climbing-rv6vd](https://universe.roboflow.com/spraywall-id/climbing-rv6vd) | 확인 필요 | 분할(검색 결과 설명) | 약 11,900장(검색 결과 설명) | 확인 필요 | 스프레이월이라 비중 조절 |
| Climbing Segmentation (PanClimb) | [panclimb/climbing-segmentation-lruqt](https://universe.roboflow.com/panclimb/climbing-segmentation-lruqt) | 확인 필요 | 분할로 보임 | 약 340장(검색 결과 설명) | 홀드 종류별로 보임 | 후보 |
| Climbing Holds and Volumes | [blackcreed-xpgxh/climbing-holds-and-volumes](https://universe.roboflow.com/blackcreed-xpgxh/climbing-holds-and-volumes) | 확인 필요 | **상자만**(검색 결과 설명) | 확인 필요 | 홀드·볼륨 | 분할 학습엔 못 씀. 볼륨 상자를 SAM으로 윤곽으로 바꾸면 가능 |
| hold_segmentation (capstone) | [capstone-a3iuc/hold_segmentation](https://universe.roboflow.com/capstone-a3iuc/hold_segmentation) | 확인 필요 | 분할 | 매우 적음 | 확인 필요 | 제외 |

**확인할 것 (데이터셋마다):**

1. 페이지의 License 표시
2. Annotation 형식: Instance Segmentation / Polygon인지
3. 이미지 수 (train/valid/test)
4. 클래스 목록 (볼륨이 있는지)
5. 출처 표시 문구 (작성자 이름)

## 아라점 사진 (직접 라벨링)

조명·벽 색·홀드 브랜드가 공개 데이터셋과 달라서 꼭 필요해요.

- **학습용 30장 이상** → `ml/data/ara-train/{images,labels}`
  - 섹션마다 여러 장, 세트가 바뀔 때마다 조금씩 더해요.
- **평가용 5장 이상** → `ml/data/ara-test/{images,labels}`
  - 학습용과 **다른 세트·다른 날** 사진으로 하고, 학습에는 절대 넣지 않아요.
  - `merge_datasets.py`가 막아요.
- **찍는 법**은 앱 안내와 같아요: 섹션 정면에서, 면의 네 모서리가 다 나오게, 광각(0.5배)은 쓰지 말고, 사람이 나오지 않게.
- **라벨링 도구** (반자동 윤곽으로 시간을 줄임). 셋 다 YOLO 분할 형식으로 내보낼 수 있어요:
  - [CVAT](https://www.cvat.ai/): 내 컴퓨터에 설치하거나 app.cvat.ai, Segment Anything 도구
  - Label Studio + SAM 백엔드
  - Roboflow Annotate의 Smart Polygon
- **라벨 규칙**:
  - 클래스는 `hold`(0)와 `volume`(1) 두 가지예요.
  - 작은 풋홀드·나사로 박은 칩도 모두 홀드로 라벨해요.
  - 볼륨은 볼륨 전체를 윤곽 하나로 라벨해요.
  - 볼륨 위에 박힌 홀드는 따로 `hold`로 라벨해요.
  - 테이프, 초크 자국, 사람, 매트는 라벨하지 않아요.
  - 반쯤 가려진 홀드는 보이는 부분만 라벨해요.

## 세터 수정 (US-021)

공개된 세트의 홀드 윤곽은 세터가 확인·고친 정답이에요. `npm run ml:export-corrections`로 내보낸 폴더를 다음 학습에 더해요.

```bash
python scripts/merge_datasets.py --extra data/corrections
```
