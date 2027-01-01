import type { SceneItem, ScenePathCommand, ScenePoint } from './index.js';

const CURVE_STEPS = 16;

interface Ray {
  readonly from: ScenePoint;
  readonly to: ScenePoint;
}

function nearest(left: number | undefined, right: number | undefined): number | undefined {
  if (left === undefined) return right;
  return right === undefined ? left : Math.min(left, right);
}

function pointOn(ray: Ray, t: number): ScenePoint {
  return { x: ray.from.x + (ray.to.x - ray.from.x) * t, y: ray.from.y + (ray.to.y - ray.from.y) * t };
}

function hitSegment(ray: Ray, start: ScenePoint, end: ScenePoint): number | undefined {
  const rayX = ray.to.x - ray.from.x;
  const rayY = ray.to.y - ray.from.y;
  const segmentX = end.x - start.x;
  const segmentY = end.y - start.y;
  const cross = rayX * segmentY - rayY * segmentX;
  if (Math.abs(cross) < 1e-9) return undefined;
  const offsetX = start.x - ray.from.x;
  const offsetY = start.y - ray.from.y;
  const t = (offsetX * segmentY - offsetY * segmentX) / cross;
  const u = (offsetX * rayY - offsetY * rayX) / cross;
  return t >= 0 && t <= 1 && u >= -1e-6 && u <= 1 + 1e-6 ? t : undefined;
}

function hitPolyline(ray: Ray, points: readonly ScenePoint[], closed: boolean): number | undefined {
  let hit: number | undefined;
  for (let index = closed ? 0 : 1; index < points.length; index += 1) {
    const start = points[index === 0 ? points.length - 1 : index - 1];
    const end = points[index];
    if (start !== undefined && end !== undefined) hit = nearest(hit, hitSegment(ray, start, end));
  }
  return hit;
}

function hitEllipse(ray: Ray, center: ScenePoint, radiusX: number, radiusY: number): number | undefined {
  if (radiusX <= 0 || radiusY <= 0) return undefined;
  const startX = (ray.from.x - center.x) / radiusX;
  const startY = (ray.from.y - center.y) / radiusY;
  const deltaX = (ray.to.x - ray.from.x) / radiusX;
  const deltaY = (ray.to.y - ray.from.y) / radiusY;
  const a = deltaX ** 2 + deltaY ** 2;
  const b = 2 * (startX * deltaX + startY * deltaY);
  const discriminant = b ** 2 - 4 * a * (startX ** 2 + startY ** 2 - 1);
  if (a === 0 || discriminant < 0) return undefined;
  const root = Math.sqrt(discriminant);
  return [(-b - root) / (2 * a), (-b + root) / (2 * a)].find((t) => t >= 0 && t <= 1);
}

function curvePoint(from: ScenePoint, command: ScenePathCommand, t: number): ScenePoint {
  const s = 1 - t;
  if (command.type === 'quadratic') {
    return {
      x: s * s * from.x + 2 * s * t * command.control.x + t * t * command.to.x,
      y: s * s * from.y + 2 * s * t * command.control.y + t * t * command.to.y,
    };
  }
  if (command.type === 'cubic') {
    return {
      x: s ** 3 * from.x + 3 * s * s * t * command.control1.x + 3 * s * t * t * command.control2.x + t ** 3 * command.to.x,
      y: s ** 3 * from.y + 3 * s * s * t * command.control1.y + 3 * s * t * t * command.control2.y + t ** 3 * command.to.y,
    };
  }
  return from;
}

function hitPath(ray: Ray, commands: readonly ScenePathCommand[], filled: boolean): number | undefined {
  let hit: number | undefined;
  let subpath: ScenePoint[] = [];
  const finish = (closed: boolean): void => {
    hit = nearest(hit, hitPolyline(ray, subpath, closed || filled));
  };
  for (const command of commands) {
    const current = subpath.at(-1);
    if (command.type === 'move') {
      finish(false);
      subpath = [command.to];
    } else if (command.type === 'close') {
      finish(true);
      subpath = subpath.slice(0, 1);
    } else if (command.type === 'line' || current === undefined) {
      subpath.push(command.to);
    } else {
      for (let step = 1; step <= CURVE_STEPS; step += 1) {
        subpath.push(curvePoint(current, command, step / CURVE_STEPS));
      }
    }
  }
  finish(false);
  return hit;
}

