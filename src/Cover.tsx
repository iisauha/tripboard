// Drawn cover until trips can have their own photo.
export const Cover = () => (
  <svg className="cover" viewBox="0 0 400 300" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <defs>
      <linearGradient id="sky" x2="0" y2="1">
        <stop stopColor="#2f8f9d" /><stop offset=".55" stopColor="#8cc7bd" /><stop offset="1" stopColor="#ffd9a0" />
      </linearGradient>
    </defs>
    <path fill="url(#sky)" d="M0 0h400v300H0z" />
    <circle cx="292" cy="150" r="34" fill="#fff3d6" />
    <path fill="#5fa39d" d="M0 196l58-44 46 30 62-58 74 62 48-26 112 50v90H0z" />
    <path fill="#3c7f80" d="M0 226h34v-26h22v26h18v-44l14-16 14 16v44h30v-20h38v20h22v-58h10v-14h8v14h10v58h34v-30h30v30h24v-40l16-14 16 14v40h30v74H0z" />
    <path fill="#28605f" d="M0 246h400v54H0z" />
    <path fill="none" stroke="#3c7f80" strokeWidth="9" d="M-10 262a34 34 0 0 1 68 0 34 34 0 0 1 68 0 34 34 0 0 1 68 0 34 34 0 0 1 68 0 34 34 0 0 1 68 0 34 34 0 0 1 68 0 34 34 0 0 1 68 0" />
  </svg>
)
