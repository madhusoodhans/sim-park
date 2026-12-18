import { useEffect, useRef } from "react";
import { placeName } from "../names";
import { L } from "./Labels";
import { BUILDINGS, HOMES, LAND, PARK, ROAD_SEGS } from "./world";
import { PLACE_LABELS } from "./Scenery";
import { reducedMotion } from "./quality";

const CODE: Record<string, string> = { cafe: "Ca", supermarket: "Su", city_hall: "CH", library: "Li", hospital: "H", gym: "Mo", garage: "Au", restaurant: "Di", park: "Pk", bank: "Ba", office: "Te", theatre: "Th", police: "Po", school: "Sc", homes: "Ho", projector: "Pj" };
/** Round radar in the bottom-left: it turns with the traveller's heading, the arrow in the middle always points up. */
export function Radar({ heading, keeperIds, targetId, liveIds, worthIds, guideId, keys = [] }: { heading: () => number; keeperIds: Set<string>; targetId: string | null; liveIds: Set<string>; worthIds: Set<string>; guideId?: string | null; keys?: { place: string; status: string }[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const props = useRef({ keeperIds, targetId, liveIds, worthIds, guideId, keys });
  props.current = { keeperIds, targetId, liveIds, worthIds, guideId, keys };
  useEffect(() => {
    const cv = ref.current!, ctx = cv.getContext("2d")!;
    const SZ = 220, dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = SZ * dpr; cv.height = SZ * dpr;
    let raf = 0, last = 0;
    const R = 102, RANGE = 38, sc = R / RANGE;
    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      if (t - last < 50) return;
      last = t;
      const px = L.player.x, pz = L.player.z, h = heading();
      const fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
      const toS = (x: number, z: number): [number, number] => { const dx = x - px, dz = z - pz; return [SZ / 2 + (dx * rx + dz * rz) * sc, SZ / 2 - (dx * fx + dz * fz) * sc]; };
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, SZ, SZ);
      ctx.save();
      ctx.beginPath(); ctx.arc(SZ / 2, SZ / 2, R, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = "#2f6b45"; ctx.fillRect(0, 0, SZ, SZ);
      const poly = (pts: [number, number][], fill: string) => { ctx.beginPath(); pts.forEach(([x, z], i) => { const [sx, sy] = toS(x, z); i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); }); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); };
      poly(LAND, "#2f6b45");
      { const [a, b] = toS(PARK.x - PARK.hw, PARK.z - PARK.hd), [c, d] = toS(PARK.x + PARK.hw, PARK.z + PARK.hd); void a; void b; void c; void d; poly([[PARK.x - PARK.hw, PARK.z - PARK.hd], [PARK.x + PARK.hw, PARK.z - PARK.hd], [PARK.x + PARK.hw, PARK.z + PARK.hd], [PARK.x - PARK.hw, PARK.z + PARK.hd]], "#4f9a55"); }
      for (const b of [...BUILDINGS, ...HOMES]) poly([[b.x - b.w / 2, b.z - b.d / 2], [b.x + b.w / 2, b.z - b.d / 2], [b.x + b.w / 2, b.z + b.d / 2], [b.x - b.w / 2, b.z + b.d / 2]], "#6f7b8a");
      ctx.lineCap = "butt"; ctx.strokeStyle = "#9aa0a8"; ctx.lineWidth = 8;
      const line = (a: [number, number], b: [number, number]) => { const [x1, y1] = toS(...a), [x2, y2] = toS(...b); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
      for (const [x1, z1, x2, z2] of ROAD_SEGS) line([x1, z1], [x2, z2]);
      // places
      ctx.font = "600 9px Inter, system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      for (const pl of PLACE_LABELS) {
        const [sx, sy] = toS(pl.pos[0], pl.pos[2]);
        if (Math.hypot(sx - SZ / 2, sy - SZ / 2) > R - 6) continue;
        ctx.fillStyle = "#f4e7c2"; ctx.beginPath(); ctx.roundRect(sx - 7, sy - 7, 14, 14, 4); ctx.fill();
        ctx.fillStyle = "#3b2f1d"; ctx.fillText(CODE[pl.id] ?? placeName(pl.id)[0], sx, sy + 0.5);
      }
      // keys: a small gold key over the place that holds a key you have not earned yet, a green tick once it is yours
      for (const k of props.current.keys) {
        const pl = PLACE_LABELS.find((x) => x.id === k.place); if (!pl) continue;
        const [sx, sy] = toS(pl.pos[0], pl.pos[2]);
        if (Math.hypot(sx - SZ / 2, sy - SZ / 2) > R - 6) continue;
        const kx = sx, ky = sy - 15;
        if (k.status === "earned") { ctx.fillStyle = "#2f9e5b"; ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(kx, ky, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(kx - 3, ky); ctx.lineTo(kx - 0.8, ky + 2.5); ctx.lineTo(kx + 3.2, ky - 2.5); ctx.stroke(); continue; }
        const bob = reducedMotion || k.status !== "in_progress" ? 0 : Math.sin(t / 260) * 1.5;
        ctx.save(); ctx.translate(kx, ky + bob); ctx.fillStyle = "#ffcf3a"; ctx.strokeStyle = "#5a4000"; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(-3.5, 0, 3.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.rect(-0.2, -1.1, 8.2, 2.2); ctx.fill(); ctx.stroke(); ctx.fillRect(5, 1, 1.6, 3); ctx.fillRect(7.4, 1, 1.6, 2.4);
        ctx.fillStyle = "#5a4000"; ctx.beginPath(); ctx.arc(-3.5, 0, 1.1, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
      // people
      const { keeperIds: kp, targetId: tg, liveIds: lv, worthIds: wv } = props.current;
      for (const [id, q] of L.npc) {
        const [sx, sy] = toS(q.x, q.z);
        if (Math.hypot(sx - SZ / 2, sy - SZ / 2) > R - 3) continue;
        const isT = id === tg, isK = kp.has(id);
        if (isT) { const pulse = reducedMotion ? 9 : 8 + 3 * Math.sin(t / 220); ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx, sy, pulse, 0, Math.PI * 2); ctx.stroke(); }
        ctx.fillStyle = isT ? "#ffffff" : isK ? "#ffcf3a" : lv.has(id) ? "#ff9d3b" : "#7fe3ff";
        ctx.beginPath(); ctx.arc(sx, sy, isK || isT ? 4.2 : 3, 0, Math.PI * 2); ctx.fill();
        if (wv.has(id)) { ctx.strokeStyle = "#ff5ac8"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(sx, sy - 9); ctx.lineTo(sx + 7, sy); ctx.lineTo(sx, sy + 9); ctx.lineTo(sx - 7, sy); ctx.closePath(); ctx.stroke(); }
        if (isK) { ctx.strokeStyle = "#5a4000"; ctx.lineWidth = 1; ctx.stroke(); }
      }
      ctx.restore();
      // guide: a magenta ring when the person is on the radar, an edge arrow when far away
      const gd = props.current.guideId && L.npc.get(props.current.guideId);
      if (gd) {
        const [sx, sy] = toS(gd.x, gd.z), dx = sx - SZ / 2, dy = sy - SZ / 2, dist = Math.hypot(dx, dy);
        ctx.strokeStyle = "#ff5ac8"; ctx.fillStyle = "#ff5ac8"; ctx.lineWidth = 3;
        if (dist < R - 12) { const pr = reducedMotion ? 11 : 10 + 3 * Math.sin(t / 220); ctx.beginPath(); ctx.arc(sx, sy, pr, 0, Math.PI * 2); ctx.stroke(); }
        else { const a = Math.atan2(dy, dx); ctx.save(); ctx.translate(SZ / 2 + Math.cos(a) * (R - 14), SZ / 2 + Math.sin(a) * (R - 14)); ctx.rotate(a); ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(-6, 7); ctx.lineTo(-6, -7); ctx.closePath(); ctx.fill(); ctx.restore(); }
      }
      // ring, ticks and north marker
      ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(SZ / 2, SZ / 2, R, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "rgba(0,0,0,.45)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(SZ / 2, SZ / 2, R + 3, 0, Math.PI * 2); ctx.stroke();
      const nAng = Math.atan2(-(-1) * rx * 0 + 0, 1); void nAng;
      // north is world -z; direction on the radar
      const [nx, ny] = [(0 * rx + -1 * rz), -(0 * fx + -1 * fz)];
      const na = Math.atan2(ny, nx);
      ctx.save(); ctx.translate(SZ / 2 + Math.cos(na) * (R - 9), SZ / 2 + Math.sin(na) * (R - 9));
      ctx.fillStyle = "#e0463a"; ctx.beginPath(); ctx.arc(0, 0, 8, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = "#fff"; ctx.font = "700 10px Inter, system-ui, sans-serif"; ctx.fillText("N", 0, 0.5); ctx.restore();
      // the player: soft pulse and a "You" label
      { const pr = reducedMotion ? 15 : 12 + 5 * ((t / 1200) % 1); ctx.save(); ctx.strokeStyle = `rgba(80,200,255,${reducedMotion ? 0.6 : 0.7 * (1 - ((t / 1200) % 1))})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(SZ / 2, SZ / 2, pr, 0, Math.PI * 2); ctx.stroke();
        ctx.font = "700 11px Inter, system-ui, sans-serif"; ctx.fillStyle = "#0b1d24"; ctx.beginPath(); ctx.roundRect(SZ / 2 - 16, SZ / 2 + 15, 32, 16, 8); ctx.fill(); ctx.fillStyle = "#ffffff"; ctx.textAlign = "center"; ctx.fillText("You", SZ / 2, SZ / 2 + 23.5); ctx.restore(); }
      ctx.save(); ctx.translate(SZ / 2, SZ / 2); ctx.fillStyle = "#ffffff"; ctx.strokeStyle = "#0b1d24"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(8, 9); ctx.lineTo(0, 4); ctx.lineTo(-8, 9); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [heading]);
  return <canvas ref={ref} className="w3-radar" width={220} height={220} onClick={() => window.dispatchEvent(new CustomEvent("go-tab", { detail: "town" }))} title="Open the town map" aria-label="Radar: you are the white arrow, yellow dots are shopkeepers, the white ring is the person you are talking to" role="img" />;
}
