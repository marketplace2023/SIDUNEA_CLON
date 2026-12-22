// Isometric projection of a stack of standard shipping containers.
function Container({
  x,
  y,
  tone,
}: {
  x: number;
  y: number;
  tone: "aqua" | "blue" | "sand";
}) {
  const [roof, side, end] = {
    aqua: ["#8cf4dc", "#20baa9", "#087b7c"],
    blue: ["#93c6ef", "#3b82bb", "#205688"],
    sand: ["#ffe5ae", "#ecad53", "#b66d36"],
  }[tone];
  return (
    <g
      transform={`translate(${x} ${y})`}
      stroke="#09293f"
      strokeWidth=".9"
      strokeLinejoin="round"
    >
      <path d="M0 0 110 -55 165 -27.5 55 27.5Z" fill={roof} />
      <path d="M0 0 55 27.5 55 81 0 53.5Z" fill={end} />
      <path d="M55 27.5 165 -27.5 165 26 55 81Z" fill={side} />
      <g transform="matrix(1 -.5 0 1 55 27.5)">
        {Array.from({ length: 18 }, (_, i) => (
          <path
            key={i}
            transform={`translate(${5 + i * 5.8} 4)`}
            d="M0 0V45H2.6V0Z"
            fill={end}
            stroke={roof}
            strokeWidth=".55"
            opacity=".8"
          />
        ))}
        <path d="M2 2H108V51H2Z" fill="none" stroke={roof} strokeWidth="1.25" />
        <path d="M12 9H45V22H12Z" fill={side} stroke="none" />
        <text
          x="16"
          y="19"
          fill="white"
          fontWeight="700"
          fontSize="11"
          stroke="none"
        >
          AGD
        </text>
      </g>
      <g transform="skewY(26.565)">
        <path
          d="M3 3H52V50H3ZM27.5 3V50M4 23H51M4 32H51"
          fill="none"
          stroke={side}
          strokeWidth="2"
        />
        {[8, 21, 34, 47].map((n) => (
          <path key={n} d={`M${n} 3v47`} stroke={roof} strokeWidth="1.6" />
        ))}
      </g>
    </g>
  );
}
export function CargoArt() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 360 290"
      className="pointer-events-none absolute right-0 bottom-0 h-full w-[52%] opacity-35 sm:opacity-100"
      preserveAspectRatio="xMaxYMid meet"
    >
      <g stroke="#70ead6" opacity=".23" fill="none">
        {Array.from({ length: 16 }, (_, i) => (
          <path
            key={i}
            d={`M0 ${i * 22 - 130}l360 180M0 ${i * 22 + 50}l360 -180`}
          />
        ))}
      </g>
      <path d="M28 185 187 105 341 182 180 264Z" fill="#061927" opacity=".56" />
      <g fill="none" stroke="#65e6cc">
        <path
          strokeDasharray="4 5"
          d="M8 222 65 193 180 251 346 168 307 148 341 131"
        />
        <circle cx="341" cy="131" r="4" />
        <circle cx="341" cy="131" r="9" opacity=".45" />
      </g>
      <Container x={61} y={144} tone="blue" />
      <Container x={119} y={173} tone="sand" />
      <Container x={61} y={89} tone="aqua" />
    </svg>
  );
}
