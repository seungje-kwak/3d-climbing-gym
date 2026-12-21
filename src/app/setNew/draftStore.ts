// 사진 세팅 등록 초안을 브라우저에 임시 저장 (PRD US-019: 중간에 나가도 이어서). 초안 내용은 localStorage,
// 줄인 사진은 IndexedDB(blobStore). 기기마다 하나 (같은 기기에서 다른 섹션을 시작하면 바꿀지 물어봄)
import { blobStore } from '../../api/blobStore.ts';
import { storage } from '../../api/storage.ts';
import type { SetDraft } from '../../domain/setDraft.ts';

const KEY = 'fb-set-draft-v1';

export function loadSetDraft(): SetDraft | null {
  try {
    const raw = storage.get(KEY);
    const d = raw ? (JSON.parse(raw) as SetDraft) : null;
    return d && d.version === 1 ? d : null;
  } catch {
    return null;
  }
}

export function saveSetDraft(d: SetDraft) {
  try {
    storage.set(KEY, JSON.stringify({ ...d, updatedAt: new Date().toISOString() }));
  } catch {
    /* 저장 공간이 꽉 차면 이번 저장만 건너뜀 (화면 상태는 그대로) */
  }
}

export async function clearSetDraft(d: SetDraft | null) {
  storage.remove(KEY);
  for (const p of d?.photos ?? []) await blobStore.delete(p.blobKey);
}

export const draftPhotoKey = (photoId: string) => `set-draft/${photoId}`;
