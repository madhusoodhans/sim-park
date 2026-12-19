import { memo, useEffect, useRef } from "react";
import { BUILDINGS, CARS, EAST_X, HOMES, PARK, POND, ROAD_SEGS, SPOTS3, TREES, WEST_X } from "./walk/world";
import { L } from "./walk/Labels";
import { reducedMotion } from "./walk/quality";

export const VW = 1200, VH = 760;
/** the 2D map is the 3D street plan seen from above: 10 px per metre */
export const px = (x: number) => 600 + x * 10;
export const py = (z: number) => 380 + z * 10;

/** Where each place's people stand (anchor), how many fit in a row, and where its label sits. */
export const SPOTS: Record<string, { x: number; y: number; cols: number; rows: number; lx: number; ly: number }> = (() => {
  const o: Record<string, { x: number; y: number; cols: number; rows: number; lx: number; ly: number }> = {};
  for (const [id, s] of Object.entries(SPOTS3)) {
    if (id === "market") continue;
    const north = s.cz < -3 && s.hd < 1.5, south = s.cz > 3 && s.hd < 1.5;
    const b = BUILDINGS.find((q) => q.id === id);
    const cols = Math.max(4, Math.floor((s.hw * 20) / 31) + 1);
    o[id] = { x: px(s.cx), y: north ? py(s.cz) + 26 : south ? py(s.cz) + 40 : py(s.cz), cols, rows: 2, lx: b ? px(b.x) : px(s.cx), ly: b ? py(b.z) : py(s.cz) };
  }
  o.homes.lx = px(24); o.homes.ly = py(31.5);
  o.park.lx = px(PARK.x); o.park.ly = py(PARK.z - 6.5);
  o.park.y = py(PARK.z + 1);
  return o;
})();

const C = { grass: "#b4d88f", grass2: "#a4cd7f", road: "#6b7078", walk: "#d9d6cc", lane: "#f4efe1", water: "#7fc2e6", leaf: "#6faa57", leaf2: "#5c9a4a", car: ["#d9573e", "#f2c14a", "#3f8f94", "#e8738a", "#7a5aa8", "#e9e9e9"] };
const KIND: Record<string, string> = {
  cafe: "#e7b98f", bank: "#b8c4d6", supermarket: "#9fd0a4", city_hall: "#d6c8a8", theatre: "#d49aa6", office: "#a9bfe0", garage: "#c9b08f", police: "#8fa7d4",
  gym: "#c9a3d9", restaurant: "#e9a58a", library: "#c8b79b", hospital: "#f0b8b8", school: "#f2d680",
};
const HOME_COL = ["#e8d2c0", "#d6e2ee", "#efe0b8", "#d9e8d0", "#eed0d0"];

/** a rectangle road with a dashed centre line and sidewalk edges */
function Street({ x1, z1, x2, z2 }: { x1: number; z1: number; x2: number; z2: number }) {
  const horiz = z1 === z2;
  const [ax, ay, bx, by] = [px(x1), py(z1), px(x2), py(z2)];
  return (
    <g>
      {horiz ? <rect x={Math.min(ax, bx)} y={ay - 55} width={Math.abs(bx - ax)} height="110" fill={C.walk} /> : <rect x={ax - 55} y={Math.min(ay, by)} width="110" height={Math.abs(by - ay)} fill={C.walk} />}
      {horiz ? <rect x={Math.min(ax, bx)} y={ay - 40} width={Math.abs(bx - ax)} height="80" fill={C.road} /> : <rect x={ax - 40} y={Math.min(ay, by)} width="80" height={Math.abs(by - ay)} fill={C.road} />}
      <line x1={ax} y1={ay} x2={bx} y2={by} stroke={C.lane} strokeWidth="3" strokeDasharray="18 18" />
    </g>
  );
}

