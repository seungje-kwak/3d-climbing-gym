import * as THREE from 'three';
import { wallFrames, buildSectionMeshes } from './climbingWall.js';
import { makeHoldGeometries, holdMatrix, InstancedBuckets, HOLD_TYPES } from './holds.js';
import { generateSection } from './problems.js';

// 벽 + 볼륨 + 문제(홀드/테이프)를 데이터로부터 조립
export function buildClimbing(gym, floorGroups, ctx, obstacles) {
  const M = ctx.materials;
  const floors = Object.fromEntries(gym.building.floors.map((f) => [f.id, f]));
  const holdGeos = makeHoldGeometries();
  const holds = new InstancedBuckets(M.hold);
  const tapes = new InstancedBuckets(M.tape);
  const tapeGeo = new THREE.PlaneGeometry(0.075, 0.026);
  const volumeGeos = {
    3: new THREE.CylinderGeometry(0.45, 1, 1, 3, 1).translate(0, 0.5, 0).rotateX(Math.PI / 2),
    4: new THREE.CylinderGeometry(0.5, 1, 1, 4, 1).translate(0, 0.5, 0).rotateX(Math.PI / 2),
  };
  const wallMatCache = new Map();
  const wallMat = (color) => {
    if (!wallMatCache.has(color)) {
      wallMatCache.set(color, new THREE.MeshStandardMaterial({
        color: new THREE.Color(color),
        map: ctx.tex.wall.map,
        bumpMap: ctx.tex.wall.bump,
        bumpScale: 1.4,
        roughness: 0.93,
        side: THREE.DoubleSide,
      }));
    }
    return wallMatCache.get(color);
  };
  const paintMats = ['#f4f4f2', '#9aa0a6', '#2f7d8c', '#e3b23c'].map((c) => new THREE.MeshStandardMaterial({
    color: new THREE.Color(c), roughness: 0.88, flatShading: true, bumpMap: ctx.tex.wall.bump, bumpScale: 0.8,
  }));

  const problems = [];
  const walls = [];
  const replaced = new Set(gym.scans.flatMap((s) => s.replaces || []));

  for (const wall of gym.walls) {
    const floor = floors[wall.floor];
    const frames = wallFrames(wall, floor.y);
    const grades = wall.gradeSet === 'beginner' ? gym.beginnerGrades : gym.grades;
    const info = { def: wall, sections: [] };
    walls.push(info);

    frames.forEach((frame, si) => {
      const sec = wall.sections[si];
      const group = buildSectionMeshes(frame, {
        surfaceMat: wallMat(sec.color || wall.color),
        edgeMat: M.wallEdge,
        uOffset: frame.uStart,
      });
      group.userData = { wallId: wall.id, secIndex: si };
      group.visible = !replaced.has(wall.id);
      if (replaced.has(wall.id)) group.userData.replaced = true;
      floorGroups[wall.floor].add(group);

      // 스캔으로 교체된 벽은 실제 홀드가 스캔에 들어 있으므로 가상 홀드/볼륨을 만들지 않는다
      const { volumes, problems: probs } = replaced.has(wall.id)
        ? { volumes: [], problems: [] }
        : generateSection({ wall, sec, secIndex: si, frame, grades, matHeight: gym.matHeight });

      for (const v of volumes) {
        const at = frame.at(v.u, v.s);
        const m = new THREE.Mesh(
          volumeGeos[v.sides],
          v.wood ? M.volumeWood : paintMats[Math.floor(v.size * 100) % paintMats.length],
        );
        m.matrixAutoUpdate = false;
        holdMatrix(at, v.roll, new THREE.Vector3(v.size * v.aspect, v.size, v.height), 0.001, m.matrix);
        m.castShadow = true;
        m.receiveShadow = true;
        group.add(m);
      }

      for (const p of probs) {
        p.grade = grades[p.gradeIndex];
        p.gradeKey = p.grade.id;
        const color = new THREE.Color(p.grade.color);
        const center = new THREE.Vector3();
        for (const h of p.holds) {
          const at = frame.at(h.u, h.s);
          center.add(at.pos);
          const m = holdMatrix(at, h.roll, h.size);
          holds.add(wall.floor, `${h.type}${h.variant}`, holdGeos[h.type][h.variant], m, color, p);
        }
        center.divideScalar(Math.max(1, p.holds.length));
        for (const t of p.tapes) {
          const at = frame.at(t.u, Math.max(0.35, t.s));
          tapes.add(wall.floor, 'tape', tapeGeo, holdMatrix(at, t.rot, 1, 0.004), color, p);
        }
        p.center = center;
        p.viewNormal = frame.normal.clone();
        p.angle = Math.max(...wall.sections[si].profile.map(([, a]) => a));
        p.composition = summarize(p.holds);
        problems.push(p);
      }

      // 걷기 모드 충돌 영역 (벽이 튀어나온 부분, 머리 높이까지)
      const reach = frame.outBelow(gym.matHeight + 1.9) + 0.05;
      const a = frame.origin.clone();
      const b = frame.origin.clone().addScaledVector(frame.dir, frame.width);
      const c = b.clone().addScaledVector(frame.normal, reach);
      const d = a.clone().addScaledVector(frame.normal, reach);
      const xs = [a.x, b.x, c.x, d.x], zs = [a.z, b.z, c.z, d.z];
      obstacles[wall.floor].push({ x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) });

      const mid = frame.at(frame.width / 2, frame.length * 0.45);
      info.sections.push({
        def: sec,
        frame,
        group,
        problems: probs,
        center: mid.pos.clone(),
        viewNormal: frame.normal.clone(),
        maxOut: frame.maxOut,
        height: frame.height,
      });
    });
  }

  holds.build(floorGroups);
  tapes.build(floorGroups, { castShadow: false });
  for (const m of tapes.meshes) m.userData.isTape = true;
  return { problems, walls, holdMeshes: holds.meshes, tapeMeshes: tapes.meshes };
}

function summarize(holds) {
  const counts = {};
  for (const h of holds) if (h.role !== 'foot') counts[h.type] = (counts[h.type] || 0) + 1;
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([t, n]) => `${HOLD_TYPES[t].label} ${n}`)
    .join(' · ');
}
