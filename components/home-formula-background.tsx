import "./home-formula-background.css";

// Decorative identities, not generated answers. Keep the mathematical conditions
// in the text where an identity depends on them.
const formulas = [
  "exp(iπ) + 1 = 0",
  "limₓ→₀ sin(x)/x = 1",
  "∫ₐᵇ f′(x) dx = f(b) − f(a)",
  "det(AB) = det(A) det(B)",
  "P(A ∩ B) = P(A|B) P(B),  P(B) > 0",
  "∇f = (∂f/∂x, ∂f/∂y, ∂f/∂z)",
  "A = QΛQᵀ,  A = Aᵀ, QᵀQ = I",
  "Var(X) = E(X²) − [E(X)]²",
  "∭Ω 1 dV = Vol(Ω)",
  "dim(ker A) + rank(A) = n,  A ∈ ℝᵐˣⁿ",
  "P(A|B) = P(B|A) P(A)/P(B),  P(A), P(B) > 0",
  "eˣ = 1 + x + x²/2! + x³/3! + ⋯",
];

const spacer = "\u2003\u2003\u2003\u2003\u2003";
const offsets = ["-2%", "5%", "1%", "7%", "-1%", "4%", "2%", "6%", "-2%", "3%", "5%", "0%"];

// Twelve gentle left-to-right mathematical contour streams so every identity stays
// upright, naturally spaced, and calm around the centered hero.
const streams = formulas.map((_, index) => {
  const baseY = 76 + index * 86;
  const phase = index * 0.58;
  const y0 = Math.round(baseY + Math.sin(phase) * 18);
  const y1 = Math.round(baseY + Math.sin(phase + 1.5) * 28);
  const y2 = Math.round(baseY + Math.sin(phase + 3.0) * 28);
  const y3 = Math.round(baseY + Math.sin(phase + 4.5) * 18);
  const items = Array.from({ length: 7 }, (__, step) => formulas[(index * 2 + step * 5) % formulas.length]);
  return {
    index,
    accent: index === 2 || index === 8,
    startOffset: offsets[index],
    path: `M -140 ${y0} C 420 ${y1}, 1380 ${y2}, 1940 ${y3}`,
    guidePath: `M -140 ${y0 + 10} C 420 ${y1 + 10}, 1380 ${y2 + 10}, 1940 ${y3 + 10}`,
    text: items.join(spacer),
  };
});

export function HomeFormulaBackground() {
  return (
    <div className="home-formula-background" aria-hidden="true">
      <svg
        className="home-formula-field home-formula-streams"
        viewBox="0 0 1800 1080"
        preserveAspectRatio="xMidYMid slice"
        focusable="false"
      >
        <defs>
          {streams.map(({ index, path }) => (
            <path key={index} id={`home-formula-stream-${index}`} d={path} />
          ))}
        </defs>
        {streams.map(({ index, accent, startOffset, guidePath, text }) => (
          <g key={index} className={accent ? "formula-stream-accent" : undefined}>
            <path d={guidePath} className="formula-stream-guide" />
            <text xmlSpace="preserve">
              <textPath href={`#home-formula-stream-${index}`} startOffset={startOffset}>
                {text}
              </textPath>
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
