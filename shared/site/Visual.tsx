import type { Theme } from "./model";
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
function Aurora() {
  return (
    <svg
      viewBox="0 0 1500 700"
      preserveAspectRatio="xMidYMid slice"
      className="silk"
      aria-hidden
    >
      <defs>
        <linearGradient id="flow" x1="0" x2="1" y1=".4" y2=".15">
          <stop stopColor="#5d33ed" stopOpacity=".03" />
          <stop offset=".34" stopColor="#635afd" />
          <stop offset=".53" stopColor="#b990ff" />
          <stop offset=".73" stopColor="#538fff" />
          <stop offset=".94" stopColor="#60ffe4" />
          <stop offset="1" stopColor="#63dffe" stopOpacity=".1" />
        </linearGradient>
        <linearGradient id="tail">
          <stop stopColor="#291056" stopOpacity="0" />
          <stop offset=".4" stopColor="#5943ff" />
          <stop offset=".66" stopColor="#d7a6ff" />
          <stop offset=".9" stopColor="#8552f5" />
          <stop offset="1" stopColor="#4631c9" />
        </linearGradient>
      </defs>
      {range(112).map((i) => (
        <circle
          key={i}
          cx={(i * 1297) % 1500}
          cy={(i * i * 317 + 199) % 680}
          r={i % 4 === 0 ? 1.3 : 0.7}
          fill="#c9ebff"
          opacity={0.15 + (i % 7) * 0.07}
        />
      ))}
      <g className="ribbons" fill="none">
        {range(83).map((i) => (
          <path
            key={i}
            stroke="url(#flow)"
            strokeWidth={i % 7 === 0 ? 1.6 : 1}
            opacity={0.12 + 0.7 * Math.sin((Math.PI * i) / 83) ** 3}
            d={`M-100 ${444 + i * 3} C170 ${205 + i * 5},420 ${750 - i * 2},810 ${469 + i * 1.3} S1240 ${-5 + i * 5},1630 ${255 - i * 4}`}
          />
        ))}
        {range(67).map((i) => (
          <path
            key={i}
            stroke="url(#tail)"
            opacity={0.11 + 0.68 * Math.cos(i * 0.02)}
            d={`M-100 ${370 + i * 5} C270 ${740 - i * 4},485 ${112 + i * 7},840 ${499 + i} S1300 ${775 - i * 7},1620 ${169 + i * 3}`}
          />
        ))}
      </g>
    </svg>
  );
}
function Landscape() {
  return (
    <svg viewBox="0 0 660 590" role="presentation" aria-hidden>
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor="#bde8ea" />
          <stop offset=".8" stopColor="#fff6df" />
        </linearGradient>
        <clipPath id="arch">
          <path d="M45 560V305A282 282 0 0 1 609 305V560Z" />
        </clipPath>
      </defs>
      <g clipPath="url(#arch)">
        <rect width="660" height="590" fill="url(#sky)" />
        <circle cx="408" cy="209" r="83" fill="#fff6cb" />
        <path
          fill="#a6d1cb"
          d="M0 281L145 199L198 251L245 229L337 316L511 229L665 306V595H0Z"
        />
        <path
          fill="#73b7b0"
          d="M0 410L89 318L169 286L340 392L549 288L660 241V590H0Z"
        />
        <path
          fill="#458982"
          d="M0 337Q155 254 316 413Q534 370 659 281V590H0Z"
        />
        <path fill="#b0ddd1" d="M45 405H609V570H45Z" />
        {range(60).map((i) => (
          <path
            key={i}
            stroke="#eaffdc"
            strokeWidth={(i % 3) + 1}
            d={`M${300 + ((i * 17) % 148)} ${410 + i * 2.5}h${20 + ((i * i) % 55)}`}
          />
        ))}
        <path
          fill="#165a57"
          d="M0 362Q130 389 325 568H0ZM660 351Q554 422 410 454T312 582H660Z"
        />
        {range(56).map((i) => {
          const x = i * 12;
          const y = x < 300 ? 372 + x * 0.6 : 535 - (x - 300) * 0.42;
          return (
            <path
              key={i}
              fill="#123f3c"
              transform={`translate(${x},${y + 42}) scale(${0.3 + ((i * 17) % 11) / 9})`}
              d="M0 -87L-12 -48H-6L-20 -22H-10L-25 0 H25L10 -22H20L6 -48H12Z"
            />
          );
        })}
        <path d="M0 420L265 580H0ZM660 412L330 580H660Z" fill="#123f3c" />
        <g stroke="#174244" strokeWidth="2.5" fill="none">
          {[0, 35, 86].map((x, i) => (
            <path
              key={i}
              transform={`translate(${230 + x},${130 + (i % 2) * 20})`}
              d="M0 0q8 0 13 7q5-7 13-7"
            />
          ))}
        </g>
      </g>
    </svg>
  );
}
function Network() {
  return (
    <svg viewBox="0 0 650 530" aria-hidden>
      <defs>
        <linearGradient id="tower" x2="1" y2=".25">
          <stop stopColor="#2d63d5" />
          <stop offset="1" stopColor="#122d64" />
        </linearGradient>
        <linearGradient id="roof" x2=".75" y2="1">
          <stop stopColor="#afeeff" />
          <stop offset="1" stopColor="#4886ff" />
        </linearGradient>
      </defs>
      <g fill="none" stroke="#6398cd" opacity=".38">
        {range(12).map((i) => (
          <path
            key={i}
            d={`M${5 + i * 31} ${314 - i * 16}l303 154M${625 - i * 31} ${314 - i * 16}l-303 154`}
          />
        ))}
      </g>
      <g stroke="#59d5f5" fill="none" strokeWidth={3} strokeDasharray="6 5">
        <path d="M134 294L301 203L513 303L316 411Z M301 203V411" />
      </g>
      {[
        [303, 218, 7],
        [125, 301, 3],
        [508, 307, 4],
        [316, 402, 2],
      ].map(([x, y, h]) => (
        <g key={x} transform={`translate(${x} ${y})`}>
          {range(h).map((i) => (
            <g
              key={i}
              transform={`translate(0 ${-i * 22})`}
              stroke="#93ceff"
              strokeWidth=".85"
            >
              <path fill="url(#tower)" d="M-88 0V18L0 62L88 18V0Z" />
              <path fill="url(#roof)" d="M0 -44L88 0L0 44L-88 0Z" />
              <path
                d="M0 44V62M-72 16L-50 27"
                stroke="#63ffeb"
                strokeWidth="2"
              />
            </g>
          ))}
          <circle cy={-h * 22 + 22} r="10" fill="white" />
          <circle cy={-h * 22 + 22} r="22" fill="none" stroke="#fff" />
        </g>
      ))}
    </svg>
  );
}
export function Visual({ theme }: { theme: Theme }) {
  return theme === "aurora" ? (
    <Aurora />
  ) : theme === "minimal" ? (
    <Landscape />
  ) : (
    <Network />
  );
}
export function Atlas() {
  const land = [
    [
      [7, 15],
      [19, 9],
      [31, 11],
      [33, 19],
      [21, 30],
      [23, 39],
      [13, 31],
    ],
    [
      [26, 38],
      [38, 44],
      [33, 56],
      [28, 62],
      [23, 46],
    ],
    [
      [43, 27],
      [49, 24],
      [58, 31],
      [53, 49],
      [48, 44],
    ],
    [
      [42, 21],
      [47, 10],
      [76, 7],
      [92, 13],
      [88, 25],
      [81, 33],
      [73, 38],
      [69, 29],
      [64, 35],
      [57, 24],
      [48, 25],
    ],
    [
      [78, 44],
      [89, 41],
      [93, 51],
      [82, 52],
    ],
    [
      [32, 6],
      [42, 4],
      [36, 12],
    ],
  ];
  const dots = [];
  for (let y = 4; y < 64; y += 1.6)
    for (let x = 5; x < 95; x += 1.6)
      for (const polygon of land) {
        let inside = false;
        polygon.forEach(([a, b], i) => {
          const [c, d] = polygon[(i + 1) % polygon.length];
          if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a)
            inside = !inside;
        });
        if (inside)
          dots.push(<circle key={dots.length} cx={x} cy={y} r=".56" />);
      }
  return (
    <svg aria-hidden className="atlas" viewBox="0 0 100 66" fill="currentColor">
      {dots}
    </svg>
  );
}
