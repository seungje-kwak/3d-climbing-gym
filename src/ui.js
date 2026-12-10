const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function angleText(profile) {
  const angles = profile.map(([, a]) => a);
  const max = Math.max(...angles), min = Math.min(...angles);
  if (min < 0) return `슬랩 ${min}°`;
  if (max === 0) return '수직';
  return `최대 ${max}°`;
}

export function initUI({ gym, built, handlers }) {
  const allGrades = [...gym.grades, ...gym.beginnerGrades];
  const activeGrades = new Set(allGrades.map((g) => g.id));
  const probButtons = new Map();

  // ── 탭
  document.querySelectorAll('.tab').forEach((t) => {
    t.addEventListener('click', () => {
      $('#panel').classList.remove('collapsed');
      document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
      document.querySelectorAll('.tab-body').forEach((b) => b.classList.toggle('hidden', b.dataset.body !== t.dataset.tab));
    });
  });
  $('#panelToggle').addEventListener('click', () => $('#panel').classList.toggle('collapsed'));
  if (matchMedia('(max-width: 760px)').matches) $('#panel').classList.add('collapsed');

  // ── 난이도 칩
  const chips = $('#gradeChips');
  const renderChips = () => {
    chips.innerHTML = '';
    const reset = document.createElement('button');
    reset.className = 'chip reset';
    reset.textContent = '전체';
    reset.onclick = () => {
      allGrades.forEach((g) => activeGrades.add(g.id));
      renderChips();
      emitFilter();
    };
    chips.appendChild(reset);
    for (const g of allGrades) {
      const b = document.createElement('button');
      b.className = 'chip' + (activeGrades.has(g.id) ? '' : ' off');
      b.title = `${g.label} (${g.v})`;
      b.innerHTML = `<span class="dot" style="background:${g.color}"></span>${esc(g.label)}`;
      b.onclick = () => {
        // 처음 클릭하면 그 난이도만, 이후엔 토글
        if (activeGrades.size === allGrades.length) {
          activeGrades.clear();
          activeGrades.add(g.id);
        } else if (activeGrades.has(g.id)) {
          activeGrades.delete(g.id);
          if (activeGrades.size === 0) allGrades.forEach((x) => activeGrades.add(x.id));
        } else activeGrades.add(g.id);
        renderChips();
        emitFilter();
      };
      chips.appendChild(b);
    }
  };
  const emitFilter = () => {
    for (const [p, btn] of probButtons) btn.classList.toggle('dim', !activeGrades.has(p.gradeKey));
    handlers.onFilter(activeGrades.size === allGrades.length ? null : new Set(activeGrades));
  };
  renderChips();

  // ── 벽 / 문제 목록
  const list = $('#wallList');
  for (const f of gym.building.floors) {
    const title = document.createElement('div');
    title.className = 'floor-title';
    title.textContent = f.id === '1F' ? '1층' : '2층';
    list.appendChild(title);
    for (const w of built.walls.filter((x) => x.def.floor === f.id)) {
      const box = document.createElement('div');
      box.className = 'wall';
      const count = w.sections.reduce((n, s) => n + s.problems.length, 0);
      const head = document.createElement('button');
      head.className = 'wall-head';
      head.innerHTML = `<span>${esc(w.def.name)}</span><span class="meta">${w.sections.length}개 면 · ${count}문제</span>`;
      head.onclick = () => handlers.onFlySection(w.sections[Math.floor(w.sections.length / 2)], w);
      box.appendChild(head);
      w.sections.forEach((s) => {
        const sec = document.createElement('div');
        sec.className = 'section';
        const sh = document.createElement('button');
        sh.className = 'section-head';
        sh.innerHTML = `${esc(s.def.name)} <span class="angle-badge">${angleText(s.def.profile)} · ${s.height.toFixed(1)}m</span>`;
        sh.onclick = () => handlers.onFlySection(s, w);
        sec.appendChild(sh);
        const probs = document.createElement('div');
        probs.className = 'probs';
        for (const p of s.problems) {
          const b = document.createElement('button');
          b.className = 'prob';
          b.innerHTML = `<span class="dot" style="background:${p.grade.color}"></span>${esc(p.name)}`;
          b.title = `${p.grade.label} · ${p.grade.v}`;
          b.onclick = () => handlers.onSelectProblem(p, { fly: true });
          probButtons.set(p, b);
          probs.appendChild(b);
        }
        sec.appendChild(probs);
        box.appendChild(sec);
      });
      list.appendChild(box);
    }
  }

  // ── 정보 · 출처
  const src = gym.meta.sources;
  const facts = gym.meta.facts
    .map((f) => {
      const s = f.source ? src[f.source] : null;
      return `<tr>
        <td>${esc(f.label)}</td>
        <td>${esc(f.value)} <span class="badge ${f.status === '확인' ? 'ok' : 'warn'}">${esc(f.status)}</span>
          ${f.note ? `<div class="src">${esc(f.note)}</div>` : ''}
          ${s ? `<div class="src">출처: <a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a></div>` : ''}
        </td></tr>`;
    })
    .join('');
  const totalProblems = built.problems.length;
  const totalHolds = built.problems.reduce((n, p) => n + p.holds.length, 0);
  $('#infoBody').innerHTML = `
    <div class="info-h">이 3D 모델에 대해</div>
    <p class="note" style="margin-top:0">공개 자료로 확인한 사실(<span class="badge ok">확인</span>)과
    실측 전 가정값(<span class="badge warn">추정</span>)을 섞어 만든 <b>비공식</b> 재현입니다.
    문제 ${totalProblems}개 · 홀드 ${totalHolds}개는 모두 절차적으로 생성한 가상의 세팅입니다.
    <code>src/data/gym.js</code>만 고치면 벽 위치·각도·색·난이도표가 바로 반영됩니다.</p>
    <div class="info-h">정보</div>
    <table class="facts">${facts}</table>
    <div class="info-h">출처</div>
    <ul class="sources">
      ${Object.values(src).map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a></li>`).join('')}
    </ul>
    <div class="info-h">조작법</div>
    <p class="note" style="margin-top:0">
      드래그: 회전 · 우클릭 드래그/두 손가락: 이동 · 휠/핀치: 확대<br />
      홀드를 클릭하면 같은 문제의 홀드만 강조됩니다.<br />
      걷기 모드: WASD 이동, Shift 달리기, Esc 일시정지 (데스크톱)
    </p>`;

  // ── 툴바
  document.querySelectorAll('#floorSeg button').forEach((b) => {
    b.addEventListener('click', () => handlers.onFloor(b.dataset.floor));
  });
  document.querySelectorAll('#modeSeg button').forEach((b) => {
    b.addEventListener('click', () => handlers.onMode(b.dataset.mode));
  });
  $('#qualityBtn').addEventListener('click', () => handlers.onQuality());
  $('#walkExit').addEventListener('click', (e) => {
    e.stopPropagation();
    handlers.onMode('orbit');
  });
  $('#walkResume').addEventListener('click', () => handlers.onResumeWalk());

  // ── 문제 카드
  const card = $('#problemCard');
  const showCard = (p) => {
    if (!p) {
      card.classList.add('hidden');
      return;
    }
    const hands = p.holds.filter((h) => h.role !== 'foot').length;
    const feet = p.holds.length - hands;
    card.innerHTML = `
      <h2><span class="dot" style="width:16px;height:16px;background:${p.grade.color}"></span>${esc(p.name)}</h2>
      <div class="row"><span>난이도</span><span>${esc(p.grade.label)} · ${esc(p.grade.v)}</span></div>
      <div class="row"><span>벽</span><span>${esc(p.floor)} ${esc(p.wallName)}</span></div>
      <div class="row"><span>면</span><span>${esc(p.secName)}</span></div>
      <div class="row"><span>홀드</span><span>손 ${hands} · 발 ${feet}</span></div>
      <div class="row"><span>구성</span><span>${esc(p.composition)}</span></div>
      <p class="note"><span class="badge warn">가상 세팅</span> 실제 문제가 아닌 절차 생성 예시입니다.</p>
      <div class="actions">
        <button class="pill" id="cardFly">이 문제로 이동</button>
        <button class="pill" id="cardClose">선택 해제</button>
      </div>`;
    card.classList.remove('hidden');
    $('#cardFly').onclick = () => handlers.onSelectProblem(p, { fly: true });
    $('#cardClose').onclick = () => handlers.onSelectProblem(null);
  };

  const tooltip = $('#tooltip');
  return {
    setSelected(p) {
      for (const [q, b] of probButtons) b.classList.toggle('selected', q === p);
      const btn = p && probButtons.get(p);
      if (btn) btn.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      showCard(p);
    },
    setFloor(id) {
      document.querySelectorAll('#floorSeg button').forEach((b) => b.classList.toggle('active', b.dataset.floor === id));
    },
    setMode(m) {
      document.querySelectorAll('#modeSeg button').forEach((b) => b.classList.toggle('active', b.dataset.mode === m));
      $('#crosshair').classList.toggle('hidden', m !== 'walk');
      $('#walkHelp').classList.toggle('hidden', m !== 'walk');
      if (m !== 'walk') $('#walkResume').classList.add('hidden');
    },
    setPaused(paused) {
      $('#walkResume').classList.toggle('hidden', !paused);
    },
    setQuality(q) {
      $('#qualityBtn').textContent = q === 'high' ? '고품질' : '저사양';
    },
    tooltip(p, x, y) {
      if (!p) {
        tooltip.classList.add('hidden');
        return;
      }
      tooltip.innerHTML = `<span class="dot" style="background:${p.grade.color}"></span>${esc(p.name)} · ${esc(p.grade.label)} <span style="color:#9aa1ab">${esc(p.secName)}</span>`;
      tooltip.style.left = `${x}px`;
      tooltip.style.top = `${y}px`;
      tooltip.classList.remove('hidden');
    },
    hideLoading() {
      $('#loading').classList.add('hidden');
    },
  };
}
