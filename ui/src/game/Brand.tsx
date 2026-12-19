/** Partner logos on every screen: vLLM-SR top-left, AMD top-right (small, on a dark rounded backdrop so they read on a bright sky). Assets: ui/public/assets/brand. */
import "./notebook.css";

export function Brand() {
  return (
    <>
      <div className="g-brand l" aria-label="vLLM Semantic Router"><img src="/assets/brand/vllm-sr-logo-white.png" alt="vLLM Semantic Router" draggable={false} /></div>
      <div className="g-brand r" aria-label="AMD"><img src="/assets/brand/amd-logo-white.svg" alt="AMD" draggable={false} /></div>
    </>
  );
}
