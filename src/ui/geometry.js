// Low Poly 建筑风几何工具：倒角立方体、噪点纹理、体量角线框、安全清组。
// 由 src/legacy/game.js 拆分而来，仅依赖 three。
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

// 真正圆润的圆角方块：四角按球面倒角，比斜切倒角（chamfer）柔和得多
export function createRoundedBlockGeometry(w, h, d, radius = 0.16, segments = 5) {
  const r = Math.max(0.01, Math.min(radius, w * 0.48, h * 0.48, d * 0.48));
  return new RoundedBoxGeometry(w, h, d, segments, r);
}

// 圆管：axis = "x" | "y" | "z" 指定管身朝向。
// UV 直接缩放 CylinderGeometry 自带的环向/轴向 UV：环向取整数周期，
// 保证接缝处条纹相位一致、无缝；两端开放由调用方用球体封口。
export function createCylinderBarGeometry(length, radius, axis = "y", period = 0.16, radialSegments = 24) {
  const geo = new THREE.CylinderGeometry(radius, radius, length, radialSegments, 1, true);
  const uv = geo.attributes.uv;
  const ringPeriods = Math.max(1, Math.round((2 * Math.PI * radius) / period));
  const axialPeriods = Math.max(1, Math.round(length / period));
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * ringPeriods, uv.getY(i) * axialPeriods);
  }
  uv.needsUpdate = true;
  if (axis === "x") geo.rotateZ(Math.PI / 2);
  else if (axis === "z") geo.rotateX(Math.PI / 2);
  return geo;
}

// 终点门框：四边闭合的圆角矩形框，下沿正好落在出口格地板上，倒角收光。
// ExtrudeGeometry 的 UV 取局部 xy，45° 斜纹绕整框连续，四个转角都不留接缝。
export function createZebraFrameGeometry(openW, openH, barW = 0.055, depth = 0.045) {
  const hx = openW / 2 + barW;
  const bottom = -openH / 2;
  const top = openH / 2 + barW;
  const ix = openW / 2;
  const innerBottom = bottom + barW;
  const innerTop = openH / 2;
  const rOut = Math.min(barW * 1.6, 0.09);
  const rIn = Math.min(barW * 0.6, 0.035);

  const roundRect = (path, x0, y0, x1, y1, r, clockwise = false) => {
    r = Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2);
    if (!clockwise) {
      path.moveTo(x0 + r, y0);
      path.lineTo(x1 - r, y0);
      path.quadraticCurveTo(x1, y0, x1, y0 + r);
      path.lineTo(x1, y1 - r);
      path.quadraticCurveTo(x1, y1, x1 - r, y1);
      path.lineTo(x0 + r, y1);
      path.quadraticCurveTo(x0, y1, x0, y1 - r);
      path.lineTo(x0, y0 + r);
      path.quadraticCurveTo(x0, y0, x0 + r, y0);
    } else {
      path.moveTo(x0 + r, y0);
      path.quadraticCurveTo(x0, y0, x0, y0 + r);
      path.lineTo(x0, y1 - r);
      path.quadraticCurveTo(x0, y1, x0 + r, y1);
      path.lineTo(x1 - r, y1);
      path.quadraticCurveTo(x1, y1, x1, y1 - r);
      path.lineTo(x1, y0 + r);
      path.quadraticCurveTo(x1, y0, x1 - r, y0);
      path.lineTo(x0 + r, y0);
    }
  };

  const shape = new THREE.Shape();
  roundRect(shape, -hx, bottom, hx, top, rOut);
  const hole = new THREE.Path();
  roundRect(hole, -ix, innerBottom, ix, innerTop, rIn, true);
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    steps: 1,
    curveSegments: 8,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.006,
    bevelOffset: 0,
    bevelSegments: 2
  });
  geo.translate(0, 0, -depth / 2);
  // 所有面统一用局部 xy 投影 UV：正面、倒角、内外侧壁的斜纹相位一致，
  // 不会出现侧壁换相导致的锯齿/人字纹。
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, pos.getX(i) * 3, pos.getY(i) * 3);
  }
  uv.needsUpdate = true;
  geo.computeBoundingSphere();
  return geo;
}

