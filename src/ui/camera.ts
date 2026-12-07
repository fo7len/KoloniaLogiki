import { useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { create } from 'zustand';

/**
 * Wspólna kamera świata i podziemia: obie warstwy pokazują zawsze ten sam kadr,
 * więc przełączenie warstwy nie zmienia położenia ani skali widoku.
 * `fx`, `fy` to środek kadru jako ułamek szerokości i wysokości planszy (0-1),
 * `zoom` = 1 pokazuje całą planszę.
 */
export interface Camera {
  zoom: number;
  fx: number;
  fy: number;
}

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 6;
const FIT: Camera = { zoom: 1, fx: 0.5, fy: 0.5 };

interface CameraState {
  camera: Camera;
  /** Przybliża o `factor`, utrzymując punkt `focus` (ułamki planszy) w tym samym miejscu ekranu. */
  zoomBy: (factor: number, focus?: { fx: number; fy: number }) => void;
  /** Przesuwa kadr o ułamek planszy. */
  panBy: (dfx: number, dfy: number) => void;
  /** Powrót do całego widoku. */
  fit: () => void;
  /** Ustawia środek kadru na punkcie (ułamki planszy), bez zmiany przybliżenia. */
  centerOn: (fx: number, fy: number) => void;
}

const clampCamera = (c: Camera): Camera => {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, c.zoom));
  const half = 0.5 / zoom;
  return {
    zoom,
    fx: Math.min(1 - half, Math.max(half, c.fx)),
    fy: Math.min(1 - half, Math.max(half, c.fy)),
  };
};

export const useCamera = create<CameraState>()((set, get) => ({
  camera: FIT,
  zoomBy: (factor, focus) =>
    set(({ camera }) => {
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, camera.zoom * factor));
      if (!focus) return { camera: clampCamera({ ...camera, zoom }) };
      // Punkt pod kursorem zostaje pod kursorem: środek kadru przesuwa się w jego stronę.
      const k = camera.zoom / zoom;
      return {
        camera: clampCamera({
          zoom,
          fx: focus.fx + (camera.fx - focus.fx) * k,
          fy: focus.fy + (camera.fy - focus.fy) * k,
        }),
      };
    }),
  panBy: (dfx, dfy) => {
    set(({ camera }) => ({ camera: clampCamera({ ...camera, fx: camera.fx + dfx, fy: camera.fy + dfy }) }));
  },
  fit: () => set({ camera: FIT }),
  centerOn: (fx, fy) => set({ camera: clampCamera({ ...get().camera, fx, fy }) }),
}));

export interface ViewBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Kadr planszy o rozmiarze `width` × `height` jednostek. */
export function viewBoxFor(camera: Camera, width: number, height: number): ViewBox {
  const w = width / camera.zoom;
  const h = height / camera.zoom;
  return { x: camera.fx * width - w / 2, y: camera.fy * height - h / 2, w, h };
}

export function viewBoxAttr(vb: ViewBox): string {
  return `${vb.x} ${vb.y} ${vb.w} ${vb.h}`;
}

/**
 * Punkt ekranu -> jednostki planszy. SVG skaluje kadr do elementu z zachowaniem proporcji
 * (wyśrodkowany), więc skala i przesunięcie są liczone tak jak w przeglądarce.
 */
export function clientToContent(
  svg: SVGSVGElement | null,
  vb: ViewBox,
  clientX: number,
  clientY: number,
): { x: number; y: number } {
  const rect = svg?.getBoundingClientRect();
  if (!rect || rect.width === 0 || rect.height === 0) return { x: vb.x, y: vb.y };
  const scale = Math.min(rect.width / vb.w, rect.height / vb.h);
  const offsetX = (rect.width - vb.w * scale) / 2;
  const offsetY = (rect.height - vb.h * scale) / 2;
  return {
    x: vb.x + (clientX - rect.left - offsetX) / scale,
    y: vb.y + (clientY - rect.top - offsetY) / scale,
  };
}

