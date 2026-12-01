import "./home-formula-background.css";

// Decorative identities, not generated answers. Keep the mathematical conditions
// in the text where an identity depends on them.
const formulas = [
  "exp(iπ) + 1 = 0",
  "limₓ→₀ sin(x)/x = 1",
  "∫ₐᵇ f′(x) dx = f(b) − f(a)",
  "det(AB) = det(A) det(B)",
  "P(A ∩ B) = P(A|B) P(B)   P(B) > 0",
  "∇f = (∂f/∂x, ∂f/∂y, ∂f/∂z)",
  "A = QΛQᵀ   A = Aᵀ, QᵀQ = I",
  "Var(X) = E(X²) − [E(X)]²",
  "∭Ω 1 dV = Vol(Ω)",
  "dim(ker A) + rank(A) = n   A ∈ ℝᵐˣⁿ",
  "P(A|B) = P(B|A) P(A)/P(B)   P(A), P(B) > 0",
  "eˣ = 1 + x + x²/2! + x³/3! + ⋯",
];

const rings = formulas.map((formula, index) => {
  const radius = 106 + index * 48;
  const circumference = 2 * Math.PI * radius;
  const count = Math.max(1, Math.round(circumference / ((formula.length + 5) * 8.6)));
  return {
    index,
    radius,
    circumference,
    text: `${Array(count).fill(formula).join("   ·   ")}   ·   `,
  };
});

export function HomeFormulaBackground() {
  return (
    <div className="home-formula-background" aria-hidden="true">
      <svg className="home-formula-field home-formula-vortex" viewBox="0 0 1400 1400" focusable="false">
        <defs>
          {rings.map(({ index, radius: r }) => (
            <path key={index} id={`home-formula-ring-${index}`} d={`M ${700 - r},700 a ${r},${r} 0 1,1 ${r * 2},0 a ${r},${r} 0 1,1 ${-r * 2},0`} />
          ))}
        </defs>
        {rings.map(({ index, radius, circumference, text }) => (
          <g key={index} className={index % 4 === 2 ? "formula-ring-accent" : undefined}>
            <circle cx="700" cy="700" r={radius + 17} className="formula-orbit-guide" />
            <g transform={`rotate(${index * 31} 700 700)`}>
              <text textLength={circumference - 20} lengthAdjust="spacing" xmlSpace="preserve">
                <textPath href={`#home-formula-ring-${index}`}>{text}</textPath>
              </text>
            </g>
          </g>
        ))}
      </svg>
    </div>
  );
}
