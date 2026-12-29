import type {FirmwareBoardOption} from '../types/firmware';
import type {InstallStageIndex} from '../utils/flashUtils';

interface ProgrammingSimProps {
  board: FirmwareBoardOption;
  activeStage: InstallStageIndex;
  isFlashing: boolean;
  progress: number;
  hasCompleted: boolean;
}

export function ProgrammingSim({
  board,
  activeStage,
  isFlashing,
  progress,
  hasCompleted,
}: ProgrammingSimProps) {
  const method = board.programmingMethod;
  const isFtdi = method === 'ftdi-cam-jumper';
  const isStickJumper = method === 'jumper-g0-gnd';
  const isHoldPlug = method === 'hold-g0-plug';
  const isEncoder = method === 'encoder-rst';
  const isTrackpad = method === 'trackpad-rst';
  const isNative = method === 'native-usb-auto';

  const bootActive = isFlashing && activeStage <= 1 && !hasCompleted;
  const writeActive = isFlashing && activeStage >= 2 && activeStage <= 3;
  const rebootActive = hasCompleted || (isFlashing && activeStage === 4);

  return (
    <div
      className="flex flex-col gap-3 border border-[#28e5f5]/45 bg-[#041419]/92 p-4"
      data-testid="programming-sim"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#28e5f5]/20 pb-2.5">
        <div>
          <h3 className="font-display text-sm font-bold tracking-wide text-[#8df4ff]">
            {board.programmingTitle}
          </h3>
          <p className="mt-0.5 text-xs text-[#8bc9d1]">{board.programmingSummary}</p>
        </div>
        <span className="font-mono text-[11px] font-semibold tracking-wider text-[#ff9c6e] whitespace-nowrap">
          {board.usbMode}
        </span>
      </div>

      {/* Animated schematic canvas tailored to real board programming hardware */}
      <div className="relative overflow-hidden border border-[#28e5f5]/25 bg-[#02090c] p-2">
        {isFtdi ? (
          <svg
            viewBox="0 0 580 186"
            className="h-auto w-full"
            role="img"
            aria-label="Animated FTDI USB-to-Serial wiring diagram for ESP32-CAM v1 showing 5V, GND, TX to U0R, RX to U0T, and IO0 to GND jumper"
          >
            {/* Left: FTDI Adapter */}
            <rect x="24" y="22" width="146" height="132" fill="#071f26" stroke="#28e5f5" strokeWidth="1.6" />
            <rect x="6" y="62" width="18" height="52" fill="#0c3440" stroke="#8df4ff" strokeWidth="1.2" />
            <text x="15" y="90" textAnchor="middle" fill="#8df4ff" fontSize="8" fontFamily="JetBrains Mono, monospace" transform="rotate(-90 15 90)">USB</text>
            <text x="86" y="44" textAnchor="middle" fill="#d8f8fc" fontSize="11" fontWeight="700" fontFamily="Oxanium, sans-serif">FTDI ADAPTER</text>
            <text x="86" y="59" textAnchor="middle" fill="#7adbe6" fontSize="8.5" fontFamily="JetBrains Mono, monospace">USB-to-Serial (5V)</text>
            {/* 5V jumper label on FTDI */}
            <rect x="38" y="124" width="60" height="17" fill="#3a1612" stroke="#ff7a3d" strokeWidth="1" />
            <text x="68" y="135.5" textAnchor="middle" fill="#ffb085" fontSize="8" fontFamily="JetBrains Mono, monospace">JUMPER: 5V</text>

            {/* FTDI pin labels */}
            {[
              {y: 74, label: '5V', color: '#ff4d4a'},
              {y: 96, label: 'GND', color: '#6b949d'},
              {y: 118, label: 'TX', color: '#ffd166'},
              {y: 140, label: 'RX', color: '#28e5f5'},
            ].map((p) => (
              <g key={p.label}>
                <text x="154" y={p.y + 3} textAnchor="end" fill={p.color} fontSize="10" fontWeight="600" fontFamily="JetBrains Mono, monospace">
                  {p.label}
                </text>
                <circle cx="170" cy={p.y} r="4" fill={p.color} />
              </g>
            ))}

            {/* Right: ESP32-CAM v1 Board (widened so UART labels, camera lens, and IO0 jumper never overlap) */}
            <rect x="304" y="16" width="254" height="142" fill="#061c22" stroke="#28e5f5" strokeWidth="1.6" />
            <text x="431" y="36" textAnchor="middle" fill="#d8f8fc" fontSize="11" fontWeight="700" fontFamily="Oxanium, sans-serif">ESP32-CAM v1</text>
            <text x="431" y="50" textAnchor="middle" fill="#7adbe6" fontSize="8.5" fontFamily="JetBrains Mono, monospace">AI-Thinker · No onboard USB</text>

            {/* ESP32-CAM left header pins */}
            {[
              {y: 74, label: '5V', color: '#ff4d4a'},
              {y: 96, label: 'GND', color: '#6b949d'},
              {y: 118, label: 'U0R (RX)', color: '#ffd166'},
              {y: 140, label: 'U0T (TX)', color: '#28e5f5'},
            ].map((p) => (
              <g key={p.label}>
                <circle cx="304" cy={p.y} r="4" fill={p.color} />
                <text x="316" y={p.y + 3} textAnchor="start" fill={p.color} fontSize="9.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">
                  {p.label}
                </text>
              </g>
            ))}

            {/* Animated wires between FTDI and ESP32-CAM */}
            <line x1="174" y1="74" x2="300" y2="74" stroke="#ff4d4a" strokeWidth="2.4" className="animate-wire-flow" />
            <line x1="174" y1="96" x2="300" y2="96" stroke="#6b949d" strokeWidth="2.2" />
            <line x1="174" y1="118" x2="300" y2="118" stroke="#ffd166" strokeWidth="2.4" className={writeActive || bootActive ? 'animate-wire-flow' : ''} />
            <line x1="174" y1="140" x2="300" y2="140" stroke="#28e5f5" strokeWidth="2.4" className={writeActive || bootActive ? 'animate-wire-flow' : ''} />

            {/* Cross-connection callouts */}
            <text x="237" y="66" textAnchor="middle" fill="#ff8e8b" fontSize="8" fontFamily="JetBrains Mono, monospace">5V POWER</text>
            <text x="237" y="111" textAnchor="middle" fill="#ffd166" fontSize="8" fontFamily="JetBrains Mono, monospace">TX → U0R</text>
            <text x="237" y="153" textAnchor="middle" fill="#28e5f5" fontSize="8" fontFamily="JetBrains Mono, monospace">RX ← U0T</text>

            {/* Camera lens (centered cleanly inside board) */}
            <circle cx="436" cy="94" r="22" fill="#02090c" stroke="#28e5f5" strokeWidth="1.4" />
            <circle cx="436" cy="94" r="9" fill="#09303b" stroke="#8df4ff" strokeWidth="1" />

            {/* RST button below lens */}
            <g className={rebootActive || bootActive ? 'animate-button-tap' : ''}>
              <rect
                x="412"
                y="128"
                width="48"
                height="20"
                fill={rebootActive ? '#154430' : '#2e1616'}
                stroke={rebootActive ? '#4ade80' : '#ff7a3d'}
                strokeWidth="1.4"
              />
              <text x="436" y="141" textAnchor="middle" fill={rebootActive ? '#bbf7d0' : '#ffb085'} fontSize="9" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                RST
              </text>
            </g>

            {/* IO0 <-> GND Bootloader Jumper cleanly on RIGHT side (zero overlap!) */}
            <g>
              <circle cx="512" cy="76" r="4" fill="#6b949d" />
              <text x="502" y="79" textAnchor="end" fill="#9bc2ca" fontSize="8.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">GND</text>
              <circle cx="512" cy="120" r="4" fill="#ff7a3d" />
              <text x="502" y="123" textAnchor="end" fill="#ffb085" fontSize="8.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">IO0</text>
              <text x="534" y="101" textAnchor="middle" fill={hasCompleted ? '#4ade80' : '#ffb085'} fontSize="7" fontFamily="JetBrains Mono, monospace" transform="rotate(-90 534 101)">
                {hasCompleted ? 'OPEN' : 'JMP'}
              </text>
              {!hasCompleted ? (
                <path
                  d="M512 76 C 546 76, 546 120, 512 120"
                  fill="none"
                  stroke="#ff7a3d"
                  strokeWidth="3"
                  className={bootActive ? 'animate-wire-flow' : ''}
                />
              ) : (
                <path
                  d="M512 76 C 546 76, 546 120, 512 120"
                  fill="none"
                  stroke="#4ade80"
                  strokeWidth="2"
                  strokeDasharray="3 4"
                  opacity="0.45"
                />
              )}
            </g>

            {/* Live state label */}
            <text x="290" y="176" textAnchor="middle" fill={hasCompleted ? '#4ade80' : '#ff9c6e'} fontSize="9.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">
              {hasCompleted
                ? 'DONE: Remove IO0↔GND jumper, then tap RST to boot firmware!'
                : 'FLASH MODE: Bridge IO0 ↔ GND jumper before tapping RST'}
            </text>
          </svg>
        ) : (
          <svg
            viewBox="0 0 560 156"
            className="h-auto w-full"
            role="img"
            aria-label={`Animated programming diagram for ${board.label}`}
          >
            {/* USB Host Cable */}
            <rect x="20" y="54" width="110" height="44" fill="#071f26" stroke="#28e5f5" strokeWidth="1.5" />
            <text x="75" y="73" textAnchor="middle" fill="#d8f8fc" fontSize="10" fontWeight="700" fontFamily="Oxanium, sans-serif">PC USB PORT</text>
            <text x="75" y="88" textAnchor="middle" fill="#7adbe6" fontSize="8" fontFamily="JetBrains Mono, monospace">
              {isNative ? 'USB-JTAG' : 'USB-UART'}
            </text>

            {/* Animated USB Data Cable */}
            <line
              x1="130"
              y1="76"
              x2="232"
              y2="76"
              stroke={writeActive ? '#4ade80' : '#28e5f5'}
              strokeWidth="4"
              className={isFlashing || isHoldPlug ? 'animate-wire-flow' : ''}
            />
            <text x="181" y="64" textAnchor="middle" fill="#8df4ff" fontSize="8" fontFamily="JetBrains Mono, monospace">
              {writeActive ? `${progress}% TX/RX` : isHoldPlug ? 'PLUG CABLE' : 'DATA CABLE'}
            </text>

            {/* Main ESP32 Board */}
            <rect x="232" y="16" width="286" height="118" fill="#061c22" stroke="#28e5f5" strokeWidth="1.6" />
            <rect x="334" y="36" width="116" height="78" fill="#0a2933" stroke="#28e5f5" strokeOpacity="0.65" strokeWidth="1.2" />
            <text x="392" y="70" textAnchor="middle" fill="#d8f8fc" fontSize="12" fontWeight="700" fontFamily="Oxanium, sans-serif">
              {board.chip}
            </text>
            <text x="392" y="88" textAnchor="middle" fill="#7adbe6" fontSize="9" fontFamily="JetBrains Mono, monospace">
              {board.builder.toUpperCase()}
            </text>

            {/* Status LED */}
            <circle
              cx="488"
              cy="38"
              r="6"
              fill={hasCompleted ? '#4ade80' : writeActive ? '#28e5f5' : bootActive ? '#ff7a3d' : '#14444e'}
            />
            <text x="488" y="56" textAnchor="middle" fill="#7adbe6" fontSize="8" fontFamily="JetBrains Mono, monospace">LED</text>

            {/* Interactive Hardware Controls based on programmingMethod */}
            {isStickJumper ? (
              <g>
                <circle cx="276" cy="44" r="5" fill="#ff7a3d" />
                <text x="290" y="47" fill="#ffb085" fontSize="9" fontFamily="JetBrains Mono, monospace">G0</text>
                <circle cx="276" cy="102" r="5" fill="#6b949d" />
                <text x="290" y="105" fill="#9bc2ca" fontSize="9" fontFamily="JetBrains Mono, monospace">GND</text>
                {!hasCompleted && (
                  <path
                    d="M276 44 C 254 44, 254 102, 276 102"
                    fill="none"
                    stroke="#ff7a3d"
                    strokeWidth="3.5"
                    className={bootActive ? 'animate-wire-flow' : ''}
                  />
                )}
              </g>
            ) : (
              <>
                {/* BOOT / G0 / Encoder / Trackpad button */}
                <g className={bootActive || isHoldPlug ? 'animate-button-tap' : ''}>
                  <rect
                    x="250"
                    y="30"
                    width="64"
                    height="28"
                    fill={bootActive ? '#442014' : '#122c34'}
                    stroke={bootActive ? '#ff7a3d' : '#28e5f5'}
                    strokeWidth="1.6"
                  />
                  <text
                    x="282"
                    y="47"
                    textAnchor="middle"
                    fill={bootActive ? '#ffb085' : '#8df4ff'}
                    fontSize="9"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {isEncoder ? 'ENCODER' : isTrackpad ? 'TRACKBALL' : isHoldPlug ? 'HOLD G0' : 'BOOT IO0'}
                  </text>
                </g>

                {/* EN / RST button */}
                <g className={rebootActive || (bootActive && !isHoldPlug) ? 'animate-button-tap' : ''}>
                  <rect
                    x="250"
                    y="92"
                    width="64"
                    height="28"
                    fill={rebootActive ? '#123e2c' : '#122c34'}
                    stroke={rebootActive ? '#4ade80' : '#28e5f5'}
                    strokeWidth="1.6"
                  />
                  <text
                    x="282"
                    y="109"
                    textAnchor="middle"
                    fill={rebootActive ? '#bbf7d0' : '#8df4ff'}
                    fontSize="9"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {rebootActive ? 'TAP RST' : 'EN / RST'}
                  </text>
                </g>
              </>
            )}

            {/* Bottom action caption */}
            <text x="375" y="148" textAnchor="middle" fill={hasCompleted ? '#4ade80' : '#8df4ff'} fontSize="9" fontWeight="600" fontFamily="JetBrains Mono, monospace">
              {hasCompleted
                ? isStickJumper
                  ? 'COMPLETE: Remove G0↔GND jumper & reset board'
                  : 'COMPLETE: Release BOOT & tap EN/RST to launch firmware'
                : isNative
                  ? 'AUTO-SYNC READY · Hold BOOT + tap RST only if handshake pauses'
                  : isHoldPlug
                    ? 'Hold G0 button on keyboard edge while plugging USB-C cable'
                    : isEncoder
                      ? 'Press & hold center rotary encoder while tapping side RST'
                      : isTrackpad
                        ? 'Hold center trackball click while tapping side RST button'
                        : isStickJumper
                          ? 'Bridge G0 ↔ GND header pins with a jumper wire before USB'
                          : 'Hold BOOT (IO0) down, tap EN/RST once, then release BOOT'}
            </text>
          </svg>
        )}
      </div>

      {/* Concise numbered real-world steps (balanced grid with no orphan half-row) */}
      <ol className="grid grid-cols-1 gap-1.5 text-[11px] text-[#b7e9f0] sm:grid-cols-2">
        {board.programmingSteps.map((step, i) => {
          const isLastOdd =
            board.programmingSteps.length % 2 === 1 && i === board.programmingSteps.length - 1;
          return (
            <li
              key={step}
              className={`flex items-start gap-2 border border-[#28e5f5]/18 bg-[#031015] px-2.5 py-1.5 ${
                isLastOdd ? 'sm:col-span-2' : ''
              }`}
            >
              <span className="font-mono text-[10px] font-bold text-[#ff9c6e] tabular-nums shrink-0">
                {String(i + 1).padStart(2, '0')}
              </span>
              <span className="leading-snug">{step}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
