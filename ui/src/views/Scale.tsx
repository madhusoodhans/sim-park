import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from "recharts";
import SegmentedControl from "@/components/arc/segmented-control/segmented-control";
import { fmt } from "../api";
import type { HistPoint } from "../store";
import { useStore } from "../store";
import { Panel } from "../ui";

const ax = { fill: "var(--text-secondary)", fontSize: 11 };
function Mini({ title, unit, data, keyName, rule, ruleLabel, marks, color }: { title: string; unit: string; data: HistPoint[]; keyName: keyof HistPoint; rule?: number; ruleLabel?: string; marks: { ts: number; n: number }[]; color: string }) {
  const last = data.length ? data[data.length - 1][keyName] : null;
  return (
    <div className="scale-chart">
      <div className="row-s small"><span className="muted">{title}</span><b className="num">{last == null ? "-" : fmt(last as number, keyName === "ttft" ? 2 : 0)}<small> {unit}</small></b></div>
      <div className="scale-plot">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 4, right: 6, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
            <XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} hide />
            <YAxis tick={ax} width={34} domain={[0, "auto"]} />
            {rule != null && <ReferenceLine y={rule} stroke="var(--danger)" strokeDasharray="4 3" label={{ value: ruleLabel, fill: "var(--danger)", fontSize: 10, position: "insideTopRight" }} />}
            {marks.filter((m) => data.length && m.ts >= data[0].t).map((m) => <ReferenceLine key={m.ts} x={m.ts} stroke="var(--foreground)" strokeDasharray="2 3" label={{ value: `${m.n}`, fill: "var(--foreground)", fontSize: 10, position: "insideTop" }} />)}
            <Line type="stepAfter" dataKey={keyName as string} stroke={color} strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function Scale() {
  const { world, hist, scaleMarks, setScale } = useStore();
  const n = world.data?.n_active ?? 16;
  const cur = [8, 16, 32].includes(n) ? String(n) : "";
  return (
    <Panel title="Scale the town" sub="Change how many agents are awake and watch what the one GPU does"
      right={<SegmentedControl label="Number of live NPCs" value={cur} onValueChange={(v) => void setScale(Number(v))} options={[{ value: "8", label: "8 agents" }, { value: "16", label: "16 agents" }, { value: "32", label: "32 agents" }]} />}>
      <p className="small muted scale-note">More agents means more total throughput, while each agent still gets at least 50 tokens a second. The dashed lines mark the moments you changed the scale. Thirty-two is the most this setup holds at that speed, and it returns to 16 after ten idle minutes.</p>
      <div className="scale-grid">
        <Mini title="Awake agents" unit="" data={hist} keyName="awake" marks={scaleMarks} color="var(--series-4)" />
        <Mini title="Total output" unit="tok/s" data={hist} keyName="gen" marks={scaleMarks} color="var(--series-1)" />
        <Mini title="Per agent while generating" unit="tok/s" data={hist} keyName="decode" rule={50} ruleLabel="50" marks={scaleMarks} color="var(--series-2)" />
        <Mini title="First token, p95" unit="s" data={hist} keyName="ttft" rule={3} ruleLabel="3 s" marks={scaleMarks} color="var(--series-3)" />
        <Mini title="GPU busy" unit="%" data={hist} keyName="gpu" marks={scaleMarks} color="var(--series-4)" />
      </div>
    </Panel>
  );
}
