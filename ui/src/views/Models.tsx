import type { ReactNode } from "react";
import { Bot, Brain, Cpu, GitBranch, ShieldCheck } from "lucide-react";
import { fmt } from "../api";
import type { J } from "../api";
import { useStore } from "../store";
import { DECISION_COLOR, Panel } from "../ui";

/* Static specs were read from deploy/*.sh, router/config.yaml, the Hugging Face configs and amd-smi on 2026-12-11.
   Live values come from telemetry. Memory sizes for the two GPU models are the measured process sizes. */
const QWEN_GB = 133.3, PICO_GB = 9.4, GUARD_GB = 1.5;

function Big({ v, l }: { v: string; l: string }) { return <div className="mc-big"><b className="num">{v}</b><span className="muted small">{l}</span></div>; }

function ModelCard({ icon, name, role, bigs, chip, tone, children }: { icon: ReactNode; name: string; role: string; bigs: [string, string][]; chip: string; tone: string; children: ReactNode }) {
  return (
    <article className="mcard" style={{ ["--c" as string]: tone }}>
      <header><span className="mc-icon" aria-hidden="true">{icon}</span><div className="grow"><h3>{name}</h3><p className="muted small">{role}</p></div><span className="mc-chip num">{chip}</span></header>
      <div className="mc-bigs">{bigs.map(([v, l]) => <Big key={l} v={v} l={l} />)}</div>
      <details className="mc-more"><summary className="small muted">Details</summary><div className="small">{children}</div></details>
    </article>
  );
}

function MemBar({ segs, total, unit }: { segs: { label: string; gb: number; color: string }[]; total: number; unit: string }) {
  return (
    <div className="membar" role="img" aria-label={segs.map((s) => `${s.label} ${fmt(s.gb, 0)} ${unit}`).join(", ")}>
      <div className="membar-track">{segs.map((s) => <i key={s.label} style={{ width: `${Math.max(0, Math.min(100, (s.gb / total) * 100))}%`, background: s.color }} title={`${s.label}: ${fmt(s.gb, 1)} ${unit}`} />)}</div>
      <div className="membar-leg small">{segs.map((s) => <span key={s.label}><i style={{ background: s.color }} />{s.label} <b className="num">{fmt(s.gb, s.gb < 10 ? 1 : 0)}</b></span>)}</div>
    </div>
  );
}

/** a node of the pipeline that lights up when its key changes (a new live event) */
function Node({ title, sub, pulse, children, accent }: { title: string; sub: string; pulse: number | string | undefined; children?: ReactNode; accent?: string }) {
  return (
    <div className="pnode" style={{ ["--c" as string]: accent ?? "var(--accent)" }}>
      <span key={String(pulse)} className="pnode-glow" aria-hidden="true" />
      <b>{title}</b><span className="muted small">{sub}</span>{children}
    </div>
  );
}

