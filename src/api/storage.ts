// 브라우저 저장소. localStorage를 못 쓰는 곳(사파리 사생활 보호 모드, 샌드박스 프레임)에서는
// 메모리에 둠: 화면은 그대로 쓸 수 있고, 새로고침하면 사라짐
const memory = new Map<string, string>();

function probe(): Storage | null {
  try {
    const s = globalThis.localStorage;
    s.setItem('__fb_probe', '1');
    s.removeItem('__fb_probe');
    return s;
  } catch {
    return null;
  }
}
const real = probe();

export const storage = {
  /** 새로고침해도 남는지 */
  persistent: !!real,
  get(key: string): string | null {
    try {
      if (real) return real.getItem(key);
    } catch {
      /* 메모리로 */
    }
    return memory.get(key) ?? null;
  },
  set(key: string, value: string): void {
    try {
      if (real) return real.setItem(key, value);
    } catch {
      /* 메모리로 */
    }
    memory.set(key, value);
  },
  remove(key: string): void {
    try {
      real?.removeItem(key);
    } catch {
      /* 메모리로 */
    }
    memory.delete(key);
  },
};
