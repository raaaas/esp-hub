import {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Cpu,
  Download,
  Eraser,
  ExternalLink,
  FilePlus2,
  HardDrive,
  Play,
  RefreshCw,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
  Usb,
  Wifi,
  Zap,
} from 'lucide-react';
import {BAUD_RATES} from '../data/catalog';
import type {
  BinarySegment,
  DetectedBoardInfo,
  FirmwareBoardOption,
  FirmwareProject,
  FlashPhase,
  ReleaseAsset,
  ReleaseMetadata,
  TerminalEntry,
} from '../types/firmware';
import {
  computeInstallStage,
  formatBytes,
  getMethodShortLabel,
  INSTALL_STAGES,
  isWebSerialSupported,
  validateFlashOffset,
} from '../utils/flashUtils';
import {Esp32ChipModel} from './Esp32ChipModel';
import {ProgrammingSim} from './ProgrammingSim';
import {SerialTerminal} from './SerialTerminal';

interface FlashWorkbenchViewProps {
  catalog: FirmwareProject[];
  firmware: FirmwareProject;
  onSelectFirmware: (id: string) => void;
  selectedBoard: FirmwareBoardOption;
  onSelectBoard: (boardId: string) => void;
  release: ReleaseMetadata | null;
  releaseLoading: boolean;
  releaseError: string | null;
  onRefreshRelease: () => void;
  selectedAsset: ReleaseAsset | null;
  onSelectAsset: (asset: ReleaseAsset) => void;
  customSegments: BinarySegment[];
  onAddCustomSegment: (file: File) => void;
  onUpdateSegmentOffset: (id: string, offsetHex: string) => void;
  onRemoveSegment: (id: string) => void;
  baudrate: number;
  onChangeBaudrate: (baud: number) => void;
  eraseAll: boolean;
  onToggleEraseAll: (erase: boolean) => void;
  connectedChip: string | null;
  detectedBoard: DetectedBoardInfo | null;
  isDetecting: boolean;
  detectStatus: string | null;
  onDetectBoard: () => void;
  onSimulateDetect: () => void;
  onResetDetection: () => void;
  isFlashing: boolean;
  progress: number;
  statusLabel: string;
  logs: TerminalEntry[];
  onClearLogs: () => void;
  onFlashHardware: () => void;
  onRunDryRun: () => void;
  onAbortFlash: () => void;
  onEraseChip: () => void;
  onBackToSelect: () => void;
  onOpenRepoPage?: () => void;
  onEmulate?: () => void;
}

const SECTOR_COUNT = 64;