export const TownScene = memo(function TownScene() {
  return (
    <g className="scene">
      <rect x="-800" y="-400" width="2800" height="1600" fill={C.grass} />
      {[[60, 60, 150, 90], [1100, 120, 90, 60], [900, 700, 120, 50], [300, 700, 140, 40]].map(([x, y, w, h], i) => <ellipse key={i} cx={x} cy={y} rx={w} ry={h} fill={C.grass2} opacity=".5" />)}
      {/* park lawn, path and pond */}
      <rect x={px(PARK.x - PARK.hw)} y={py(PARK.z - PARK.hd)} width={PARK.hw * 20} height={PARK.hd * 20} rx="14" fill="#9fd47c" />
      <rect x={px(PARK.x) - 12} y={py(PARK.z - PARK.hd)} width="24" height={PARK.hd * 14} fill="#e4dfd0" />
      <ellipse cx={px(POND.x)} cy={py(POND.z)} rx={POND.rx * 10 + 6} ry={POND.rz * 10 + 6} fill="#e8dfb6" /><ellipse cx={px(POND.x)} cy={py(POND.z)} rx={POND.rx * 10} ry={POND.rz * 10} fill={C.water} />
      {/* streets */}
      {ROAD_SEGS.map(([x1, z1, x2, z2], i) => <Street key={i} x1={x1} z1={z1} x2={x2} z2={z2} />)}
      {/* crosswalks */}
      {[[WEST_X - 5.2, 0, 0], [WEST_X + 5.2, 0, 0], [EAST_X + 5.2, 0, 0]].map(([x, z], i) => <g key={i}>{Array.from({ length: 6 }).map((_, k) => <rect key={k} x={px(x) - 14} y={py(z) - 36 + k * 13} width="28" height="7" fill={C.lane} opacity=".9" />)}</g>)}
      {/* homes */}
      {HOMES.map((b, i) => (
        <g key={b.kind}>
          <rect x={px(b.x - b.w / 2)} y={py(b.z - b.d / 2)} width={b.w * 10} height={b.d * 10} rx="6" fill={HOME_COL[i % 5]} stroke="#00000022" />
          <rect x={px(b.x - b.w / 2) + 6} y={py(b.z - b.d / 2) + 6} width={b.w * 10 - 12} height={b.d * 10 - 12} rx="4" fill="#b98a72" opacity=".55" />
        </g>
      ))}
      {/* shops and public buildings */}
      {BUILDINGS.map((b) => (
        <g key={b.id}>
          <rect x={px(b.x - b.w / 2)} y={py(b.z - b.d / 2)} width={b.w * 10} height={b.d * 10} rx="8" fill={KIND[b.id] ?? "#ddd"} stroke="#00000030" strokeWidth="1.5" />
          <rect className="win" x={px(b.x - b.w / 2) + 8} y={py(b.z) - 3} width={b.w * 10 - 16} height="6" rx="3" />
        </g>
      ))}
      {/* parked cars */}
      {CARS.map((c, i) => { const horiz = Math.abs(Math.sin(c.ry)) > 0.5; const w = horiz ? 38 : 18, h = horiz ? 18 : 38; return <rect key={i} x={px(c.x) - w / 2} y={py(c.z) - h / 2} width={w} height={h} rx="6" fill={C.car[i % 6]} stroke="#00000033" />; })}
      {/* trees */}
      {TREES.filter((_, i) => i % 2 === 0).map(([x, z, k], i) => <g key={i}><circle cx={px(x) + 3} cy={py(z) + 4} r={9 * k + 3} fill="#00000018" /><circle cx={px(x)} cy={py(z)} r={9 * k + 3} fill={i % 2 ? C.leaf : C.leaf2} /></g>)}
    </g>
  );
});

/** the player's position on the 2D map: a pulsing blue dot with a "You" tag and a heading wedge */
export function YouMarker() {
  const g = useRef<SVGGElement>(null), wedge = useRef<SVGPathElement>(null);
  useEffect(() => {
    const upd = () => {
      if (!g.current) return;
      g.current.setAttribute("transform", `translate(${px(L.player.x)} ${py(L.player.z)})`);
      // yaw 0 faces +z (south on the map); the wedge points where the walker faces
      wedge.current?.setAttribute("transform", `rotate(${180 - (L.player.yaw * 180) / Math.PI})`);
    };
    upd(); const i = setInterval(upd, 150); return () => clearInterval(i);
  }, []);
  return (
    <g ref={g} className="you-marker" pointerEvents="none">
      {!reducedMotion && <circle className="you-pulse" r="14" />}
      <circle r="14" className="you-halo" />
      <path ref={wedge} d="M0 -26 L9 -10 L-9 -10 Z" className="you-wedge" />
      <circle r="8.5" className="you-dot" />
      <g transform="translate(0 25)"><rect x="-19" y="-9" width="38" height="18" rx="9" className="you-tag" /><text y="4.5" textAnchor="middle">You</text></g>
    </g>
  );
}