/**
 * Gesty kamery na elemencie SVG: kółko myszy przybliża, środkowy albo prawy przycisk
 * przesuwa, dwa palce przesuwają i przybliżają (uszczypnięcie).
 * Zwraca `true` z `onPointerDown`, gdy wskaźnik należy do gestu (wtedy plansza go nie obsługuje).
 */
export function useCameraGestures(
  svgRef: { current: SVGSVGElement | null },
  size: { width: number; height: number },
  onGestureStart?: () => void,
) {
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const panning = useRef<{ x: number; y: number } | null>(null);
  const sizeRef = useRef(size);
  sizeRef.current = size;

  // Kółko myszy: nasłuch z `passive: false`, żeby nie przewijać strony.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { camera, zoomBy } = useCamera.getState();
      const vb = viewBoxFor(camera, sizeRef.current.width, sizeRef.current.height);
      const p = clientToContent(svg, vb, e.clientX, e.clientY);
      // Gładzik (małe kroki) przybliża proporcjonalnie, kółko myszy o 15% na ząbek.
      const factor = Math.abs(e.deltaY) < 40 ? Math.exp(-e.deltaY * 0.01) : e.deltaY < 0 ? 1.15 : 1 / 1.15;
      zoomBy(factor, { fx: p.x / sizeRef.current.width, fy: p.y / sizeRef.current.height });
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [svgRef]);

  /** Przesunięcie o wektor ekranowy (piksele) -> ułamek planszy. */
  const panPixels = (dx: number, dy: number) => {
    const svg = svgRef.current;
    const rect = svg?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const { camera, panBy } = useCamera.getState();
    const vb = viewBoxFor(camera, sizeRef.current.width, sizeRef.current.height);
    const scale = Math.min(rect.width / vb.w, rect.height / vb.h);
    panBy(-dx / scale / sizeRef.current.width, -dy / scale / sizeRef.current.height);
  };

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>): boolean => {
    if (e.pointerType === 'mouse' && (e.button === 1 || e.button === 2)) {
      e.preventDefault();
      panning.current = { x: e.clientX, y: e.clientY };
      svgRef.current?.setPointerCapture?.(e.pointerId);
      return true;
    }
    if (e.pointerType === 'touch') {
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.current.size === 2) {
        onGestureStart?.();
        return true;
      }
    }
    return false;
  };

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>): boolean => {
    if (panning.current) {
      panPixels(e.clientX - panning.current.x, e.clientY - panning.current.y);
      panning.current = { x: e.clientX, y: e.clientY };
      return true;
    }
    const map = pointers.current;
    if (!map.has(e.pointerId)) return false;
    if (map.size < 2) {
      map.set(e.pointerId, { x: e.clientX, y: e.clientY });
      return false;
    }
    const [a, b] = [...map.values()];
    const before = { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
    map.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const [a2, b2] = [...map.values()];
    const after = { cx: (a2.x + b2.x) / 2, cy: (a2.y + b2.y) / 2, d: Math.hypot(a2.x - b2.x, a2.y - b2.y) };
    panPixels(after.cx - before.cx, after.cy - before.cy);
    if (before.d > 10 && after.d > 10) {
      const { camera, zoomBy } = useCamera.getState();
      const vb = viewBoxFor(camera, sizeRef.current.width, sizeRef.current.height);
      const p = clientToContent(svgRef.current, vb, after.cx, after.cy);
      zoomBy(after.d / before.d, { fx: p.x / sizeRef.current.width, fy: p.y / sizeRef.current.height });
    }
    return true;
  };

  /** Zwraca true, gdy kończy się gest (wtedy plansza nie powinna niczego robić). */
  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>): boolean => {
    if (panning.current) {
      panning.current = null;
      return true;
    }
    const wasGesture = pointers.current.size >= 2;
    pointers.current.delete(e.pointerId);
    return wasGesture;
  };

  return { onPointerDown, onPointerMove, onPointerUp, inGesture: () => pointers.current.size >= 2 || !!panning.current };
}