export function FlashWorkbenchView({
  catalog,
  firmware,
  onSelectFirmware,
  selectedBoard,
  onSelectBoard,
  release,
  releaseLoading,
  releaseError,
  onRefreshRelease,
  selectedAsset,
  onSelectAsset,
  customSegments,
  onAddCustomSegment,
  onUpdateSegmentOffset,
  onRemoveSegment,
  baudrate,
  onChangeBaudrate,
  eraseAll,
  onToggleEraseAll,
  connectedChip,
  detectedBoard,
  isDetecting,
  detectStatus,
  onDetectBoard,
  onSimulateDetect,
  onResetDetection,
  isFlashing,
  progress,
  statusLabel,
  logs,
  onClearLogs,
  onFlashHardware,
  onRunDryRun,
  onAbortFlash,
  onEraseChip,
  onBackToSelect,
  onOpenRepoPage,
  onEmulate,
}: FlashWorkbenchViewProps) {
  const [phase, setPhase] = useState<FlashPhase>('detect');
  const [segmentErrors, setSegmentErrors] = useState<Record<string, string>>({});
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [scanTick, setScanTick] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const serialSupported = isWebSerialSupported();
  const isCustom = firmware.id === 'custom';
  const binaryAssets = (release?.assets ?? []).filter((a) => a.isBinary);
  const hasInvalidOffset = customSegments.some((seg) => !validateFlashOffset(seg.offsetHex).ok);
  const hasCompleted = !isFlashing && progress >= 100;
  const activeStage = computeInstallStage(progress, isFlashing, hasCompleted);
  const filledBlocks = Math.round((Math.min(100, Math.max(0, progress)) / 100) * SECTOR_COUNT);

  const scanMessages = useMemo(
    () => [
      'PROBING USB VID 0x303A (Espressif Native)...',
      'PROBING USB VID 0x10C4 (Silicon Labs CP210x)...',
      'PROBING USB VID 0x1A86 (WCH CH340 / CH343)...',
      'PROBING USB VID 0x0403 (FTDI USB-to-Serial)...',
      'LISTENING FOR ROM BOOTLOADER SYNC 0x07 0x07 0x12 0x20...',
    ],
    [],
  );

  useEffect(() => {
    if (!isDetecting) return;
    const timer = window.setInterval(() => {
      setScanTick((prev) => (prev + 1) % scanMessages.length);
    }, 650);
    return () => window.clearInterval(timer);
  }, [isDetecting, scanMessages.length]);

  // Keyboard shortcuts matching Cyberpunk terminal ([C] back)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key.toLowerCase() === 'c' && !isFlashing) {
        e.preventDefault();
        if (phase === 'install') setPhase('firmware');
        else if (phase === 'firmware') setPhase('detect');
        else onBackToSelect();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFlashing, phase, onBackToSelect]);

  const handleOffsetChange = (id: string, raw: string) => {
    onUpdateSegmentOffset(id, raw);
    const check = validateFlashOffset(raw);
    setSegmentErrors((prev) => {
      const next = {...prev};
      if (check.ok) delete next[id];
      else next[id] = check.message;
      return next;
    });
  };

  const handleFilePick = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files) return;
    Array.from(files).forEach((file) => onAddCustomSegment(file));
    event.target.value = '';
  };

  const handleStartInstall = (mode: 'auto' | 'sim') => {
    setPhase('install');
    if (mode === 'auto' && connectedChip && (customSegments.length > 0 || selectedAsset)) {
      onFlashHardware();
    } else if (mode === 'auto' && serialSupported && customSegments.length > 0) {
      onFlashHardware();
    } else {
      onRunDryRun();
    }
  };

  const activeChipName = detectedBoard?.chipName ?? selectedBoard.chip;
  const activeBuilder = detectedBoard?.builder ?? selectedBoard.builder;
  const activeWifi = detectedBoard?.wifiSpec ?? selectedBoard.wifiSpec;
  const activeBt = detectedBoard?.bluetoothSpec ?? selectedBoard.bluetoothSpec;
  const activeStorage =
    detectedBoard?.storageSpec ?? `${selectedBoard.flashSize} Flash · ${selectedBoard.psramSize}`;
  const activeMethod = detectedBoard?.programmingMethod ?? selectedBoard.programmingMethod;

  const phaseSteps: Array<{id: FlashPhase; num: string; label: string; shortLabel: string}> = [
    {id: 'detect', num: '01', label: 'Detect Board', shortLabel: 'Detect'},
    {id: 'firmware', num: '02', label: 'Version & File', shortLabel: 'Version'},
    {id: 'install', num: '03', label: 'Install Sequence', shortLabel: 'Install'},
  ];

  const isFtdiBoard = selectedBoard.programmingMethod === 'ftdi-cam-jumper';

  return (
    <main className="custom-scroll mx-auto flex min-h-0 w-full max-w-[1400px] flex-1 flex-col gap-3.5 overflow-y-auto px-3 py-5 sm:px-6 lg:px-8">
      {/* Main Cyberpunk Terminal Deck */}
      <div className="chamfer-lg flex flex-1 flex-col border border-[#28e5f5]/75 bg-[#041419]/94 shadow-[0_0_38px_rgba(40,229,245,0.08)]">
        {/* Inner Address Bar + Firmware Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#28e5f5]/40 bg-[#061f27] px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBackToSelect}
              disabled={isFlashing}
              className="inline-flex items-center gap-1 font-mono text-xs text-[#7adbe6] hover:text-[#e8fcff] disabled:opacity-40 cursor-pointer shrink-0"
              aria-label="Back to firmware network"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Index</span>
            </button>
            <span className="text-[#1f6a74]" aria-hidden="true">/</span>
            <span className="font-display text-sm font-bold tracking-wider text-[#e8fcff] truncate">
              {firmware.name}
            </span>
          </div>

          <div className="flex items-center gap-2 min-w-0">
            {onOpenRepoPage && (
              <button
                type="button"
                onClick={onOpenRepoPage}
                className="inline-flex items-center gap-1.5 border border-[#28e5f5]/35 bg-[#031015] px-2.5 py-1 font-mono text-xs text-[#a8dce4] transition-colors hover:border-[#28e5f5] hover:text-[#e8fcff] cursor-pointer whitespace-nowrap shrink-0"
              >
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Repo Guide</span>
              </button>
            )}
            <label htmlFor="fw-quick-switch" className="sr-only">
              Switch firmware project
            </label>
            <select
              id="fw-quick-switch"
              value={firmware.id}
              disabled={isFlashing}
              onChange={(e) => {
                onSelectFirmware(e.target.value);
                setPhase('detect');
              }}
              className="border border-[#28e5f5]/40 bg-[#031015] px-2.5 py-1 font-mono text-xs text-[#8df4ff] focus:border-[#28e5f5] focus:outline-none disabled:opacity-50"
            >
              {catalog.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.shortName} — {item.role}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 3-Phase Wizard Step Bar */}
        <div
          className="grid grid-cols-3 border-b border-[#28e5f5]/30 bg-[#031116]"
          role="tablist"
          aria-label="Flash sequence phases"
        >
          {phaseSteps.map((step) => {
            const active = phase === step.id;
            const completed =
              (step.id === 'detect' && Boolean(detectedBoard)) ||
              (step.id === 'firmware' && phase === 'install') ||
              (step.id === 'install' && hasCompleted);
            return (
              <button
                key={step.id}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={isFlashing && step.id !== 'install'}
                onClick={() => setPhase(step.id)}
                className={`relative flex items-center justify-center gap-2 px-3 py-3 font-display text-xs font-semibold tracking-wider transition-colors sm:text-sm cursor-pointer disabled:opacity-50 ${
                  active
                    ? 'bg-[#08262e] text-[#8df4ff]'
                    : completed
                      ? 'text-[#4ade80] hover:bg-[#061c23]'
                      : 'text-[#66b2bd] hover:bg-[#05181e] hover:text-[#c5f6fc]'
                }`}
              >
                <span className="font-mono text-[11px] opacity-80">{step.num}</span>
                <span className="hidden sm:inline">{step.label}</span>
                <span className="sm:hidden">{step.shortLabel}</span>
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-[#28e5f5]"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Phase Content */}
        <div className="flex flex-1 flex-col p-4 sm:p-6">
          {/* ========================================================== */}
          {/* PHASE 1: DETECTION & ESP32 HARDWARE DOSSIER                */}
          {/* ========================================================== */}
          {phase === 'detect' && (
            <section
              className="animate-panel-enter grid flex-1 grid-cols-1 gap-6 lg:grid-cols-12"
              data-testid="phase-detect"
            >
              {/* Left: Connection prompt / live scanning animation */}
              <div className="flex flex-col justify-between gap-5 border border-[#28e5f5]/35 bg-[#020b0e]/92 p-5 lg:col-span-6">
                <div className="flex flex-col gap-3">
                  <div className="font-mono text-xs tracking-wider text-[#ff9c6e]">
                    PHASE 01 — HARDWARE DETECTION
                  </div>
                  <h1 className="font-display text-2xl font-bold text-[#e8fcff] sm:text-3xl">
                    {isDetecting
                      ? 'Scanning USB Serial Bus...'
                      : detectedBoard
                        ? `Detected: ${detectedBoard.chipName}`
                        : 'Connect your ESP32 to PC'}
                  </h1>
                  <p className="text-sm leading-relaxed text-[#9ad6de]">
                    {isDetecting
                      ? 'Hold steady while ESPHub probes serial bridges and reads ROM chip identification registers.'
                      : detectedBoard
                        ? detectedBoard.isSimulated
                          ? 'Simulated hardware link locked. Review the detected ESP32 specifications and continue to choose your firmware version.'
                          : 'Real USB Serial link established over Web Serial. Review the chip dossier below before choosing a firmware image.'
                        : isFtdiBoard
                          ? 'ESP32-CAM v1 has no built-in USB port. Wire an external FTDI USB-to-Serial adapter (5V, GND, TX→U0R, RX→U0T) with IO0 bridged to GND, then plug the FTDI adapter into your PC.'
                          : 'Plug your ESP32 board into your computer using a data-capable USB cable (not charge-only). Click Connect & Detect USB, or preview the workflow with Simulate Detection.'}
                  </p>
                </div>

                {/* Live waiting radar animation OR ready prompt */}
                {isDetecting ? (
                  <div
                    className="relative flex flex-col items-center justify-center gap-4 overflow-hidden border border-[#28e5f5]/50 bg-[#031318] py-10"
                    data-testid="detect-scanning-animation"
                  >
                    <div className="relative flex h-28 w-28 items-center justify-center">
                      <div className="animate-radar-ring absolute inset-0 rounded-full border border-[#28e5f5]/70" />
                      <div className="animate-radar-spin absolute inset-1 rounded-full border-2 border-transparent border-t-[#28e5f5] border-r-[#28e5f5]/50" />
                      <div className="absolute inset-4 rounded-full border border-[#28e5f5]/30" />
                      <Usb className="h-8 w-8 text-[#8df4ff]" aria-hidden="true" />
                    </div>
                    <div className="px-4 text-center font-mono text-xs text-[#8df4ff]">
                      {scanMessages[scanTick]}
                    </div>
                    <div
                      className="animate-scan-y pointer-events-none absolute inset-x-0 top-0 h-8 bg-gradient-to-b from-transparent via-[#28e5f5]/25 to-transparent"
                      aria-hidden="true"
                    />
                  </div>
                ) : (
                  <div className="flex flex-col gap-3 border border-[#28e5f5]/25 bg-[#031116] p-4">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <label htmlFor="detect-board-select" className="font-mono text-[#7adbe6]">
                        Expected Board Profile
                      </label>
                      <span className="font-mono text-[11px] text-[#ff9c6e]">
                        {getMethodShortLabel(selectedBoard.programmingMethod)}
                      </span>
                    </div>
                    <select
                      id="detect-board-select"
                      value={selectedBoard.id}
                      onChange={(e) => {
                        onSelectBoard(e.target.value);
                        onResetDetection();
                      }}
                      className="w-full border border-[#28e5f5]/40 bg-[#020a0d] px-3 py-2.5 font-mono text-xs text-[#e8fcff] focus:border-[#28e5f5] focus:outline-none"
                    >
                      {firmware.boards.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.label} ({b.chip} · {b.usbMode})
                        </option>
                      ))}
                    </select>
                    <p className="text-xs text-[#79b7c0]">{selectedBoard.notes}</p>
                  </div>
                )}

                {detectStatus && !isDetecting && (
                  <div className="flex items-start gap-2 border border-[#ff7a3d]/45 bg-[#2a130f]/70 px-3 py-2.5 text-xs text-[#ffb085]">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{detectStatus}</span>
                  </div>
                )}

                {/* Action Row */}
                <div className="flex flex-col gap-2.5">
                  {detectedBoard ? (
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => setPhase('firmware')}
                        className="chamfer-sm inline-flex items-center justify-center gap-2 border border-[#28e5f5] bg-[#28e5f5] px-5 py-3 font-display text-sm font-bold tracking-wider text-[#021217] transition-all hover:bg-[#8df4ff] cursor-pointer sm:col-span-2"
                      >
                        <span>Next: Firmware Version</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={onDetectBoard}
                        disabled={isDetecting}
                        className="chamfer-sm inline-flex items-center justify-center gap-2 border border-[#28e5f5]/45 bg-[#061f27] px-3 py-2 font-mono text-xs text-[#a8e2ea] hover:border-[#28e5f5] hover:text-[#e8fcff] cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Re-scan USB</span>
                      </button>
                      <button
                        type="button"
                        onClick={onResetDetection}
                        className="chamfer-sm inline-flex items-center justify-center gap-2 border border-[#28e5f5]/25 bg-[#031015] px-3 py-2 font-mono text-xs text-[#7adbe6] hover:border-[#ff7a3d] hover:text-[#ffb085] cursor-pointer"
                      >
                        <span>Clear Lock</span>
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={onDetectBoard}
                        disabled={isDetecting}
                        className="chamfer-sm inline-flex items-center justify-center gap-2 border border-[#28e5f5] bg-[#28e5f5] px-4 py-3 font-display text-sm font-bold tracking-wider text-[#021217] transition-all hover:bg-[#8df4ff] disabled:opacity-50 cursor-pointer"
                      >
                        <Usb className="h-4 w-4" aria-hidden="true" />
                        <span>{isDetecting ? 'Scanning...' : 'Connect & Detect USB'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={onSimulateDetect}
                        disabled={isDetecting}
                        className="chamfer-sm inline-flex items-center justify-center gap-2 border border-[#ff7a3d]/70 bg-[#2a130f]/80 px-4 py-3 font-display text-sm font-bold tracking-wider text-[#ffb085] transition-all hover:bg-[#3e1a13] disabled:opacity-50 cursor-pointer"
                      >
                        <Cpu className="h-4 w-4" aria-hidden="true" />
                        <span>Simulate Detection</span>
                      </button>
                    </div>
                  )}

                  {!detectedBoard && (
                    <button
                      type="button"
                      onClick={() => setPhase('firmware')}
                      className="mt-1 inline-flex items-center justify-center gap-1 font-mono text-xs text-[#6dbcc6] underline-offset-4 hover:text-[#8df4ff] hover:underline cursor-pointer"
                    >
                      <span>Skip detection &amp; choose firmware manually</span>
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              {/* Right: Animated ESP32 Model + Hardware Spec Dossier */}
              <div className="flex flex-col gap-4 border border-[#28e5f5]/35 bg-[#020b0e]/92 p-5 lg:col-span-6">
                <Esp32ChipModel
                  chipName={activeChipName}
                  builder={activeBuilder}
                  formFactor={detectedBoard?.recommendedFormFactor ?? selectedBoard.formFactor}
                  programmingMethod={activeMethod}
                  accent={detectedBoard ? '#4ade80' : '#28e5f5'}
                  scanning={isDetecting}
                />

                {/* Board Dossier specs */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2" data-testid="board-dossier">
                  <div className="border border-[#28e5f5]/25 bg-[#031318] p-3">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] text-[#6dbcc6]">
                      <Cpu className="h-3.5 w-3.5 text-[#28e5f5]" aria-hidden="true" />
                      <span>CHIP MODEL</span>
                    </div>
                    <div className="mt-1 font-display text-sm font-bold text-[#e8fcff]">
                      {activeChipName}
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-[#7adbe6]">
                      {detectedBoard?.cpuSpec ?? selectedBoard.cpuSpec}
                    </div>
                  </div>

                  <div className="border border-[#28e5f5]/25 bg-[#031318] p-3">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] text-[#6dbcc6]">
                      <Wifi className="h-3.5 w-3.5 text-[#28e5f5]" aria-hidden="true" />
                      <span>WI-FI &amp; BLUETOOTH</span>
                    </div>
                    <div className="mt-1 text-xs font-semibold text-[#e8fcff]">
                      {activeWifi}
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-[#7adbe6]">
                      {activeBt}
                    </div>
                  </div>

                  <div className="border border-[#28e5f5]/25 bg-[#031318] p-3">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] text-[#6dbcc6]">
                      <HardDrive className="h-3.5 w-3.5 text-[#28e5f5]" aria-hidden="true" />
                      <span>STORAGE &amp; RAM</span>
                    </div>
                    <div className="mt-1 font-mono text-xs font-semibold text-[#e8fcff]">
                      {activeStorage}
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-[#7adbe6]">
                      Default offset {selectedBoard.defaultOffset}
                    </div>
                  </div>

                  <div className="border border-[#28e5f5]/25 bg-[#031318] p-3">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] text-[#6dbcc6]">
                      <Zap className="h-3.5 w-3.5 text-[#ff9c6e]" aria-hidden="true" />
                      <span>BUILDER &amp; PROGRAMMING</span>
                    </div>
                    <div className="mt-1 text-xs font-semibold text-[#e8fcff]">
                      {activeBuilder}
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-[#ff9c6e]">
                      {getMethodShortLabel(activeMethod)}
                    </div>
                  </div>
                </div>

                {detectedBoard && (
                  <div className="flex items-center justify-between border border-[#4ade80]/45 bg-[#0b271c]/70 px-3 py-2 font-mono text-xs text-[#bbf7d0]">
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#4ade80]" aria-hidden="true" />
                      <span>{detectedBoard.bridgeLabel}</span>
                    </span>
                    <span className="tabular-nums text-[#86efac]">MAC {detectedBoard.macAddress}</span>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* ========================================================== */}
          {/* PHASE 2: VERSION LINK, DROPDOWN & LOCAL .BIN UPLOAD        */}
          {/* ========================================================== */}
          {phase === 'firmware' && (
            <section
              className="animate-panel-enter grid flex-1 grid-cols-1 gap-6 lg:grid-cols-12"
              data-testid="phase-firmware"
            >
              <div className="flex flex-col gap-5 border border-[#28e5f5]/35 bg-[#020b0e]/92 p-5 lg:col-span-7">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#28e5f5]/20 pb-3">
                  <div>
                    <div className="font-mono text-xs tracking-wider text-[#ff9c6e]">
                      PHASE 02 — FIRMWARE SOURCE
                    </div>
                    <h1 className="mt-1 font-display text-2xl font-bold text-[#e8fcff]">
                      Download link, version dropdown, or upload .bin
                    </h1>
                  </div>
                  {!isCustom && (
                    <button
                      type="button"
                      onClick={onRefreshRelease}
                      disabled={releaseLoading}
                      className="inline-flex items-center gap-1 border border-[#28e5f5]/35 px-2.5 py-1.5 font-mono text-[11px] text-[#8df4ff] hover:border-[#28e5f5] cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3 w-3 ${releaseLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                      <span>{releaseLoading ? 'Fetching...' : 'Refresh'}</span>
                    </button>
                  )}
                </div>

                {/* 1. Direct Version Link (Self-download trust model) */}
                {!isCustom && firmware.repoUrl && (
                  <div className="flex flex-col gap-2.5 border border-[#28e5f5]/30 bg-[#031419] p-3.5 text-xs">
                    <div className="flex items-start gap-2">
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#28e5f5]" aria-hidden="true" />
                      <p className="leading-relaxed text-[#a8dce4]">
                        Verify yourself: grab the official{' '}
                        <span className="font-mono font-semibold text-[#e8fcff]">
                          {release?.tagName ?? firmware.sampleReleaseTag}
                        </span>{' '}
                        binary straight from the project&apos;s GitHub Releases, or pick it from the dropdown below.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={release?.htmlUrl ?? `${firmware.repoUrl}/releases`}
                        target="_blank"
                        rel="noreferrer"
                        className="chamfer-sm inline-flex items-center gap-1.5 border border-[#28e5f5]/55 bg-[#07262e] px-3 py-1.5 font-mono text-xs text-[#8df4ff] hover:border-[#28e5f5] hover:bg-[#0c3540]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Official Version Link ({release?.tagName ?? firmware.sampleReleaseTag})</span>
                      </a>
                      {selectedAsset && (
                        <a
                          href={selectedAsset.downloadUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="chamfer-sm inline-flex items-center gap-1.5 border border-[#28e5f5]/35 bg-[#020a0d] px-3 py-1.5 font-mono text-xs text-[#d8f8fc] hover:border-[#28e5f5]"
                        >
                          <Download className="h-3.5 w-3.5 text-[#28e5f5]" aria-hidden="true" />
                          <span className="max-w-[200px] truncate">{selectedAsset.name}</span>
                          <span className="text-[#6dbcc6] tabular-nums">({formatBytes(selectedAsset.size)})</span>
                        </a>
                      )}
                    </div>
                  </div>
                )}

                {/* 2. Version / Binary Dropdown */}
                {!isCustom && (
                  <div className="flex flex-col gap-2">
                    <label htmlFor="release-asset-select" className="font-mono text-xs text-[#8df4ff]">
                      Select Version / Build from Dropdown
                    </label>
                    {releaseLoading ? (
                      <div className="border border-[#28e5f5]/25 bg-[#031015] px-3 py-2.5 font-mono text-xs text-[#7adbe6]">
                        Querying GitHub releases for {firmware.repo}...
                      </div>
                    ) : binaryAssets.length > 0 ? (
                      <select
                        id="release-asset-select"
                        value={selectedAsset?.downloadUrl ?? ''}
                        onChange={(e) => {
                          const found = binaryAssets.find((a) => a.downloadUrl === e.target.value);
                          if (found) onSelectAsset(found);
                        }}
                        className="w-full border border-[#28e5f5]/45 bg-[#020a0d] px-3 py-2.5 font-mono text-xs text-[#e8fcff] focus:border-[#28e5f5] focus:outline-none"
                      >
                        {binaryAssets.map((asset) => (
                          <option key={asset.downloadUrl} value={asset.downloadUrl}>
                            {asset.name} ({formatBytes(asset.size)})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 border border-[#ff7a3d]/40 bg-[#2a130f]/55 px-3 py-2.5 text-xs text-[#ffb085]">
                        <span>
                          {releaseError
                            ? `Live release list unavailable (${releaseError}).`
                            : `Default reference build: ${firmware.sampleBinaryName} (${firmware.sampleReleaseTag})`}
                        </span>
                        {firmware.repoUrl && (
                          <a
                            href={`${firmware.repoUrl}/releases`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-mono underline hover:text-white"
                          >
                            <span>Open Releases</span>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    )}
                    {selectedAsset && (
                      <p
                        data-testid="firmware-integrity-status"
                        className={`font-mono text-[10px] leading-relaxed ${
                          selectedAsset.sha256 ? 'text-[#86efac]' : 'text-[#fcd34d]'
                        }`}
                      >
                        {selectedAsset.sha256
                          ? `SHA-256 (${selectedAsset.checksumSource === 'github-digest' ? 'GitHub release digest' : 'checksum file'}): ${selectedAsset.sha256.slice(0, 16)}… — verified before flashing.`
                          : 'No SHA-256 checksum published in release metadata. Digest will still be calculated locally before flashing.'}
                      </p>
                    )}
                  </div>
                )}

                {/* 3. Upload Local .bin File */}
                <div className="flex flex-col gap-2">
                  <span className="font-mono text-xs text-[#8df4ff]">
                    Or Upload Local .bin Firmware File
                  </span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingFile(true);
                    }}
                    onDragLeave={() => setIsDraggingFile(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingFile(false);
                      const files = e.dataTransfer?.files;
                      if (!files) return;
                      Array.from(files).forEach((file) => {
                        if (file.name.toLowerCase().endsWith('.bin')) {
                          onAddCustomSegment(file);
                        }
                      });
                    }}
                    className={`flex flex-col items-center justify-center gap-1.5 border border-dashed px-4 py-5 text-center transition-colors cursor-pointer ${
                      isDraggingFile
                        ? 'border-[#28e5f5] bg-[#0a303a] text-white'
                        : 'border-[#28e5f5]/45 bg-[#020a0d] text-[#c5f6fc] hover:border-[#28e5f5] hover:bg-[#051a21]'
                    }`}
                  >
                    <FilePlus2 className="h-5 w-5 text-[#28e5f5]" aria-hidden="true" />
                    <span className="text-xs font-semibold">
                      {customSegments.length > 0
                        ? 'Add another .bin segment (split IDF layouts supported)'
                        : 'Drop .bin file here or click to upload'}
                    </span>
                    <span className="font-mono text-[10px] text-[#6dbcc6]">
                      100% local in browser RAM · never sent to a remote server
                    </span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".bin"
                    multiple
                    onChange={handleFilePick}
                    className="sr-only"
                    aria-label="Upload firmware binary file"
                  />

                  {customSegments.length > 0 && (
                    <div className="flex flex-col gap-2 pt-1">
                      {customSegments.map((seg) => (
                        <div key={seg.id} className="flex flex-col gap-1">
                          <div className="flex items-center gap-2 border border-[#28e5f5]/35 bg-[#031318] p-2">
                            <input
                              type="text"
                              aria-label={`Hex flash offset for ${seg.fileName}`}
                              value={seg.offsetHex}
                              onChange={(e) => handleOffsetChange(seg.id, e.target.value)}
                              placeholder="0x0"
                              className="w-24 border border-[#28e5f5]/40 bg-[#02090c] px-2 py-1 font-mono text-xs text-[#e8fcff] tabular-nums focus:border-[#28e5f5] focus:outline-none"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-mono text-xs text-[#e8fcff]">{seg.fileName}</div>
                              <div className="font-mono text-[10px] text-[#6dbcc6] tabular-nums">
                                {formatBytes(seg.size)}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => onRemoveSegment(seg.id)}
                              className="p-1.5 text-[#7adbe6] hover:text-[#ff6a67] cursor-pointer"
                              aria-label={`Remove ${seg.fileName}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          {segmentErrors[seg.id] && (
                            <p role="alert" className="text-[11px] text-[#ff6a67]">
                              {segmentErrors[seg.id]}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {isCustom && (
                    <div className="mt-2 border border-[#28e5f5]/25 bg-[#031015]/80 p-3">
                      <div className="font-mono text-[10px] tracking-[0.18em] text-[#7adbe6] uppercase">
                        Standard ESP32 Flash Offsets
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                        {[
                          { offset: '0x0', label: 'Merged / S3·C3·C6 Boot' },
                          { offset: '0x1000', label: 'Classic ESP32 Boot' },
                          { offset: '0x8000', label: 'Partition Table' },
                          { offset: '0xf000', label: 'OTA Data Initial' },
                          { offset: '0x10000', label: 'App Firmware (Std)' },
                          { offset: '0x20000', label: 'App Firmware (v2/RuView)' },
                        ].map((item) => (
                          <div
                            key={item.offset}
                            className="border border-[#28e5f5]/18 bg-[#020a0d]/85 px-2 py-1.5"
                          >
                            <div className="font-mono text-xs font-semibold text-[#28e5f5] tabular-nums">
                              {item.offset}
                            </div>
                            <div className="mt-0.5 text-[10px] leading-snug text-[#9adbe3]">
                              {item.label}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Right: Target board & flash parameters + Start Button */}
              <div className="flex flex-col justify-between gap-5 border border-[#28e5f5]/35 bg-[#020b0e]/92 p-5 lg:col-span-5">
                <div className="flex flex-col gap-4">
                  <div className="flex flex-col gap-2">
                    <span className="font-mono text-xs text-[#8df4ff]">Target Board Profile</span>
                    <div className="flex flex-col gap-2">
                      {firmware.boards.map((board) => {
                        const active = board.id === selectedBoard.id;
                        return (
                          <button
                            key={board.id}
                            type="button"
                            onClick={() => onSelectBoard(board.id)}
                            className={`chamfer-sm flex flex-col gap-1 border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                              active
                                ? 'border-[#28e5f5] bg-[#082a34] text-[#e8fcff]'
                                : 'border-[#28e5f5]/25 bg-[#031116] text-[#9ad6de] hover:border-[#28e5f5]/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-display text-sm font-bold">{board.label}</span>
                              <span className="font-mono text-[10px] text-[#ff9c6e]">
                                {getMethodShortLabel(board.programmingMethod)}
                              </span>
                            </div>
                            <span className="font-mono text-[10px] text-[#7adbe6]">
                              {board.chip} · {board.flashSize} · Offset {board.defaultOffset} · {board.builder}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Flash Options */}
                  <div className="grid grid-cols-2 gap-3 border-t border-[#28e5f5]/20 pt-4">
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="baud-select" className="font-mono text-xs text-[#8df4ff]">
                        Baud Rate
                      </label>
                      <select
                        id="baud-select"
                        value={baudrate}
                        onChange={(e) => onChangeBaudrate(Number(e.target.value))}
                        className="border border-[#28e5f5]/40 bg-[#020a0d] px-2.5 py-2 font-mono text-xs text-[#e8fcff] tabular-nums focus:outline-none"
                      >
                        {BAUD_RATES.map((rate) => (
                          <option key={rate} value={rate}>
                            {rate}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex flex-col justify-end">
                      <label className="flex cursor-pointer items-center gap-2 border border-[#28e5f5]/30 bg-[#020a0d] px-3 py-2 text-xs text-[#c5f6fc]">
                        <input
                          type="checkbox"
                          checked={eraseAll}
                          onChange={(e) => onToggleEraseAll(e.target.checked)}
                          className="h-3.5 w-3.5 accent-[#28e5f5]"
                        />
                        <span className="whitespace-nowrap">Erase full flash</span>
                      </label>
                    </div>
                  </div>
                </div>

                {/* Primary Start Controls */}
                <div className="flex flex-col gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleStartInstall('auto')}
                    disabled={hasInvalidOffset}
                    className="chamfer-sm inline-flex w-full items-center justify-center gap-2 border border-[#28e5f5] bg-[#28e5f5] px-5 py-3.5 font-display text-sm font-bold tracking-wider text-[#021217] transition-all hover:bg-[#8df4ff] disabled:opacity-45 cursor-pointer"
                  >
                    <Zap className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {connectedChip && (customSegments.length > 0 || selectedAsset)
                        ? `Start Flash → ${connectedChip}`
                        : 'Start Installation'}
                    </span>
                  </button>

                  {onEmulate && (
                    <button
                      type="button"
                      onClick={onEmulate}
                      disabled={isFlashing}
                      className="chamfer-sm inline-flex w-full items-center justify-center gap-2 border border-[#28e5f5]/55 bg-[#07262e] px-4 py-2.5 font-mono text-xs text-[#8df4ff] transition-colors hover:border-[#28e5f5] hover:bg-[#0c3540] disabled:opacity-45 cursor-pointer"
                    >
                      <Cpu className="h-4 w-4" aria-hidden="true" />
                      <span>Emulate in Browser (WASM)</span>
                    </button>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPhase('detect')}
                      className="chamfer-sm inline-flex items-center justify-center gap-1.5 border border-[#28e5f5]/35 bg-[#041419] px-3 py-2 font-mono text-xs text-[#8bc9d1] hover:border-[#28e5f5] hover:text-[#e8fcff] cursor-pointer"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Back</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartInstall('sim')}
                      disabled={hasInvalidOffset}
                      className="chamfer-sm inline-flex items-center justify-center gap-1.5 border border-[#ff7a3d]/60 bg-[#2a130f]/80 px-3 py-2 font-mono text-xs text-[#ffb085] hover:border-[#ff7a3d] cursor-pointer"
                    >
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Preview Sim</span>
                    </button>
                  </div>

                  {!connectedChip && (
                    <p className="text-center font-mono text-[10px] text-[#6dbcc6]">
                      No real USB device linked yet — Start runs the interactive simulation preview.
                    </p>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* ========================================================== */}
          {/* PHASE 3: HACK-STYLE ANIMATED INSTALL & WIRING/BOOT SIM     */}
          {/* ========================================================== */}
          {phase === 'install' && (
            <section
              className="animate-panel-enter flex flex-1 flex-col gap-3.5"
              data-testid="phase-install"
            >
              {/* 5-Stage Animated Breach/Install Pipeline */}
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                {INSTALL_STAGES.map((stage) => {
                  const done = hasCompleted || (isFlashing && activeStage > stage.index);
                  const current = isFlashing && activeStage === stage.index;
                  return (
                    <div
                      key={stage.code}
                      className={`chamfer-sm flex flex-col gap-0.5 border px-2.5 py-1.5 transition-all ${
                        done
                          ? 'border-[#4ade80]/70 bg-[#0b2a1e]/85 text-[#bbf7d0]'
                          : current
                            ? 'border-[#28e5f5] bg-[#0a323d] text-[#e8fcff] shadow-[0_0_16px_rgba(40,229,245,0.28)]'
                            : 'border-[#28e5f5]/20 bg-[#020a0d] text-[#5e9ea7]'
                      }`}
                    >
                      <div className="flex items-center justify-between font-mono text-[10px]">
                        <span>{String(stage.index + 1).padStart(2, '0')} · {stage.code}</span>
                        {done && <CheckCircle2 className="h-3 w-3 text-[#4ade80]" aria-hidden="true" />}
                      </div>
                      <span className="truncate font-display text-xs font-bold">{stage.label}</span>
                    </div>
                  );
                })}
              </div>

              <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
                {/* Left: Animated Boot Button / FTDI Jumper Wiring + Sector Matrix */}
                <div className="flex flex-col gap-3 lg:col-span-6">
                  <ProgrammingSim
                    board={selectedBoard}
                    activeStage={activeStage}
                    isFlashing={isFlashing}
                    progress={progress}
                    hasCompleted={hasCompleted}
                  />

                  {/* Live Flash Sector Memory Matrix (64 sectors lighting up in real-time) */}
                  <div className="flex flex-col gap-1.5 border border-[#28e5f5]/35 bg-[#020a0d] p-3">
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span className="text-[#8df4ff]">FLASH MEMORY SECTOR MATRIX</span>
                      <span className="tabular-nums text-[#ff9c6e]">
                        {filledBlocks} / {SECTOR_COUNT} BLOCKS
                      </span>
                    </div>
                    <div className="grid grid-cols-16 gap-1" aria-hidden="true">
                      {Array.from({length: SECTOR_COUNT}).map((_, i) => {
                        const written = i < filledBlocks;
                        const active = isFlashing && i === filledBlocks;
                        return (
                          <span
                            key={i}
                            className={`h-2.5 border transition-colors duration-150 ${
                              written
                                ? hasCompleted
                                  ? 'animate-block-flash border-[#4ade80] bg-[#4ade80]/75'
                                  : 'animate-block-flash border-[#28e5f5] bg-[#28e5f5]/75'
                                : active
                                  ? 'border-[#ff7a3d] bg-[#ff7a3d]/80'
                                  : 'border-[#28e5f5]/18 bg-[#041419]'
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>

                  {/* Control Buttons */}
                  <div className="flex flex-wrap items-center gap-2.5">
                    {isFlashing ? (
                      <button
                        type="button"
                        onClick={onAbortFlash}
                        className="chamfer-sm inline-flex flex-1 items-center justify-center gap-2 border border-[#ff3e3a] bg-[#3a1212] px-4 py-3 font-display text-sm font-bold text-[#ffb0ad] hover:bg-[#521818] cursor-pointer"
                      >
                        <Square className="h-4 w-4" aria-hidden="true" />
                        <span>Abort Install</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleStartInstall('auto')}
                          className="chamfer-sm inline-flex flex-1 items-center justify-center gap-2 border border-[#28e5f5] bg-[#28e5f5] px-4 py-3 font-display text-sm font-bold text-[#021217] hover:bg-[#8df4ff] cursor-pointer"
                        >
                          <Zap className="h-4 w-4" aria-hidden="true" />
                          <span>{hasCompleted ? 'Flash Again' : 'Start Install'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={onEraseChip}
                          disabled={!connectedChip}
                          className="chamfer-sm inline-flex items-center justify-center gap-1.5 border border-[#28e5f5]/40 bg-[#061f27] px-3.5 py-3 font-mono text-xs text-[#c5f6fc] disabled:opacity-40 cursor-pointer"
                        >
                          <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Erase</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPhase('firmware')}
                          className="chamfer-sm inline-flex items-center justify-center gap-1.5 border border-[#28e5f5]/35 bg-[#031015] px-3.5 py-3 font-mono text-xs text-[#8bc9d1] hover:text-[#e8fcff] cursor-pointer"
                        >
                          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Change File</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Right: Live Serial Console */}
                <div className="flex flex-col lg:col-span-6">
                  <SerialTerminal
                    firmware={firmware}
                    logs={logs}
                    onClear={onClearLogs}
                    progress={progress}
                    statusLabel={statusLabel}
                    isFlashing={isFlashing}
                  />
                </div>
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Bottom-right Cyberpunk keybind hints matching reference screenshot */}
      <div className="flex flex-wrap items-center justify-end gap-5 px-1 font-mono text-xs text-[#ff9c6e]">
        <span className="inline-flex items-center gap-1.5">
          <span>Step Back</span>
          <span className="keycap">C</span>
        </span>
      </div>
    </main>
  );
}
