import {
  Activity,
  Cpu,
  Network,
  Orbit,
  Radar,
  Radio,
  ShieldAlert,
  Sparkles,
  Waves,
} from 'lucide-react';
import type {BackdropScene} from '../types/firmware';

interface FirmwareEmblemProps {
  scene: BackdropScene;
  accent: string;
  size?: 'sm' | 'md' | 'lg';
}

export function FirmwareEmblem({scene, accent, size = 'md'}: FirmwareEmblemProps) {
  const iconClass = size === 'lg' ? 'h-8 w-8' : size === 'sm' ? 'h-4 w-4' : 'h-5 w-5';
  const boxClass =
    size === 'lg' ? 'h-14 w-14 rounded-lg' : size === 'sm' ? 'h-8 w-8 rounded-md' : 'h-10 w-10 rounded-md';

  const Icon = (() => {
    switch (scene) {
      case 'space':
        return Orbit;
      case 'radar':
        return Radar;
      case 'bruce':
        return ShieldAlert;
      case 'radio':
        return Radio;
      case 'voice':
        return Waves;
      case 'mesh':
        return Network;
      case 'marauder':
        return Sparkles;
      case 'csi':
        return Activity;
      case 'silicon':
      default:
        return Cpu;
    }
  })();

  return (
    <div
      className={`flex shrink-0 items-center justify-center border ${boxClass}`}
      style={{
        borderColor: `${accent}55`,
        backgroundColor: `${accent}18`,
        color: accent,
      }}
    >
      <Icon className={iconClass} aria-hidden="true" />
    </div>
  );
}

/**
 * High-craft bespoke SVG card artwork for catalog entries beyond the 6-image batch cap
 * (Meshtastic LoRa Mesh & Custom BIN Silicon Bench).
 */
