import type {BoardFormFactor, ProgrammingMethod} from '../types/firmware';

interface Esp32ChipModelProps {
  chipName: string;
  builder: string;
  formFactor: BoardFormFactor;
  programmingMethod: ProgrammingMethod;
  accent?: string;
  scanning?: boolean;
}

export function Esp32ChipModel({
  chipName,
  builder,
  formFactor,
  programmingMethod,
  accent = '#28e5f5',
  scanning = false,
}: Esp32ChipModelProps) {
  const isCam = programmingMethod === 'ftdi-cam-jumper' || /cam/i.test(chipName);
  const isXiao = formFactor === 'xiao-c6';

  const pinCount = isXiao ? 7 : isCam ? 8 : 10;

  return (
    <div
      className="relative flex h-64 w-full items-center justify-center overflow-hidden border border-[#28e5f5]/35 bg-[#020a0d]"
      style={{perspective: '900px'}}
      data-testid="esp32-chip-model"
    >
      {/* Subtle circular radar reticle behind chip */}
      <svg
        viewBox="0 0 320 240"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-55"
        aria-hidden="true"
      >
        <circle cx="160" cy="120" r="88" fill="none" stroke="#28e5f5" strokeOpacity="0.16" strokeWidth="1" strokeDasharray="4 6" />
        <circle cx="160" cy="120" r="62" fill="none" stroke="#28e5f5" strokeOpacity="0.22" strokeWidth="1" />
        <line x1="20" y1="120" x2="300" y2="120" stroke="#28e5f5" strokeOpacity="0.1" strokeWidth="1" />
        <line x1="160" y1="10" x2="160" y2="230" stroke="#28e5f5" strokeOpacity="0.1" strokeWidth="1" />
      </svg>

      {/* Expanding Wi-Fi / RF signal waves */}
      <div
        className="animate-radar-ring pointer-events-none absolute h-36 w-36 rounded-full border"
        style={{borderColor: `${accent}66`}}
        aria-hidden="true"
      />
      <div
        className="animate-radar-ring pointer-events-none absolute h-36 w-36 rounded-full border"
        style={{borderColor: `${accent}44`, animationDelay: '0.9s'}}
        aria-hidden="true"
      />

      {/* Animated floating 3D PCB module */}
      <div
        className="animate-chip-float relative flex items-center justify-center"
        style={{
          width: isXiao ? '148px' : isCam ? '176px' : '192px',
          height: isXiao ? '172px' : isCam ? '204px' : '184px',
        }}
      >
        {/* Main PCB slab */}
        <div
          className="relative flex h-full w-full flex-col items-center justify-between border-2 bg-[#041f26] px-3 py-3 shadow-[0_24px_40px_rgba(0,0,0,0.75)]"
          style={{
            borderColor: accent,
            boxShadow: `0 0 28px ${accent}33, inset 0 0 22px rgba(40,229,245,0.12)`,
          }}
        >
          {/* Side gold pin headers */}
          <div className="pointer-events-none absolute inset-y-4 -left-[8px] flex flex-col justify-between" aria-hidden="true">
            {Array.from({length: pinCount}).map((_, i) => (
              <span
                key={`l-${i}`}
                className="h-2 w-3 border border-[#ffb55e]/80 bg-[#ffd584]/75"
              />
            ))}
          </div>
          <div className="pointer-events-none absolute inset-y-4 -right-[8px] flex flex-col justify-between" aria-hidden="true">
            {Array.from({length: pinCount}).map((_, i) => (
              <span
                key={`r-${i}`}
                className="h-2 w-3 border border-[#ffb55e]/80 bg-[#ffd584]/75"
              />
            ))}
          </div>

          {/* PCB meander antenna or U.FL connector */}
          <div className="flex w-full items-center justify-between">
            <div className="flex items-center gap-1" aria-hidden="true">
              <span className="h-2 w-10 border border-[#ffd584]/60 bg-[repeating-linear-gradient(90deg,rgba(255,213,132,0.75)_0_3px,transparent_3px_6px)]" />
            </div>
            <span className="font-mono text-[9px] tracking-widest text-[#7adbe6]">
              {isCam ? 'OV2640' : isXiao ? 'U.FL RF' : '2.4G ANT'}
            </span>
          </div>

          {/* Center RF Metal Shield or Camera Lens */}
          <div className="relative flex w-full flex-1 items-center justify-center py-2">
            {isCam ? (
              <div className="flex flex-col items-center gap-2">
                <div
                  className="relative flex h-16 w-16 items-center justify-center rounded-full border-2 bg-[#020a0d]"
                  style={{borderColor: accent}}
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#28e5f5]/50 bg-[#08222a]">
                    <div className="h-4 w-4 rounded-full bg-[#28e5f5]/70 shadow-[0_0_12px_#28e5f5]" />
                  </div>
                </div>
                <span className="font-mono text-[10px] font-semibold tracking-wider text-[#d8f8fc]">
                  ESP32-CAM v1
                </span>
              </div>
            ) : (
              <div
                className="flex h-[94px] w-[108px] flex-col items-center justify-center border bg-gradient-to-br from-[#0e3440] via-[#072027] to-[#041317] px-2 text-center"
                style={{borderColor: `${accent}cc`}}
              >
                <span className="font-display text-xs font-bold tracking-wider text-[#d8f8fc] leading-tight">
                  {chipName.replace(/ESP32-/i, 'ESP32\n').split('\n')[0]}
                </span>
                <span
                  className="font-mono text-[11px] font-semibold"
                  style={{color: accent}}
                >
                  {chipName.includes('-') ? chipName.split('-').slice(1).join('-') : 'WROOM'}
                </span>
                <span className="mt-1 font-mono text-[8px] tracking-widest text-[#68b8c2] truncate max-w-full">
                  {builder.toUpperCase()}
                </span>
              </div>
            )}
          </div>

          {/* Bottom port / buttons */}
          <div className="flex w-full items-end justify-between gap-2">
            <div className="flex items-center gap-1" title="BOOT button">
              <span className="h-2.5 w-3.5 border border-[#ff7a3d]/80 bg-[#ff3e3a]/40" />
              <span className="font-mono text-[8px] text-[#ff9c6e]">{isCam ? 'RST' : 'BOOT'}</span>
            </div>

            {isCam ? (
              <span className="font-mono text-[8px] text-[#ff9c6e]">NO USB · FTDI</span>
            ) : (
              <div className="h-3.5 w-9 border border-[#8df4ff]/80 bg-[#0b313c]" aria-hidden="true" />
            )}

            <div className="flex items-center gap-1" title="EN/RST button">
              <span className="font-mono text-[8px] text-[#7adbe6]">{isCam ? 'IO0' : 'RST'}</span>
              <span className="h-2.5 w-3.5 border border-[#28e5f5]/80 bg-[#28e5f5]/35" />
            </div>
          </div>
        </div>
      </div>

      {/* Horizontal laser scan sweep when scanning */}
      {scanning && (
        <div
          className="animate-scan-y pointer-events-none absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-transparent via-[#28e5f5]/35 to-transparent"
          aria-hidden="true"
        />
      )}

      {/* Corner reticle labels */}
      <div className="pointer-events-none absolute left-3 top-2.5 font-mono text-[10px] tracking-wider text-[#28e5f5]/80">
        {scanning ? 'SCANNING BUS...' : 'MODEL LOCKED'}
      </div>
      <div className="pointer-events-none absolute bottom-2.5 right-3 font-mono text-[10px] tracking-wider text-[#6fbac4]">
        {formFactor.toUpperCase()}
      </div>
    </div>
  );
}
