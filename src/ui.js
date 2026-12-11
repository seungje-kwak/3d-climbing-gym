// 화면 전환 UI: 버튼 바, 전체 보기 라벨, 섹션 이름·시점 초기화, URL 해시, 키보드
import { VIEW_IDS } from './views.js';

const $ = (sel) => document.querySelector(sel);

export function viewFromHash() {
  const id = location.hash.replace(/^#\/?/, '');
  return VIEW_IDS.includes(id) ? id : 'overview';
}

export function initUI({ sections, onReset }) {
  const viewBar = $('#viewBar');
  const labels = $('#labels');
  const sectionBar = $('#sectionBar');
  const sectionName = $('#sectionName');
  const hint = $('#hint');

  const go = (id) => {
    const hash = `#${id}`;
    if (location.hash !== hash) location.hash = hash; // 기록이 남아 뒤로 가기로 돌아올 수 있음
  };

  // 버튼 바: 실제 벽 배치와 같은 왼쪽 → 오른쪽 순서 (컴피 3 · 2 · 1)
  const order = ['comp-3', 'comp-2', 'comp-1'];
  const buttons = [['overview', '전체'], ...order.map((id) => [id, sections.find((s) => s.id === id).label])];
  for (const [id, text] of buttons) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.view = id;
    b.textContent = text;
    b.addEventListener('click', () => go(id));
    viewBar.append(b);
  }

  // 전체 보기 위 초록 라벨 (누르면 그 섹션으로)
  const tagEls = {};
  for (const s of sections) {
    const t = document.createElement('button');
    t.type = 'button';
    t.className = 'tag';
    t.dataset.view = s.id;
    t.textContent = s.tag;
    t.setAttribute('aria-label', `${s.label} 보기`);
    t.addEventListener('click', () => go(s.id));
    labels.append(t);
    tagEls[s.id] = t;
  }

  $('#resetBtn').addEventListener('click', onReset);
  if (matchMedia('(pointer: coarse)').matches) {
    hint.textContent = '한 손가락으로 돌려 보기 · 두 손가락으로 확대 · 두 번 탭하면 처음 시점';
  }

  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') go('overview');
    else if (e.key === '1' || e.key === '2' || e.key === '3') go(`comp-${e.key}`);
  });

  return {
    go,
    // 뷰가 바뀐 뒤 UI 상태 갱신
    update(viewId) {
      for (const b of viewBar.children) {
        const active = b.dataset.view === viewId;
        b.classList.toggle('active', active);
        b.setAttribute('aria-pressed', String(active));
      }
      const isOverview = viewId === 'overview';
      labels.classList.toggle('hidden', !isOverview);
      sectionBar.classList.toggle('hidden', isOverview);
      hint.classList.toggle('hidden', isOverview);
      if (!isOverview) sectionName.textContent = sections.find((s) => s.id === viewId).label;
    },
    // 3D 화면을 가리는 위·아래 UI 높이 (CSS px). 섹션 보기 카메라가 이 사이에 벽을 담음
    insets() {
      const H = innerHeight;
      let top = 0;
      let bottom = 0;
      for (const el of [$('header.title'), sectionBar, hint, viewBar]) {
        if (!el || el.classList.contains('hidden')) continue;
        const r = el.getBoundingClientRect();
        if (!r.height) continue;
        if ((r.top + r.bottom) / 2 < H / 2) top = Math.max(top, r.bottom);
        else bottom = Math.max(bottom, H - r.top);
      }
      return { top, bottom };
    },
    placeLabels(rects) {
      for (const r of rects) {
        const el = tagEls[r.id];
        el.style.left = `${r.left}px`;
        el.style.top = `${r.top}px`;
        el.style.width = `${r.width}px`;
        el.style.height = `${r.height}px`;
        el.style.fontSize = `${Math.max(11, Math.min(22, r.height * 0.42))}px`;
      }
    },
  };
}
