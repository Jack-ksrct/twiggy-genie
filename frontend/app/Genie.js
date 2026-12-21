export default function Genie({ size = 110 }) {
  const name = 'g' + size
  return (
    <svg width={size} height={size} viewBox="0 0 128 128" aria-hidden="true">
      <defs>
        <linearGradient id={name} x1="0" y1="0" x2=".65" y2="1">
          <stop stopColor="#caa4ff" />
          <stop offset=".48" stopColor="#9455ff" />
          <stop offset="1" stopColor="#5c2ad3" />
        </linearGradient>
        <linearGradient id={name + 'f'} x2=".2" y2="1">
          <stop stopColor="white" />
          <stop offset="1" stopColor="#eee6ff" />
        </linearGradient>
      </defs>
      <ellipse cx="63" cy="118" rx="24" ry="3.5" fill="#e7dcfc" />
      <g transform="rotate(-7 64 65)">
        <path
          d="M26 64Q23 39 49 32Q90 17 102 56Q111 91 74 99Q58 103 73 111Q40 115 35 88Z"
          fill={'url(#' + name + ')'}
        />
        <rect
          x="31"
          y="47"
          width="67"
          height="44"
          rx="22"
          fill={'url(#' + name + 'f)'}
        />
        <g fill="#32195c">
          <rect x="47" y="60" width="6.5" height="11" rx="4" />
          <rect x="76" y="60" width="6.5" height="11" rx="4" />
        </g>
        <path
          d="M59 72q6 8 12 0"
          stroke="#32195c"
          strokeWidth="3"
          fill="none"
          strokeLinecap="round"
        />
        <g fill="#ffbacc">
          <ellipse cx="44" cy="75" rx="5" ry="2.6" />
          <ellipse cx="86" cy="75" rx="5" ry="2.6" />
        </g>
        <path
          d="M26 61C11 42 31 19 61 23C88 12 114 42 102 61Q83 59 64 47Q48 58 26 61"
          fill={'url(#' + name + ')'}
        />
        <path
          d="M32 40Q53 17 86 35M34 52Q65 44 76 28"
          fill="none"
          stroke="#fff"
          opacity=".25"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <path fill="#ffcc52" d="M65 29l5 10 10 5-10 5-5 11-5-11-10-5 10-5z" />
      </g>
      <path
        fill="#ffb332"
        d="M15 25l3 9 8 3-8 3-3 9-3-9-8-3 8-3zm94 48 3 7 7 3-7 2-3 8-2-8-7-2 7-3z"
      />
      <path
        fill="#ae80ff"
        d="M105 9l3 10 10 3-10 3-3 10-3-10-10-3 10-3zM19 78l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"
      />
    </svg>
  )
}