export function createSolidChamferedBoxGeometry(w, h, d, bevel = 0.055) {
  const hx = Math.max(0.05, w * 0.5);
  const hy = Math.max(0.05, h * 0.5);
  const hz = Math.max(0.05, d * 0.5);
  const b = Math.min(bevel, hx * 0.35, hy * 0.35, hz * 0.35);

  const ix = hx - b;
  const iy = hy - b;
  const iz = hz - b;

  const verts = [];
  for (let oct = 0; oct < 8; oct++) {
    const sx = oct & 1 ? 1 : -1;
    const sy = oct & 2 ? 1 : -1;
    const sz = oct & 4 ? 1 : -1;
    verts.push([sx * hx, sy * iy, sz * iz]);
    verts.push([sx * ix, sy * hy, sz * iz]);
    verts.push([sx * ix, sy * iy, sz * hz]);
  }

  const vIdx = (sx, sy, sz, axis) => {
    const oct = (sx > 0 ? 1 : 0) | (sy > 0 ? 2 : 0) | (sz > 0 ? 4 : 0);
    return oct * 3 + axis;
  };

  const positions = [];
  const uvs = [];
  const pushOutwardTri = (i0, i1, i2) => {
    const p0 = verts[i0],
      p1 = verts[i1],
      p2 = verts[i2];
    const e1x = p1[0] - p0[0],
      e1y = p1[1] - p0[1],
      e1z = p1[2] - p0[2];
    const e2x = p2[0] - p0[0],
      e2y = p2[1] - p0[1],
      e2z = p2[2] - p0[2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const cx = (p0[0] + p1[0] + p2[0]) / 3;
    const cy = (p0[1] + p1[1] + p2[1]) / 3;
    const cz = (p0[2] + p1[2] + p2[2]) / 3;

    const tri = nx * cx + ny * cy + nz * cz >= 0 ? [p0, p1, p2] : [p0, p2, p1];
    for (const pt of tri) {
      positions.push(pt[0], pt[1], pt[2]);
      uvs.push((pt[0] + pt[2]) * 0.5 + 0.5, (pt[1] + pt[2]) * 0.5 + 0.5);
    }
  };

  const pushOutwardQuad = (a, bIdx, c, dIdx) => {
    pushOutwardTri(a, bIdx, c);
    pushOutwardTri(a, c, dIdx);
  };

  for (const s of [-1, 1]) {
    pushOutwardQuad(vIdx(s, -1, -1, 0), vIdx(s, 1, -1, 0), vIdx(s, 1, 1, 0), vIdx(s, -1, 1, 0));
    pushOutwardQuad(vIdx(-1, s, -1, 1), vIdx(1, s, -1, 1), vIdx(1, s, 1, 1), vIdx(-1, s, 1, 1));
    pushOutwardQuad(vIdx(-1, -1, s, 2), vIdx(1, -1, s, 2), vIdx(1, 1, s, 2), vIdx(-1, 1, s, 2));
  }

  for (const s1 of [-1, 1]) {
    for (const s2 of [-1, 1]) {
      pushOutwardQuad(vIdx(s1, s2, -1, 0), vIdx(s1, s2, 1, 0), vIdx(s1, s2, 1, 1), vIdx(s1, s2, -1, 1));
      pushOutwardQuad(vIdx(s1, -1, s2, 0), vIdx(s1, 1, s2, 0), vIdx(s1, 1, s2, 2), vIdx(s1, -1, s2, 2));
      pushOutwardQuad(vIdx(-1, s1, s2, 1), vIdx(1, s1, s2, 1), vIdx(1, s1, s2, 2), vIdx(-1, s1, s2, 2));
    }
  }

  for (let oct = 0; oct < 8; oct++) {
    pushOutwardTri(oct * 3 + 0, oct * 3 + 1, oct * 3 + 2);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

export function createArchitecturalGrainTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 650; i++) {
    const x = Math.random() * 128;
    const y = Math.random() * 128;
    const a = 0.025 + Math.random() * 0.035;
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(80,70,60,${a})`;
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

export function createVolumeCornerBrackets(w, h, d, colorHex, opacity = 0.72, ratio = 0.24) {
  const len = Math.min(w, h, d) * ratio;
  const hx = w / 2,
    hy = h / 2,
    hz = d / 2;
  const pts = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const x = sx * hx,
          y = sy * hy,
          z = sz * hz;
        pts.push(x, y, z, x - sx * len, y, z);
        pts.push(x, y, z, x, y - sy * len, z);
        pts.push(x, y, z, x, y, z - sz * len);
      }
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  const mat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity, depthWrite: false });
  return new THREE.LineSegments(geom, mat);
}

export function clearGroupSafely(group) {
  while (group.children.length > 0) {
    const obj = group.children[0];
    group.remove(obj);
    obj.traverse((child) => {
      if (child.geometry) child.geometry.dispose();
      if (child.material) {
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    });
  }
}