function rotate(point: ScenePoint, origin: ScenePoint, degrees: number): ScenePoint {
  const radians = (degrees * Math.PI) / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const x = point.x - origin.x;
  const y = point.y - origin.y;
  return { x: origin.x + x * cosine - y * sine, y: origin.y + x * sine + y * cosine };
}

interface Hits {
  readonly outline?: number | undefined;
  readonly text?: number | undefined;
}

function hitItem(ray: Ray, item: SceneItem): Hits {
  if (item.opacity === 0) return {};
  if (item.type === 'group') {
    const { transform } = item;
    const local = transform === undefined ? ray : {
      from: rotate(ray.from, transform.origin, -transform.rotation),
      to: rotate(ray.to, transform.origin, -transform.rotation),
    };
    const hits = hitItems(local, item.children);
    if (item.clip === undefined || hits.outline === undefined) return hits;
    // Clipped artwork starts no earlier than the clip boundary.
    const clip = hitItems(local, item.clip.items).outline;
    return { ...hits, outline: Math.max(hits.outline, clip ?? 0) };
  }
  if (item.type === 'text') {
    // boundsForItem overestimates text for culling, which would hide the outline beside long labels.
    const width = item.value.trim().length * item.fontSize * 0.55;
    if (width === 0) return {};
    const left = item.at.x - (item.anchor === 'middle' ? width / 2 : item.anchor === 'end' ? width : 0);
    const top = item.at.y - item.fontSize;
    const bottom = item.at.y + item.fontSize * 0.3;
    return { text: hitPolyline(ray, [
      { x: left, y: top }, { x: left + width, y: top }, { x: left + width, y: bottom }, { x: left, y: bottom },
    ], true) };
  }
  if (item.type === 'dot-grid') return {};
  const filled = item.fill !== undefined && item.fill !== 'none' && item.fillOpacity !== 0;
  const stroked = item.stroke !== undefined && item.stroke !== 'none' && item.strokeOpacity !== 0;
  if (!filled && !stroked) return {};
  switch (item.type) {
    case 'circle':
      return { outline: hitEllipse(ray, item.center, item.radius, item.radius) };
    case 'ellipse':
      return { outline: hitEllipse(ray, item.center, item.radiusX, item.radiusY) };
    case 'polygon':
      return { outline: hitPolyline(ray, item.points, true) };
    case 'path':
      return { outline: hitPath(ray, item.commands, filled) };
    case 'rect': {
      const { x, y, width, height } = item.frame;
      const r = Math.min(Math.max(0, item.radius ?? 0), width / 2, height / 2);
      const right = x + width;
      const bottom = y + height;
      const straight = [
        hitSegment(ray, { x: x + r, y }, { x: right - r, y }),
        hitSegment(ray, { x: right, y: y + r }, { x: right, y: bottom - r }),
        hitSegment(ray, { x: right - r, y: bottom }, { x: x + r, y: bottom }),
        hitSegment(ray, { x, y: bottom - r }, { x, y: y + r }),
      ].reduce(nearest, undefined);
      if (r === 0) return { outline: straight };
      const corners = ([[x + r, y + r, -1, -1], [right - r, y + r, 1, -1], [right - r, bottom - r, 1, 1], [x + r, bottom - r, -1, 1]] as const)
        .map(([cx, cy, signX, signY]) => {
          const t = hitEllipse(ray, { x: cx, y: cy }, r, r);
          if (t === undefined) return undefined;
          const point = pointOn(ray, t);
          return (point.x - cx) * signX >= 0 && (point.y - cy) * signY >= 0 ? t : undefined;
        });
      return { outline: corners.reduce(nearest, straight) };
    }
  }
}

function hitItems(ray: Ray, items: readonly SceneItem[]): Hits {
  let outline: number | undefined;
  let text: number | undefined;
  for (const item of items) {
    const hits = hitItem(ray, item);
    outline = nearest(outline, hits.outline);
    text = nearest(text, hits.text);
  }
  return { outline, text };
}

/** First painted edge met when travelling from one point to another; undefined when a label comes first. */
export function firstOutlinePoint(
  item: SceneItem,
  from: ScenePoint,
  to: ScenePoint,
): ScenePoint | undefined {
  const ray = { from, to };
  const { outline, text } = hitItem(ray, item);
  return outline === undefined || (text !== undefined && text < outline) ? undefined : pointOn(ray, outline);
}
