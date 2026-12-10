import type { MascotShape } from '@/domain';

/** Geometry of one silhouette, in a 64×64 viewBox. Bodies sit on a contact shadow at y≈58. */
export interface MascotShapeDef {
  id: MascotShape;
  /** SVG path of the body. */
  path: string;
  /** Eye-line y and distance between the two eye centres. */
  eyeY: number;
  eyeGap: number;
  /** Multiplier for eye size (narrow faces get slightly smaller eyes). */
  eyeScale: number;
  /** Top of the silhouette, used to place things above the head. */
  top: number;
  /** Specular glint on the top-left of the body. */
  glint: { x: number; y: number; rx: number; ry: number; rotate: number };
}

type Point = readonly [number, number];

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Polygon with every corner replaced by a quadratic curve of radius `radius`. */
export function roundedPolygon(points: readonly Point[], radius: number): string {
  const n = points.length;
  const parts: string[] = [];
  for (let i = 0; i < n; i++) {
    const p = points[i]!;
    const prev = points[(i - 1 + n) % n]!;
    const next = points[(i + 1) % n]!;
    const toward = (q: Point): Point => {
      const dx = q[0] - p[0];
      const dy = q[1] - p[1];
      const len = Math.hypot(dx, dy);
      const d = Math.min(radius, len / 2);
      return [p[0] + (dx / len) * d, p[1] + (dy / len) * d];
    };
    const a = toward(prev);
    const b = toward(next);
    parts.push(
      `${i === 0 ? 'M' : 'L'}${r2(a[0])} ${r2(a[1])}Q${r2(p[0])} ${r2(p[1])} ${r2(b[0])} ${r2(b[1])}`,
    );
  }
  return `${parts.join('')}Z`;
}

function star(cx: number, cy: number, outer: number, inner: number): Point[] {
  return Array.from({ length: 10 }, (_, i) => {
    const angle = ((-90 + i * 36) * Math.PI) / 180;
    const radius = i % 2 === 0 ? outer : inner;
    return [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius] as const;
  });
}

const defs: MascotShapeDef[] = [
  {
    id: 'blob',
    // A mochi: soft dome that settles wider at the bottom.
    path: 'M32 10C44.5 10 51.5 18.5 53.6 29.5C55.8 41 55 54 32 54C9 54 8.2 41 10.4 29.5C12.5 18.5 19.5 10 32 10Z',
    eyeY: 33,
    eyeGap: 15,
    eyeScale: 1,
    top: 10,
    glint: { x: 21, y: 19, rx: 5, ry: 3, rotate: -35 },
  },
  {
    id: 'gem',
    path: roundedPolygon(
      [
        [19.5, 11],
        [44.5, 11],
        [56, 25.5],
        [32, 55],
        [8, 25.5],
      ],
      7,
    ),
    eyeY: 27,
    eyeGap: 14,
    eyeScale: 0.95,
    top: 11,
    glint: { x: 19, y: 18, rx: 4.5, ry: 2.4, rotate: -30 },
  },
  {
    id: 'cube',
    path: 'M23 10H41C49 10 54 15 54 23V42C54 50 49 55 41 55H23C15 55 10 50 10 42V23C10 15 15 10 23 10Z',
    eyeY: 32,
    eyeGap: 15,
    eyeScale: 1,
    top: 10,
    glint: { x: 18.5, y: 17.5, rx: 4.5, ry: 2.6, rotate: -40 },
  },
  {
    id: 'cloud',
    path: 'M17 53C11.5 53 7 48.5 7 43C7 37.8 10.6 33.6 15.4 32.8C15.4 23 23.2 15.5 32.6 15.5C40 15.5 46 19.8 48.4 26.2C53.6 27 57.6 31.8 57.6 38.6C57.6 46.6 52.8 53 46.8 53Z',
    eyeY: 37,
    eyeGap: 14,
    eyeScale: 0.95,
    top: 15.5,
    glint: { x: 24, y: 22.5, rx: 4.5, ry: 2.6, rotate: -30 },
  },
  {
    id: 'drop',
    path: 'M29.6 10.2C30.9 8.7 33.1 8.7 34.4 10.2C40.6 17.2 52.5 29 52.5 39.5C52.5 49.4 43.3 56 32 56C20.7 56 11.5 49.4 11.5 39.5C11.5 29 23.4 17.2 29.6 10.2Z',
    eyeY: 39,
    eyeGap: 13.5,
    eyeScale: 0.95,
    top: 9,
    glint: { x: 22, y: 31, rx: 4, ry: 2.4, rotate: -50 },
  },
  {
    id: 'star',
    path: roundedPolygon(star(32, 34.5, 26, 15), 5),
    eyeY: 35,
    eyeGap: 11,
    eyeScale: 0.85,
    top: 8.5,
    glint: { x: 21, y: 25.5, rx: 3.6, ry: 2.1, rotate: -25 },
  },
  {
    id: 'pill',
    path: 'M32 8C41 8 48.5 15.5 48.5 24.5V39C48.5 48 41 55.5 32 55.5C23 55.5 15.5 48 15.5 39V24.5C15.5 15.5 23 8 32 8Z',
    eyeY: 28,
    eyeGap: 12.5,
    eyeScale: 0.92,
    top: 8,
    glint: { x: 23, y: 16, rx: 3.6, ry: 2.4, rotate: -40 },
  },
  {
    id: 'hex',
    path: roundedPolygon(
      [
        [20.5, 10],
        [43.5, 10],
        [56, 32],
        [43.5, 54.5],
        [20.5, 54.5],
        [8, 32],
      ],
      7,
    ),
    eyeY: 31,
    eyeGap: 15,
    eyeScale: 1,
    top: 10,
    glint: { x: 19, y: 18.5, rx: 4.4, ry: 2.4, rotate: -45 },
  },
  {
    id: 'ghost',
    path: 'M11 31C11 18.5 20.5 9 32 9C43.5 9 53 18.5 53 31V49C53 53.6 48.4 55.6 45.4 52.6C43.4 50.6 40.8 50.6 38.8 52.6C35.2 56.2 28.8 56.2 25.2 52.6C23.2 50.6 20.6 50.6 18.6 52.6C15.6 55.6 11 53.6 11 49Z',
    eyeY: 30,
    eyeGap: 14.5,
    eyeScale: 1,
    top: 9,
    glint: { x: 20.5, y: 17, rx: 4.6, ry: 2.6, rotate: -38 },
  },
];

/** Every silhouette keyed by name. */
export const shapeDefs: Record<MascotShape, MascotShapeDef> = Object.fromEntries(
  defs.map((def) => [def.id, def]),
) as Record<MascotShape, MascotShapeDef>;

/** All mascot shapes, in display order. */
export const mascotShapes: readonly MascotShape[] = defs.map((def) => def.id);
