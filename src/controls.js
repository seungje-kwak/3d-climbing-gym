import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

// 1인칭 걷기: WASD / 방향키 이동, 마우스로 시점, Shift 달리기
export class WalkController {
  constructor(camera, dom) {
    this.camera = camera;
    this.plc = new PointerLockControls(camera, dom);
    this.active = false;
    this.keys = new Set();
    this.floor = null; // { id, y, obstacles, mats, bounds }
    this.eye = 1.62;
    this.radius = 0.28;
    this.groundY = 0;
    this.onKey = (e) => {
      if (!this.active) return;
      const k = e.code;
      if (e.type === 'keydown') this.keys.add(k);
      else this.keys.delete(k);
    };
    addEventListener('keydown', this.onKey);
    addEventListener('keyup', this.onKey);
    addEventListener('blur', () => this.keys.clear());
  }

  get locked() {
    return this.plc.isLocked;
  }

  enter(floor, spawn) {
    this.floor = floor;
    this.active = true;
    this.groundY = floor.y + this.groundOffset(spawn.x, spawn.z);
    this.camera.position.set(spawn.x, this.groundY + this.eye, spawn.z);
    this.camera.rotation.set(0, 0, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(new THREE.Euler(-0.05, spawn.yaw, 0, 'YXZ'));
    this.lock();
  }

  lock() {
    try {
      this.plc.lock();
    } catch {
      /* 포인터 잠금 미지원 환경 */
    }
  }

  exit() {
    this.active = false;
    this.keys.clear();
    if (this.plc.isLocked) this.plc.unlock();
  }

  groundOffset(x, z) {
    for (const m of this.floor.mats) {
      if (x > m.x0 && x < m.x1 && z > m.z0 && z < m.z1) return this.floor.matHeight;
    }
    return 0;
  }

  blocked(x, z) {
    const r = this.radius;
    const b = this.floor.bounds;
    if (x < b.x0 + r || x > b.x1 - r || z < b.z0 + r || z > b.z1 - r) return true;
    for (const o of this.floor.obstacles) {
      if (x > o.x0 - r && x < o.x1 + r && z > o.z0 - r && z < o.z1 + r) return true;
    }
    return false;
  }

  update(dt) {
    if (!this.active) return;
    const k = this.keys;
    const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const s = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const speed = (k.has('ShiftLeft') || k.has('ShiftRight') ? 3.4 : 1.7) * dt;
    const cam = this.camera;
    if (f || s) {
      const fwd = new THREE.Vector3();
      cam.getWorldDirection(fwd);
      fwd.y = 0;
      fwd.normalize();
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const move = fwd.multiplyScalar(f).addScaledVector(right, s);
      if (move.lengthSq() > 0) move.normalize().multiplyScalar(speed);
      const p = cam.position;
      if (!this.blocked(p.x + move.x, p.z)) p.x += move.x;
      if (!this.blocked(p.x, p.z + move.z)) p.z += move.z;
    }
    const target = this.floor.y + this.groundOffset(cam.position.x, cam.position.z);
    this.groundY += (target - this.groundY) * Math.min(1, dt * 10);
    cam.position.y = this.groundY + this.eye;
  }
}
