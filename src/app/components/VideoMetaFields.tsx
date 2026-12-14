// 영상 정보 (US-010): 결과(필수), 촬영일(미래 불가), 설명(300자), 공개 범위. 올리기·링크 공유·고치기가 같이 씀
import { RESULT_LABEL, VIDEO_RULES, VISIBILITY_LABEL, type VideoResult, type VideoVisibility } from '../../domain/video.ts';
import { todayYmd } from '../../domain/format.ts';

export interface VideoMeta {
  result: VideoResult | null;
  shotOn: string;
  description: string;
  visibility: VideoVisibility;
}

export const emptyMeta = (): VideoMeta => ({ result: null, shotOn: '', description: '', visibility: 'public' });

export function VideoMetaFields({ meta, onChange, disabled }: { meta: VideoMeta; onChange: (m: VideoMeta) => void; disabled?: boolean }) {
  const set = (patch: Partial<VideoMeta>) => onChange({ ...meta, ...patch });
  const length = [...meta.description].length;
  return (
    <fieldset className="meta-fields" disabled={disabled}>
      <div className="field">
        <span className="field-label" id="result-label">
          결과 <em className="req">필수</em>
        </span>
        <div className="segmented" role="radiogroup" aria-labelledby="result-label">
          {(Object.keys(RESULT_LABEL) as VideoResult[]).map((r) => (
            <button key={r} type="button" role="radio" aria-checked={meta.result === r} onClick={() => set({ result: r })}>
              {RESULT_LABEL[r]}
            </button>
          ))}
        </div>
      </div>
      <label className="field">
        <span className="field-label">촬영일</span>
        <input type="date" value={meta.shotOn} max={todayYmd()} onChange={(e) => set({ shotOn: e.target.value })} />
      </label>
      <label className="field">
        <span className="field-label">
          설명{' '}
          <span className="counter" aria-live="polite">
            {length}/{VIDEO_RULES.descriptionMax}
          </span>
        </span>
        <textarea
          value={meta.description}
          rows={3}
          maxLength={VIDEO_RULES.descriptionMax}
          placeholder="베타 설명, 막힌 곳 등"
          onChange={(e) => set({ description: e.target.value })}
        />
      </label>
      <div className="field">
        <span className="field-label" id="visibility-label">
          공개 범위
        </span>
        <div className="segmented" role="radiogroup" aria-labelledby="visibility-label">
          {(Object.keys(VISIBILITY_LABEL) as VideoVisibility[]).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={meta.visibility === v} onClick={() => set({ visibility: v })}>
              {VISIBILITY_LABEL[v]}
            </button>
          ))}
        </div>
      </div>
    </fieldset>
  );
}
