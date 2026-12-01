// Ähnlichkeitstransformation aus Punktpaaren: enu = scale * R(q) * local + t
import { Quaternion, Vector3 } from 'three';

const mean = (pts) => pts.reduce((s, p) => s.add(p), new Vector3()).divideScalar(pts.length);

// Maßstab, Drehung um die Hochachse und Verschiebung; die Neigung bleibt erhalten. Ab 2 Paaren.
export function fitHorizontal(pairs, current) {
  const a = pairs.map((p) => p.local.clone().applyQuaternion(current.q));
  const b = pairs.map((p) => p.enu.clone());
  const ma = mean(a.map((v) => v.clone())), mb = mean(b.map((v) => v.clone()));
  let dot = 0, cross = 0, va = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i].x - ma.x, y = a[i].y - ma.y, u = b[i].x - mb.x, v = b[i].y - mb.y;
    dot += x * u + y * v;
    cross += x * v - y * u;
    va += x * x + y * y;
  }
  if (va < 1) return null;
  const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.atan2(cross, dot));
  const scale = Math.hypot(dot, cross) / va;
  const t = mb.clone().sub(ma.clone().applyQuaternion(turn).multiplyScalar(scale));
  return { scale, q: turn.multiply(current.q).normalize(), t };
}

// Alle 7 Parameter (Horn 1987, Quaternion über Potenziteration). Ab 3 Paaren, nicht auf einer Linie.
export function fitFull(pairs) {
  const ma = mean(pairs.map((p) => p.local.clone())), mb = mean(pairs.map((p) => p.enu.clone()));
  const a = pairs.map((p) => p.local.clone().sub(ma)), b = pairs.map((p) => p.enu.clone().sub(mb));
  const spread = Math.max(...a.flatMap((u, i) => a.slice(i + 1).map((v) => u.clone().cross(v).length())));
  if (!(spread > 2)) return null;
  const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  a.forEach((p, i) => {
    const x = p.toArray(), y = b[i].toArray();
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) S[r][c] += x[r] * y[c];
  });
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S;
  const N = [
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, -xx + yy - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, -xx - yy + zz],
  ];
  // Verschiebung macht den größten Eigenwert auch betragsmäßig zum größten
  const shift = Math.max(...N.map((row) => row.reduce((s, v) => s + Math.abs(v), 0)));
  for (let i = 0; i < 4; i++) N[i][i] += shift;
  let v = [0.5, 0.5, 0.5, 0.5];
  for (let k = 0; k < 2000; k++) {
    const w = N.map((row) => row.reduce((s, x, i) => s + x * v[i], 0));
    const len = Math.hypot(...w);
    v = w.map((x) => x / len);
  }
  const q = new Quaternion(v[1], v[2], v[3], v[0]).normalize();
  let num = 0, den = 0;
  a.forEach((p, i) => {
    num += b[i].dot(p.clone().applyQuaternion(q));
    den += p.lengthSq();
  });
  const scale = num / den;
  const t = mb.clone().sub(ma.clone().applyQuaternion(q).multiplyScalar(scale));
  return { scale, q, t };
}
