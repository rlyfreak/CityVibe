/* Собственный нейтральный плейсхолдер (§23): меловые слои + глиф категории.
   Палитра бренд-бука: кремовый фон, синий маршрут, розовое солнце. */
import { catMeta } from "../lib";
import { Icon } from "./icons";

const hash = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
};

export function PlaceArt({
  category,
  slug,
  label,
}: {
  category: string;
  slug: string;
  label?: string;
}) {
  const meta = catMeta(category);
  const h = hash(slug);
  const sunX = 60 + (h % 320);
  const hill = 150 + (h % 40);
  const gid = `sky-${slug}`;
  return (
    <svg
      viewBox="0 0 480 300"
      role="img"
      aria-label={label ?? "Иллюстрация категории"}
      style={{ width: "100%", height: "auto", display: "block" }}
    >
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={meta.hue} stopOpacity=".2" />
          <stop offset="1" stopColor="#e7e1d1" stopOpacity=".9" />
        </linearGradient>
      </defs>
      <rect width="480" height="300" fill={`url(#${gid})`} />
      <circle cx={sunX} cy="70" r="26" fill="#df8aa7" opacity=".55" />
      <path
        d={`M0 ${hill + 30} Q 120 ${hill - 30} 240 ${hill + 10} T 480 ${hill} V300 H0 Z`}
        fill={meta.hue}
        opacity=".16"
      />
      <path
        d={`M0 ${hill + 70} Q 160 ${hill + 20} 320 ${hill + 60} T 480 ${hill + 50} V300 H0 Z`}
        fill="#ffffff"
        opacity=".85"
      />
      <path
        d={`M0 ${hill + 110} Q 200 ${hill + 70} 480 ${hill + 100} V300 H0 Z`}
        fill="#f2eee2"
      />
      <path
        d={`M40 ${hill + 95} C 140 ${hill + 55}, 260 ${hill + 115}, 420 ${hill + 70}`}
        fill="none"
        stroke="#2f4a91"
        strokeWidth="3"
        strokeDasharray="2 10"
        strokeLinecap="round"
        opacity=".7"
      />
      <g transform={`translate(408 ${hill + 52})`}>
        <path
          d="M12 26S2 17 2 10a10 10 0 0 1 20 0c0 7-10 16-10 16z"
          fill="#2f4a91"
        />
        <circle cx="12" cy="10" r="4" fill="#f2eee2" />
      </g>
      <svg
        x="196"
        y="86"
        width="88"
        height="88"
        viewBox="0 0 24 24"
        fill="none"
        stroke={meta.deep}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity=".92"
      >
        <Icon name={meta.icon} size={24} />
      </svg>
      {[0, 1, 2, 3, 4].map((i) => (
        <circle
          key={i}
          cx={((h >> (i * 3)) % 460) + 10}
          cy={230 + ((h >> i) % 50)}
          r="2"
          fill="#df8aa7"
          opacity=".5"
        />
      ))}
    </svg>
  );
}