export function Models() {
  const { overview: o, routerConfig, routing, reqs, decs, world, capacity } = useStore();
  const gpu = o?.gpu ?? {}, ram = o?.ram ?? {}, q = o?.servers?.qwen4 ?? {}, d3 = o?.d3 ?? {};
  const awake = world.data?.n_active ?? 0;
  const otherGpu = Math.max(0, (gpu.vram_used_gb ?? 0) - QWEN_GB - PICO_GB);
  const freeGpu = Math.max(0, (gpu.vram_total_gb ?? 192) - (gpu.vram_used_gb ?? 0));
  const kv = q.offload?.cpu_cache_gb ?? 64;
  const rates = Object.values<number>(o?.router?.decisions_per_s ?? {}).reduce((a, b) => a + b, 0);

  const npc: J = routerConfig.data?.recipes?.find((r: J) => r.name === "town-npc");
  const decisions: J[] = [...(npc?.decisions ?? [])].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  const by: Record<string, number> = routing.data?.by_decision ?? {};
  const total = decisions.reduce((a, d) => a + (by[d.name] ?? 0), 0);
  const lastReq = reqs.length ? reqs[reqs.length - 1] : null;
  const lastGuard = [...decs].reverse().find((d) => d.model === "town/guard");
  const lastJudge = [...decs].reverse().find((d) => d.model === "town/judge");
  const lastDec = decisions.find((d) => d.name === lastReq?.decision);

  return (
    <div className="page">
      <p className="lede">One MI300X runs the big model and a tiny decision model; the router and the guard run on the CPU.</p>

      <div className="stack">
        <section className="blk gpu" aria-label="GPU">
          <header><b>AMD MI300X</b><span className="muted small num">{fmt(gpu.vram_used_gb, 0)} of {fmt(gpu.vram_total_gb, 0)} GB in use</span></header>
          <MemBar total={gpu.vram_total_gb ?? 192} unit="GB" segs={[{ label: "Qwen4 + KV cache", gb: QWEN_GB, color: "var(--series-1)" }, { label: "D3 model", gb: PICO_GB, color: "var(--series-2)" }, { label: "Other", gb: otherGpu, color: "var(--text-muted)" }, { label: "Free", gb: freeGpu, color: "var(--surface-muted)" }]} />
          <div className="cards">
            <ModelCard icon={<Brain size={20} strokeWidth={1.75} />} name="Qwen4-35B-A3B" role="Writes every line" tone="var(--series-1)" chip={`${fmt(q.w60?.output_tps ?? q.gen_tps, 0)} tok/s out (server, 60 s)`}
              bigs={[["35B · 3B", "total · active"], ["FP8", "weights"], ["133 GB", "VRAM"]]}>
              <ul><li>256 experts, 8 routed plus 1 shared per token.</li><li>FP8 in 128x128 blocks; embeddings stay bf16.</li><li>MTP speculative decoding, 3 draft tokens.</li><li>131,072 token context, up to 64 sequences.</li><li>vLLM ROCm nightly c0e3533, 0.68 of 192 GB plus KV cache.</li></ul>
            </ModelCard>
            <ModelCard icon={<Cpu size={20} strokeWidth={1.75} />} name="Vela pico 150M" role="Decides how to think" tone="var(--series-2)" chip={`${fmt(d3.gpu?.ms_p50, 0)} ms per decision`}
              bigs={[["153M", "parameters"], ["FP32", "weights"], ["9.4 GB", "VRAM"]]}>
              <ul><li>vllm-sr/vela3.1-pico-150m, container fleet-pico.</li><li>Weights are 0.6 GB; the rest is the PyTorch allocator.</li><li>Answers the turn and hard signals and the town-judge checks.</li></ul>
            </ModelCard>
          </div>
        </section>

        <section className="blk cpu" aria-label="CPU and RAM">
          <header><b>CPU and RAM</b><span className="muted small num">{fmt(ram.used_gb, 0)} of {fmt(ram.total_gb, 0)} GB in use</span></header>
          <MemBar total={ram.total_gb ?? 236} unit="GB" segs={[{ label: "KV offload", gb: kv, color: "var(--series-3)" }, { label: "Guard", gb: GUARD_GB, color: "var(--series-4)" }, { label: "Everything else", gb: Math.max(0, (ram.used_gb ?? 0) - kv - GUARD_GB), color: "var(--text-muted)" }, { label: "Free", gb: Math.max(0, (ram.total_gb ?? 236) - (ram.used_gb ?? 0)), color: "var(--surface-muted)" }]} />
          <div className="cards">
            <ModelCard icon={<ShieldCheck size={20} strokeWidth={1.75} />} name="Vela guard" role="Screens visitors" tone="var(--series-4)" chip={`${fmt(d3.cpu_guard?.ms_p50, 0)} ms per message`}
              bigs={[["380M", "parameters"], ["FP32", "weights"], ["1.5 GB", "RAM"]]}>
              <ul><li>vllm-sr/vela3.1-fast in the router's model runtime, on CPU.</li><li>Base encoder plus small task adapters.</li><li>Checks for attack, abuse and off-world lines.</li></ul>
            </ModelCard>
            <ModelCard icon={<GitBranch size={20} strokeWidth={1.75} />} name="vLLM Semantic Router" role="Routes every turn" tone="var(--series-3)" chip={`${fmt(rates, 1)} decisions/s`}
              bigs={[["v0.5", "release"], [String(routerConfig.data?.recipes?.length ?? 3), "recipes"], [":15899", "listener"]]}>
              <ul><li>Stack "escape": router, dashboard, Redis, Prometheus, Grafana.</li><li>Recipes town-npc, town-judge and town-guard.</li></ul>
            </ModelCard>
            <ModelCard icon={<Bot size={20} strokeWidth={1.75} />} name="Hermes agents" role="Runs the townsfolk" tone="var(--series-2)" chip={`${awake} awake`}
              bigs={[["v1.0.0", "release"], [`max ${capacity.data?.max_active ?? "-"}`, "awake"], ["8k", "token sessions"]]}>
              <ul><li>NPC gateway on :8695, visitor gateway on :8696.</li><li>A session rotates after about 8,000 prompt tokens, with a recap from the town log.</li></ul>
            </ModelCard>
          </div>
        </section>
      </div>

      <Panel title="How a turn is routed" sub="The path lights up as live requests arrive">
        <div className="pipe">
          <div className="lane">
            <span className="lane-l muted small">NPC turn</span>
            <Node title="Turn" sub="Hermes agent" pulse={lastReq?.id} accent="var(--foreground)" />
            <span className="parrow" aria-hidden="true">{"→"}</span>
            <Node title="Signals" sub="D3 on GPU" pulse={lastJudge?.id ?? lastReq?.id} accent="var(--series-2)"><span className="chip plain num">{fmt(d3.gpu?.ms_p50, 0)} ms</span></Node>
            <span className="parrow" aria-hidden="true">{"→"}</span>
            <div className="pnode decs">
              <b>Decision</b>
              <div className="pills">
                {decisions.map((d) => {
                  const n = by[d.name] ?? 0, hot = lastReq?.decision === d.name;
                  return <span key={d.name + (hot ? lastReq?.id : "")} className={`dpill ${hot ? "hot" : ""}`} style={{ ["--c" as string]: DECISION_COLOR[d.name] ?? "var(--text-muted)" }}><i />{d.name}<small className="num">{total ? `${Math.round((n / total) * 100)}%` : ""}</small></span>;
                })}
              </div>
            </div>
            <span className="parrow" aria-hidden="true">{"→"}</span>
            <Node title="Qwen4" sub="on GPU" pulse={lastReq?.id} accent="var(--series-1)">
              <span className="pills"><span className={`chip plain ${lastDec?.thinking ? "on" : ""}`}>thinking on</span><span className={`chip plain ${lastDec && !lastDec.thinking ? "on" : ""}`}>off</span></span>
            </Node>
          </div>
          <div className="lane">
            <span className="lane-l muted small">Visitor line</span>
            <Node title="Message" sub="you, in chat" pulse={lastGuard?.id} accent="var(--foreground)" />
            <span className="parrow" aria-hidden="true">{"→"}</span>
            <Node title="Guard" sub="Vela on CPU" pulse={lastGuard?.id} accent="var(--series-4)"><span className="chip plain num">{fmt(d3.cpu_guard?.ms_p50, 0)} ms</span></Node>
            <span className="parrow" aria-hidden="true">{"→"}</span>
            <span className="muted small">then the same path as an NPC turn</span>
          </div>
        </div>
        <div className="dshare">
          {decisions.map((d) => {
            const n = by[d.name] ?? 0;
            return <div key={d.name} className="dshare-i"><span className="chip" style={{ ["--c" as string]: DECISION_COLOR[d.name] ?? "var(--text-muted)" }}>{d.name}</span><div className="bar"><i style={{ width: `${total ? (n / total) * 100 : 0}%`, background: DECISION_COLOR[d.name] }} /></div><span className="small num">{fmt(n, 0)} <span className="muted">· thinking {d.thinking ? "on" : "off"}</span></span></div>;
          })}
          <p className="small muted">Last 5 minutes. Think and director turns use thinking mode.</p>
        </div>
      </Panel>
    </div>
  );
}