export function FirmwareCardArt({scene, accent}: {scene: BackdropScene; accent: string}) {
  if (scene === 'mesh') {
    return (
      <svg viewBox="0 0 640 360" className="h-full w-full" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id="meshGlow" cx="65%" cy="45%" r="60%">
            <stop offset="0%" stopColor={accent} stopOpacity="0.28" />
            <stop offset="100%" stopColor="#050d09" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="640" height="360" fill="#06120c" />
        <rect width="640" height="360" fill="url(#meshGlow)" />
        {/* Topographic contour curves */}
        <g fill="none" stroke={accent} strokeOpacity="0.16" strokeWidth="1.2">
          <ellipse cx="420" cy="180" rx="220" ry="125" />
          <ellipse cx="420" cy="180" rx="165" ry="92" />
          <ellipse cx="420" cy="180" rx="110" ry="60" />
          <ellipse cx="420" cy="180" rx="56" ry="30" />
        </g>
        {/* Mesh relay links */}
        <g stroke={accent} strokeOpacity="0.58" strokeWidth="1.6" strokeDasharray="5 5">
          <line x1="120" y1="250" x2="260" y2="140" />
          <line x1="260" y1="140" x2="420" y2="180" />
          <line x1="420" y1="180" x2="540" y2="105" />
          <line x1="260" y1="140" x2="355" y2="270" />
          <line x1="420" y1="180" x2="355" y2="270" />
          <line x1="420" y1="180" x2="515" y2="255" />
        </g>
        {/* Nodes */}
        {[
          [120, 250, 6],
          [260, 140, 8],
          [420, 180, 11],
          [540, 105, 6],
          [355, 270, 7],
          [515, 255, 6],
        ].map(([cx, cy, r], i) => (
          <g key={i}>
            <circle cx={cx} cy={cy} r={r + 10} fill={accent} fillOpacity="0.14" />
            <circle cx={cx} cy={cy} r={r} fill={accent} />
            <circle cx={cx} cy={cy} r={r * 0.42} fill="#06120c" />
          </g>
        ))}
      </svg>
    );
  }

  if (scene === 'csi') {
    return (
      <svg viewBox="0 0 640 360" className="h-full w-full" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id="csiGlow" cx="56%" cy="48%" r="58%">
            <stop offset="0%" stopColor={accent} stopOpacity="0.34" />
            <stop offset="100%" stopColor="#060412" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="640" height="360" fill="#060412" />
        <rect width="640" height="360" fill="url(#csiGlow)" />
        {/* Perspective spatial floor grid */}
        <g stroke={accent} strokeOpacity="0.14" strokeWidth="1">
          <line x1="60" y1="300" x2="580" y2="300" />
          <line x1="110" y1="265" x2="530" y2="265" />
          <line x1="160" y1="236" x2="480" y2="236" />
          <line x1="180" y1="236" x2="90" y2="320" />
          <line x1="270" y1="236" x2="230" y2="320" />
          <line x1="370" y1="236" x2="410" y2="320" />
          <line x1="460" y1="236" x2="550" y2="320" />
        </g>
        {/* Wi-Fi CSI subcarrier waves */}
        <g fill="none" stroke={accent} strokeOpacity="0.45" strokeWidth="1.8">
          <path d="M 40 165 Q 110 95, 180 165 T 320 165 T 460 165 T 600 165" />
          <path d="M 40 185 Q 110 130, 180 185 T 320 185 T 460 185 T 600 185" strokeOpacity="0.32" />
          <path d="M 40 205 Q 110 245, 180 205 T 320 205 T 460 205 T 600 205" strokeOpacity="0.22" />
        </g>
        {/* DensePose skeleton wireframe silhouette */}
        <g stroke="#e9d5ff" strokeWidth="2.4" strokeLinecap="round" fill="none">
          <circle cx="320" cy="86" r="14" stroke={accent} strokeWidth="2.5" />
          <line x1="320" y1="100" x2="320" y2="178" />
          <line x1="320" y1="118" x2="274" y2="148" />
          <line x1="274" y1="148" x2="254" y2="192" />
          <line x1="320" y1="118" x2="368" y2="142" />
          <line x1="368" y1="142" x2="394" y2="108" />
          <line x1="320" y1="178" x2="288" y2="232" />
          <line x1="288" y1="232" x2="278" y2="284" />
          <line x1="320" y1="178" x2="352" y2="230" />
          <line x1="352" y1="230" x2="362" y2="284" />
        </g>
        {/* Keypoint joint nodes */}
        {[
          [320, 118], [274, 148], [254, 192], [368, 142], [394, 108],
          [320, 178], [288, 232], [278, 284], [352, 230], [362, 284],
        ].map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="4.2" fill={accent} />
        ))}
        {/* TX/RX Node indicators */}
        <circle cx="110" cy="180" r="6" fill="#c4b5fd" />
        <circle cx="110" cy="180" r="16" fill="none" stroke={accent} strokeOpacity="0.4" strokeWidth="1.5" />
        <circle cx="530" cy="180" r="6" fill="#c4b5fd" />
        <circle cx="530" cy="180" r="16" fill="none" stroke={accent} strokeOpacity="0.4" strokeWidth="1.5" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 640 360" className="h-full w-full" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
      <defs>
        <radialGradient id="silGlow" cx="50%" cy="50%" r="55%">
          <stop offset="0%" stopColor={accent} stopOpacity="0.22" />
          <stop offset="100%" stopColor="#070a0f" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="640" height="360" fill="#090d14" />
      <rect width="640" height="360" fill="url(#silGlow)" />
      {/* PCB Trace Bus */}
      <g stroke={accent} strokeOpacity="0.28" strokeWidth="1.5" fill="none">
        {[90, 125, 160, 195, 230, 265].map((y, idx) => (
          <path
            key={idx}
            d={`M0 ${y} H${200 + (idx % 2) * 18} L${225 + (idx % 2) * 18} ${y + (idx < 3 ? -8 : 8)} H640`}
          />
        ))}
      </g>
      {/* Silicon QFN Package */}
      <rect x="242" y="102" width="156" height="156" rx="10" fill="#0e141f" stroke={accent} strokeOpacity="0.7" strokeWidth="2" />
      <rect x="266" y="126" width="108" height="108" rx="4" fill="#141c2b" stroke={accent} strokeOpacity="0.3" />
      <g fill={accent} fillOpacity="0.75">
        {Array.from({length: 8}, (_, i) => (
          <g key={i}>
            <rect x={256 + i * 17} y="92" width="8" height="10" rx="1" />
            <rect x={256 + i * 17} y="258" width="8" height="10" rx="1" />
            <rect x="232" y={116 + i * 17} width="10" height="8" rx="1" />
            <rect x="398" y={116 + i * 17} width="10" height="8" rx="1" />
          </g>
        ))}
      </g>
      <text
        x="320"
        y="176"
        textAnchor="middle"
        fill="#e2e8f0"
        fontSize="18"
        fontFamily="JetBrains Mono, monospace"
        fontWeight="600"
      >
        ESP32
      </text>
      <text
        x="320"
        y="198"
        textAnchor="middle"
        fill="#94a3b8"
        fontSize="11"
        fontFamily="JetBrains Mono, monospace"
      >
        0x00000000
      </text>
    </svg>
  );
}
