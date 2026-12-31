// SPDX-License-Identifier: Apache-2.0
// Datasheet-accurate ESP32 board schematic with FIXED physical pins and accurate multi-module
// shared-bus wiring (power rails, SPI SCK/MOSI/MISO, unique CS pins, I2C SDA/SCL, conflict checks).

import {useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  Cable,
  Check,
  Copy,
  ExternalLink,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {EspChipTarget} from '../utils/espEmuBridge';
import type {ProjectPart} from '../utils/projectFormat';
import {
  BUILTIN_BOARDS,
  BUILTIN_MODULES,
  computeMultiModuleWiring,
  type BoardSpec,
  type ModuleSpec,
  type MultiModuleConnection,
  type MultiModuleWiringPlan,
  type PinSpec,
} from '../utils/hardwareCatalog';
import type {DebugPacketStep} from '../utils/moduleCodeGen';

export interface StudioBoardPanelProps {
  chip: EspChipTarget;
  parts: ProjectPart[];
  pinOutputs: Record<number, 0 | 1>;
  buttonPressedPins: Record<number, boolean>;
  activeBuzzer: {pin: number; freq: number; duty: number} | null;
  emulatedMs: number;
  isRunning: boolean;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onToggleButtonPin: (pin: number, pressed: boolean) => void;
  boards?: BoardSpec[];
  modules?: ModuleSpec[];
  selectedBoardId?: string;
  onSelectBoardId?: (boardId: string) => void;
  attachedModuleIds?: string[];
  onChangeModuleIds?: (moduleIds: string[]) => void;
  onOpenHardwareLibrary?: () => void;
  /** Optional shared wiring plan computed by parent so codegen/debugger/diagram share identical locked pins */
  wiringPlanOverride?: MultiModuleWiringPlan | null;
  /** Optional active live-debugger step animated across the exact physical jumper wire */
  activeDebugStep?: DebugPacketStep | null;
}

function pinDotColor(pin: PinSpec): string {
  if (pin.roles.includes('power')) return pin.voltage.includes('5V') ? '#ef4444' : '#f97316';
  if (pin.roles.includes('ground')) return '#64748b';
  if (pin.strapping) return '#facc15';
  if (pin.inputOnly) return '#c084fc';
  if (pin.roles.includes('spi-sck') || pin.roles.includes('spi-mosi') || pin.roles.includes('spi-miso') || pin.roles.includes('spi-cs')) {
    return '#38bdf8';
  }
  if (pin.roles.includes('i2c-sda') || pin.roles.includes('i2c-scl')) return '#4ade80';
  return '#28e5f5';
}

function compactPinLabel(pin: PinSpec): string {
  if (pin.gpio !== null && pin.gpio !== undefined) return `G${pin.gpio}`;
  return pin.name.slice(0, 4);
}

interface PlacedModuleBox {
  module: ModuleSpec;
  side: 'left' | 'right';
  x: number;
  y: number;
  width: number;
  height: number;
  pinCoords: Record<number, {x: number; y: number}>;
}

export function StudioBoardPanel({
  chip,
  parts,
  pinOutputs,
  buttonPressedPins,
  activeBuzzer,
  emulatedMs,
  isRunning,
  soundEnabled,
  onToggleSound,
  onToggleButtonPin,
  boards = BUILTIN_BOARDS,
  modules = BUILTIN_MODULES,
  selectedBoardId,
  onSelectBoardId,
  attachedModuleIds,
  onChangeModuleIds,
  onOpenHardwareLibrary,
  wiringPlanOverride,
  activeDebugStep = null,
}: StudioBoardPanelProps) {
  const [internalBoardId, setInternalBoardId] = useState<string>('');
  const [internalModuleIds, setInternalModuleIds] = useState<string[]>([]);
  const [wiringView, setWiringView] = useState<'diagram' | 'table'>('diagram');
  const [hoveredPin, setHoveredPin] = useState<PinSpec | null>(null);
  const [focusedModuleId, setFocusedModuleId] = useState<string | null>(null);
  const [hoveredWire, setHoveredWire] = useState<MultiModuleConnection | null>(null);
  const [copiedSnippet, setCopiedSnippet] = useState<'py' | 'cpp' | null>(null);

  // Store locked pin assignments per board id so adding/removing modules never shifts existing module pins!
  const lockedAssignmentsByBoardRef = useRef<Record<string, Record<string, string>>>({});

  const activeBoard = useMemo(() => {
    const id = selectedBoardId ?? internalBoardId;
    if (id) {
      const exact = boards.find((b) => b.id === id);
      if (exact) return exact;
    }
    return boards.find((b) => b.chip === chip) ?? boards[0] ?? BUILTIN_BOARDS[0];
  }, [boards, chip, internalBoardId, selectedBoardId]);

  const activeModuleIds = attachedModuleIds ?? internalModuleIds;
  const attachedModules = useMemo(
    () =>
      activeModuleIds
        .map((id) => modules.find((m) => m.id === id))
        .filter((m): m is ModuleSpec => Boolean(m)),
    [activeModuleIds, modules],
  );

  const wiringPlan = useMemo(() => {
    if (wiringPlanOverride !== undefined) return wiringPlanOverride;
    if (attachedModules.length === 0) {
      lockedAssignmentsByBoardRef.current[activeBoard.id] = {};
      return null;
    }
    const prevLocks = lockedAssignmentsByBoardRef.current[activeBoard.id] ?? {};
    const plan = computeMultiModuleWiring(activeBoard, attachedModules, prevLocks);
    lockedAssignmentsByBoardRef.current[activeBoard.id] = plan.assignmentMap;
    return plan;
  }, [activeBoard, attachedModules, wiringPlanOverride]);

  const leds = parts.filter((p) => p.kind === 'led' || p.kind === 'rgb-led');
  const buttons = parts.filter((p) => p.kind === 'button');
  const buzzers = parts.filter((p) => p.kind === 'buzzer');
  const ledGpio = activeBoard.builtinLedGpio ?? 8;
  const mainLedOn = (pinOutputs[ledGpio] ?? pinOutputs[8] ?? 0) === 1;

  const availableToAdd = useMemo(
    () => modules.filter((m) => !activeModuleIds.includes(m.id)),
    [activeModuleIds, modules],
  );

  const handleBoardChange = (nextId: string) => {
    setInternalBoardId(nextId);
    setHoveredPin(null);
    setHoveredWire(null);
    onSelectBoardId?.(nextId);
  };

  const handleAddModule = (modId: string) => {
    if (!modId || activeModuleIds.includes(modId)) return;
    const next = [...activeModuleIds, modId];
    setInternalModuleIds(next);
    setFocusedModuleId(null);
    onChangeModuleIds?.(next);
  };

  const handleRemoveModule = (modId: string) => {
    const next = activeModuleIds.filter((id) => id !== modId);
    setInternalModuleIds(next);
    if (focusedModuleId === modId) setFocusedModuleId(null);
    setHoveredWire(null);
    onChangeModuleIds?.(next);
  };

  const handleClearModules = () => {
    setInternalModuleIds([]);
    setFocusedModuleId(null);
    setHoveredWire(null);
    lockedAssignmentsByBoardRef.current[activeBoard.id] = {};
    onChangeModuleIds?.([]);
  };

  const handleCopySnippet = async (lang: 'py' | 'cpp') => {
    if (!wiringPlan) return;
    const text = lang === 'py' ? wiringPlan.micropythonSnippet : wiringPlan.arduinoSnippet;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSnippet(lang);
      setTimeout(() => setCopiedSnippet(null), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  // =========================================================================
  // FIXED physical board geometry (NEVER shifts when modules are added!)
  // =========================================================================
  const hasModules = Boolean(wiringPlan && attachedModules.length > 0);
  const svgW = 460;
  const svgH = 224;
  const boardX = hasModules ? 160 : 130;
  const boardW = hasModules ? 140 : 200;
  const boardY = 12;
  const boardH = 196;
  const maxHeaderCount = Math.max(activeBoard.leftPins.length, activeBoard.rightPins.length, 1);
  const yStart = 32;
  const yEnd = 188;
  const yStep = maxHeaderCount > 1 ? (yEnd - yStart) / (maxHeaderCount - 1) : 0;

  // Lookup map for exact fixed board pin pad coordinates
  const boardPinCoords = useMemo(() => {
    const map = new Map<string, {x: number; y: number; side: 'left' | 'right'}>();
    activeBoard.leftPins.forEach((pin, idx) => {
      map.set(pin.name, {x: boardX, y: yStart + idx * yStep, side: 'left'});
    });
    activeBoard.rightPins.forEach((pin, idx) => {
      map.set(pin.name, {x: boardX + boardW, y: yStart + idx * yStep, side: 'right'});
    });
    return map;
  }, [activeBoard.leftPins, activeBoard.rightPins, boardW, boardX, yStep]);

  // Place attached modules into balanced left & right rails without ever moving board pins
  const placedModules = useMemo<PlacedModuleBox[]>(() => {
    if (!hasModules) return [];
    const rightMods: ModuleSpec[] = [];
    const leftMods: ModuleSpec[] = [];
    attachedModules.forEach((m, idx) => {
      if (idx % 2 === 0) rightMods.push(m);
      else leftMods.push(m);
    });

    const layoutRail = (list: ModuleSpec[], side: 'left' | 'right'): PlacedModuleBox[] => {
      if (list.length === 0) return [];
      const gap = 8;
      const totalH = boardH;
      const x = side === 'left' ? 6 : 352;
      const width = 102;
      const weights = list.map((m) => Math.max(3, m.pins.length) + 1.8);
      const totalWeight = weights.reduce((a, b) => a + b, 0);
      let cursorY = boardY;

      return list.map((mod, idx) => {
        const share = ((totalH - gap * (list.length - 1)) * weights[idx]) / totalWeight;
        const height = Math.max(46, share);
        const pinCoords: Record<number, {x: number; y: number}> = {};
        const pTop = cursorY + 22;
        const pBottom = cursorY + height - 8;
        const count = mod.pins.length;
        mod.pins.forEach((_, pIdx) => {
          const py = count > 1 ? pTop + (pIdx * (pBottom - pTop)) / (count - 1) : (pTop + pBottom) / 2;
          pinCoords[pIdx] = {
            x: side === 'left' ? x + width : x,
            y: py,
          };
        });
        const box: PlacedModuleBox = {module: mod, side, x, y: cursorY, width, height, pinCoords};
        cursorY += height + gap;
        return box;
      });
    };

    return [...layoutRail(leftMods, 'left'), ...layoutRail(rightMods, 'right')];
  }, [attachedModules, boardH, boardY, hasModules]);

  const placedModuleMap = useMemo(
    () => new Map(placedModules.map((b) => [b.module.id, b])),
    [placedModules],
  );

  // Split wires into back-routed (cross-side behind PCB) and front-routed (same-side open channel)
  const wirePaths = useMemo(() => {
    if (!wiringPlan) return {front: [], back: []};
    const front: Array<{conn: MultiModuleConnection; d: string; isActive: boolean; isDimmed: boolean}> = [];
    const back: Array<{conn: MultiModuleConnection; d: string; isActive: boolean; isDimmed: boolean}> = [];

    for (const conn of wiringPlan.connections) {
      const bp = boardPinCoords.get(conn.boardPin.name);
      const box = placedModuleMap.get(conn.moduleId);
      const mp = box?.pinCoords[conn.modulePinIndex];
      if (!bp || !mp || !box) continue;

      const sameSide = bp.side === box.side;
      const dx = Math.abs(mp.x - bp.x);
      const c1x = bp.side === 'left' ? bp.x - Math.max(18, dx * 0.45) : bp.x + Math.max(18, dx * 0.45);
      const c2x = box.side === 'left' ? mp.x + Math.max(18, dx * 0.45) : mp.x - Math.max(18, dx * 0.45);
      const d = sameSide
        ? `M${bp.x} ${bp.y} C ${c1x} ${bp.y}, ${c2x} ${mp.y}, ${mp.x} ${mp.y}`
        : `M${bp.x} ${bp.y} C ${bp.side === 'left' ? bp.x - 22 : bp.x + 22} ${bp.y}, ${box.side === 'left' ? mp.x + 22 : mp.x - 22} ${mp.y}, ${mp.x} ${mp.y}`;

      const pinMatchesHover = hoveredPin !== null && hoveredPin.name === conn.boardPin.name;
      const modMatchesFocus = focusedModuleId !== null && focusedModuleId === conn.moduleId;
      const wireMatchesHover = hoveredWire !== null && hoveredWire.id === conn.id;
      const debugMatchesWire =
        activeDebugStep !== null &&
        activeDebugStep.moduleId === conn.moduleId &&
        activeDebugStep.pinName === conn.modulePin.name;
      const debugMatchesMod =
        activeDebugStep !== null && activeDebugStep.moduleId === conn.moduleId;
      const hasAnyHighlight =
        hoveredWire !== null || hoveredPin !== null || focusedModuleId !== null || activeDebugStep !== null;
      const isActive = wireMatchesHover || pinMatchesHover || modMatchesFocus || debugMatchesWire || (debugMatchesMod && activeDebugStep?.phase === 'action');
      const isDimmed = hasAnyHighlight && !isActive && !debugMatchesMod;

      const entry = {conn, d, isActive, isDimmed};
      if (sameSide) front.push(entry);
      else back.push(entry);
    }

    return {front, back};
  }, [activeDebugStep, boardPinCoords, focusedModuleId, hoveredPin, hoveredWire, placedModuleMap, wiringPlan]);

  // Animated packet bead geometry for the active debugger frame
  const debugPacketVisual = useMemo(() => {
    if (!activeDebugStep || !wiringPlan) return null;
    const conn = wiringPlan.connections.find(
      (c) =>
        c.moduleId === activeDebugStep.moduleId &&
        c.modulePin.name === activeDebugStep.pinName,
    );
    if (!conn) return null;
    const bp = boardPinCoords.get(conn.boardPin.name);
    const box = placedModuleMap.get(conn.moduleId);
    const mp = box?.pinCoords[conn.modulePinIndex];
    if (!bp || !mp || !box) return null;

    // Direction: board -> module OR module -> board
    const start = activeDebugStep.direction === 'board-to-module' ? bp : mp;
    const end = activeDebugStep.direction === 'board-to-module' ? mp : bp;
    const midX = (start.x + end.x) / 2;
    const pathD = `M${start.x} ${start.y} C ${midX} ${start.y}, ${midX} ${end.y}, ${end.x} ${end.y}`;
    const labelW = Math.max(58, activeDebugStep.label.length * 4.8 + 14);
    const pillX = Math.max(6, Math.min(svgW - labelW - 6, boardX + boardW / 2 - labelW / 2));
    const pillY = 1;
    return {
      key: activeDebugStep.id,
      pathD,
      start,
      end,
      color: activeDebugStep.wireColor,
      label: activeDebugStep.label,
      labelW,
      midX: pillX + labelW / 2,
      midY: pillY + 14,
      pillX,
      pillY,
    };
  }, [activeDebugStep, boardPinCoords, placedModuleMap, wiringPlan]);

  const pinUsageList = hoveredPin && wiringPlan ? wiringPlan.boardPinUsage[hoveredPin.name] ?? [] : [];

  return (
    <div
      data-testid="studio-board-panel"
      data-led-gpio8={mainLedOn ? 'on' : 'off'}
      data-board-id={activeBoard.id}
      data-module-count={attachedModules.length}
      className="flex h-full flex-col gap-2 bg-[#020a0d] p-3"
    >
      {/* Top control row */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs text-[#7adbe6]">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <label htmlFor="studio-board-select" className="sr-only">
            Board pinout variant
          </label>
          <select
            id="studio-board-select"
            value={activeBoard.id}
            onChange={(e) => handleBoardChange(e.target.value)}
            className="border border-[#28e5f5]/35 bg-[#041419] px-2 py-1 font-mono text-[11px] font-semibold text-[#e8fcff] focus:border-[#28e5f5] focus:outline-none"
          >
            {boards.map((b) => (
              <option key={b.id} value={b.id}>
                {b.shortName}
              </option>
            ))}
          </select>

          <label htmlFor="studio-module-select" className="sr-only">
            Add module to board
          </label>
          <select
            id="studio-module-select"
            value=""
            onChange={(e) => handleAddModule(e.target.value)}
            className="max-w-[155px] border border-[#28e5f5]/35 bg-[#041419] px-2 py-1 font-mono text-[11px] text-[#8df4ff] focus:border-[#28e5f5] focus:outline-none"
          >
            <option value="">
              {attachedModules.length === 0 ? '+ Add module…' : '+ Add another…'}
            </option>
            {availableToAdd.map((m) => (
              <option key={m.id} value={m.id}>
                {m.shortName} ({m.bus})
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          {wiringPlan && (
            <button
              type="button"
              onClick={() => setWiringView((v) => (v === 'diagram' ? 'table' : 'diagram'))}
              className="inline-flex cursor-pointer items-center gap-1 border border-[#28e5f5]/30 bg-[#041419] px-2 py-1 font-mono text-[11px] text-[#c5f6fc] hover:border-[#28e5f5]"
            >
              <Cable className="h-3 w-3 text-[#28e5f5]" aria-hidden="true" />
              <span>{wiringView === 'diagram' ? 'Table' : 'Diagram'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleSound}
            aria-label={soundEnabled ? 'Mute buzzer audio' : 'Enable buzzer audio'}
            className="inline-flex cursor-pointer items-center gap-1 border border-[#28e5f5]/30 bg-[#041419] px-2 py-1 font-mono text-[11px] text-[#c5f6fc] hover:border-[#28e5f5]"
          >
            {soundEnabled ? (
              <Volume2 className="h-3 w-3 text-[#28e5f5]" aria-hidden="true" />
            ) : (
              <VolumeX className="h-3 w-3 text-[#66b2bd]" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Attached modules bar (removable chips — click to focus module's wires) */}
      {attachedModules.length > 0 && (
        <div className="flex flex-wrap items-center gap-1" aria-label="Attached modules">
          {attachedModules.map((mod) => {
            const focused = focusedModuleId === mod.id;
            return (
              <span
                key={mod.id}
                className={`inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                  focused
                    ? 'border-[#28e5f5] bg-[#28e5f5]/20 text-[#e8fcff]'
                    : 'border-[#28e5f5]/30 bg-[#041419] text-[#8df4ff]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setFocusedModuleId((prev) => (prev === mod.id ? null : mod.id))}
                  className="cursor-pointer whitespace-nowrap"
                  title={`Highlight ${mod.name} wires`}
                >
                  {mod.shortName}
                </button>
                <button
                  type="button"
                  onClick={() => handleRemoveModule(mod.id)}
                  aria-label={`Remove ${mod.shortName}`}
                  className="cursor-pointer text-[#66b2bd] hover:text-[#ff9c9a]"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </span>
            );
          })}
          {attachedModules.length > 1 && (
            <button
              type="button"
              onClick={handleClearModules}
              className="ml-auto cursor-pointer font-mono text-[10px] text-[#66b2bd] hover:text-[#e8fcff]"
            >
              Clear
            </button>
          )}
        </div>
      )}

      {/* Main FIXED-PIN PCB + Multi-Module Wiring Canvas */}
      <div className="relative flex min-h-0 flex-1 flex-col justify-between overflow-hidden border border-[#28e5f5]/25 bg-[#031015] p-2">
        <div className="cyber-grid pointer-events-none absolute inset-0 opacity-50" />

        <div className="relative z-10 flex min-h-0 flex-1 flex-col justify-center">
          {(wiringView === 'diagram' || !wiringPlan) && (
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="mx-auto max-h-[230px] w-full"
              role="img"
              aria-label={
                hasModules
                  ? `${activeBoard.name} fixed pinout wired to ${attachedModules.map((m) => m.shortName).join(', ')}`
                  : `${activeBoard.name} datasheet-accurate pinout schematic`
              }
            >
              {/* 1. Cross-side jumper wires tucked neatly behind PCB */}
              {wirePaths.back.map(({conn, d, isActive, isDimmed}) => (
                <path
                  key={`back-${conn.id}`}
                  d={d}
                  fill="none"
                  stroke={conn.conflict ? '#ef4444' : conn.color}
                  strokeWidth={isActive ? 2.6 : 1.3}
                  strokeDasharray={conn.sharedBus ? undefined : '4 2'}
                  opacity={isDimmed ? 0.1 : isActive ? 0.95 : 0.4}
                  className="cursor-pointer transition-opacity"
                  onMouseEnter={() => setHoveredWire(conn)}
                  onMouseLeave={() => setHoveredWire(null)}
                />
              ))}

              {/* 2. Center FIXED Physical Board PCB */}
              <rect
                x={boardX}
                y={boardY}
                width={boardW}
                height={boardH}
                rx="7"
                fill="#07222b"
                stroke="#28e5f5"
                strokeOpacity="0.5"
                strokeWidth="1.4"
              />

              {/* PCB RF shield center */}
              <rect
                x={boardX + (hasModules ? 34 : 50)}
                y={48}
                width={hasModules ? 72 : 100}
                height={88}
                rx="4"
                fill="#0f2c36"
                stroke="#7adbe6"
                strokeOpacity="0.32"
                strokeWidth="1"
              />
              <text
                x={boardX + boardW / 2}
                y={78}
                textAnchor="middle"
                fill="#e8fcff"
                fontSize={hasModules ? '9' : '11'}
                fontFamily="JetBrains Mono, monospace"
                fontWeight="700"
              >
                {activeBoard.chip.toUpperCase()}
              </text>
              <text
                x={boardX + boardW / 2}
                y={93}
                textAnchor="middle"
                fill="#7adbe6"
                fontSize={hasModules ? '6.6' : '7.8'}
                fontFamily="JetBrains Mono, monospace"
              >
                {activeBoard.clockMhz}MHz · {activeBoard.logicVoltage}
              </text>

              {/* Status LED inside RF area */}
              <circle
                cx={boardX + boardW / 2}
                cy={118}
                r={mainLedOn ? 10 : 5.5}
                fill={mainLedOn ? '#28e5f5' : 'transparent'}
                opacity={mainLedOn ? 0.3 : 0}
              />
              <circle
                cx={boardX + boardW / 2}
                cy={118}
                r="4.5"
                fill={mainLedOn ? '#28e5f5' : '#13313a'}
                stroke={mainLedOn ? '#e8fcff' : '#3d747d'}
                strokeWidth="1.2"
              />

              {/* Antenna meander */}
              <path
                d={`M${boardX + boardW / 2 - 22} 35 L${boardX + boardW / 2 - 22} 24 L${boardX + boardW / 2 - 12} 24 L${boardX + boardW / 2 - 12} 35 L${boardX + boardW / 2 - 2} 35 L${boardX + boardW / 2 - 2} 24 L${boardX + boardW / 2 + 8} 24 L${boardX + boardW / 2 + 8} 35 L${boardX + boardW / 2 + 18} 35`}
                fill="none"
                stroke="#d9b25f"
                strokeWidth="1.4"
              />

              {/* USB connector */}
              <rect
                x={boardX + boardW / 2 - 28}
                y={191}
                width="56"
                height="18"
                rx="3"
                fill="#465861"
                stroke="#8ab0ba"
                strokeWidth="1"
              />
              <text
                x={boardX + boardW / 2}
                y={203}
                textAnchor="middle"
                fill="#e8fcff"
                fontSize="7"
                fontFamily="JetBrains Mono, monospace"
              >
                {activeBoard.usbConnector}
              </text>

              {/* FIXED Left Header Pins (never reordered!) */}
              {activeBoard.leftPins.map((pin, idx) => {
                const y = yStart + idx * yStep;
                const usage = wiringPlan?.boardPinUsage[pin.name] ?? [];
                const isShared = usage.length > 1;
                const isUsed = usage.length > 0;
                const isLedActive = pin.gpio === ledGpio && mainLedOn;
                const isBtnActive = pin.gpio !== null && pin.gpio !== undefined && Boolean(buttonPressedPins[pin.gpio]);
                const active = hoveredPin?.name === pin.name;

                return (
                  <g
                    key={`l-${pin.num}-${pin.name}`}
                    onMouseEnter={() => setHoveredPin(pin)}
                    onMouseLeave={() => setHoveredPin(null)}
                    className="cursor-pointer"
                  >
                    {isShared && (
                      <circle
                        cx={boardX}
                        cy={y}
                        r="6.2"
                        fill="none"
                        stroke="#28e5f5"
                        strokeOpacity="0.85"
                        strokeWidth="1"
                      />
                    )}
                    <circle
                      cx={boardX}
                      cy={y}
                      r="3.8"
                      fill={isLedActive ? '#28e5f5' : isBtnActive ? '#4ade80' : isUsed ? usage[0].color : '#d9b25f'}
                      stroke={active ? '#ffffff' : '#021217'}
                      strokeWidth="1"
                    />
                    {!hasModules ? (
                      <>
                        <circle cx={boardX + 12} cy={y} r="2.2" fill={pinDotColor(pin)} />
                        <text
                          x={boardX - 10}
                          y={y + 3.2}
                          textAnchor="end"
                          fill={active ? '#ffffff' : '#b9e8ef'}
                          fontSize="9.2"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {pin.name}
                        </text>
                        <text
                          x={boardX + 19}
                          y={y + 2.8}
                          textAnchor="start"
                          fill="#66b2bd"
                          fontSize="7.2"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {pin.strapping ? 'STR' : pin.inputOnly ? 'IN' : compactPinLabel(pin)}
                        </text>
                      </>
                    ) : (
                      <text
                        x={boardX + 7}
                        y={y + 2.8}
                        textAnchor="start"
                        fill={active ? '#ffffff' : isUsed ? '#e8fcff' : '#5f9ea7'}
                        fontSize="7.4"
                        fontFamily="JetBrains Mono, monospace"
                        fontWeight={isUsed ? '600' : '400'}
                      >
                        {compactPinLabel(pin)}
                        {isShared ? '·' : ''}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* FIXED Right Header Pins (never reordered!) */}
              {activeBoard.rightPins.map((pin, idx) => {
                const y = yStart + idx * yStep;
                const usage = wiringPlan?.boardPinUsage[pin.name] ?? [];
                const isShared = usage.length > 1;
                const isUsed = usage.length > 0;
                const isBuzActive = pin.gpio !== null && activeBuzzer !== null && activeBuzzer.pin === pin.gpio && activeBuzzer.duty > 0;
                const active = hoveredPin?.name === pin.name;

                return (
                  <g
                    key={`r-${pin.num}-${pin.name}`}
                    onMouseEnter={() => setHoveredPin(pin)}
                    onMouseLeave={() => setHoveredPin(null)}
                    className="cursor-pointer"
                  >
                    {isShared && (
                      <circle
                        cx={boardX + boardW}
                        cy={y}
                        r="6.2"
                        fill="none"
                        stroke="#28e5f5"
                        strokeOpacity="0.85"
                        strokeWidth="1"
                      />
                    )}
                    <circle
                      cx={boardX + boardW}
                      cy={y}
                      r="3.8"
                      fill={isBuzActive ? '#ff7a3d' : isUsed ? usage[0].color : '#d9b25f'}
                      stroke={active ? '#ffffff' : '#021217'}
                      strokeWidth="1"
                    />
                    {!hasModules ? (
                      <>
                        <circle cx={boardX + boardW - 12} cy={y} r="2.2" fill={pinDotColor(pin)} />
                        <text
                          x={boardX + boardW + 10}
                          y={y + 3.2}
                          textAnchor="start"
                          fill={active ? '#ffffff' : '#b9e8ef'}
                          fontSize="9.2"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {pin.name}
                        </text>
                        <text
                          x={boardX + boardW - 19}
                          y={y + 2.8}
                          textAnchor="end"
                          fill="#66b2bd"
                          fontSize="7.2"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {pin.strapping ? 'STR' : pin.inputOnly ? 'IN' : pin.adc ? 'ADC' : compactPinLabel(pin)}
                        </text>
                      </>
                    ) : (
                      <text
                        x={boardX + boardW - 7}
                        y={y + 2.8}
                        textAnchor="end"
                        fill={active ? '#ffffff' : isUsed ? '#e8fcff' : '#5f9ea7'}
                        fontSize="7.4"
                        fontFamily="JetBrains Mono, monospace"
                        fontWeight={isUsed ? '600' : '400'}
                      >
                        {isShared ? '·' : ''}
                        {compactPinLabel(pin)}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* 3. Attached Module Cards (Left & Right Rails) */}
              {placedModules.map((box) => {
                const modFocused = focusedModuleId === box.module.id;
                const modDebugging = activeDebugStep?.moduleId === box.module.id;
                const dimmed =
                  (focusedModuleId !== null && !modFocused) ||
                  (activeDebugStep !== null && !modDebugging);
                return (
                  <g
                    key={box.module.id}
                    opacity={dimmed ? 0.35 : 1}
                    onMouseEnter={() => setFocusedModuleId(box.module.id)}
                    onMouseLeave={() => setFocusedModuleId(null)}
                    className="cursor-pointer transition-opacity"
                  >
                    <rect
                      x={box.x}
                      y={box.y}
                      width={box.width}
                      height={box.height}
                      rx="5"
                      fill={modDebugging ? '#102b36' : '#0b1f27'}
                      stroke={modDebugging ? '#ff7a3d' : modFocused ? '#28e5f5' : box.module.fiveVoltTolerant ? '#28e5f5' : '#f97316'}
                      strokeOpacity={modDebugging || modFocused ? 0.98 : 0.55}
                      strokeWidth={modDebugging ? 2 : modFocused ? 1.6 : 1.1}
                    />
                    <text
                      x={box.x + box.width / 2}
                      y={box.y + 11.5}
                      textAnchor="middle"
                      fill="#e8fcff"
                      fontSize="7.4"
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight="700"
                    >
                      {box.module.shortName.slice(0, 14)}
                    </text>

                    {box.module.pins.map((mPin, pIdx) => {
                      const pt = box.pinCoords[pIdx];
                      const conn = wiringPlan?.connections.find(
                        (c) => c.moduleId === box.module.id && c.modulePinIndex === pIdx,
                      );
                      const labelX = box.side === 'left' ? pt.x - 6 : pt.x + 6;
                      return (
                        <g key={`${box.module.id}-${mPin.name}-${pIdx}`}>
                          <circle cx={pt.x} cy={pt.y} r="2.8" fill={conn?.color ?? '#28e5f5'} stroke="#021217" strokeWidth="0.7" />
                          <text
                            x={labelX}
                            y={pt.y + 2.4}
                            textAnchor={box.side === 'left' ? 'end' : 'start'}
                            fill="#c5f6fc"
                            fontSize="6.7"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {mPin.name.slice(0, 6)}
                          </text>
                          {conn && (
                            <text
                              x={box.side === 'left' ? box.x + 5 : box.x + box.width - 5}
                              y={pt.y + 2.2}
                              textAnchor={box.side === 'left' ? 'start' : 'end'}
                              fill={conn.conflict ? '#ff7a7a' : '#66b2bd'}
                              fontSize="6"
                              fontFamily="JetBrains Mono, monospace"
                            >
                              {compactPinLabel(conn.boardPin)}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </g>
                );
              })}

              {/* 4. Same-side jumper wires in open routing channels (cleanly in front) */}
              {wirePaths.front.map(({conn, d, isActive, isDimmed}) => (
                <path
                  key={`front-${conn.id}`}
                  d={d}
                  fill="none"
                  stroke={conn.conflict ? '#ef4444' : conn.color}
                  strokeWidth={isActive ? 2.8 : 1.7}
                  opacity={isDimmed ? 0.14 : isActive ? 1 : 0.85}
                  className="cursor-pointer transition-opacity"
                  onMouseEnter={() => setHoveredWire(conn)}
                  onMouseLeave={() => setHoveredWire(null)}
                />
              ))}

              {/* 5. Live Debugger Animated Data Packet & Payload Tag */}
              {debugPacketVisual && (
                <g key={debugPacketVisual.key} pointerEvents="none">
                  <path
                    id={`dbg-path-${debugPacketVisual.key}`}
                    d={debugPacketVisual.pathD}
                    fill="none"
                    stroke={debugPacketVisual.color}
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    strokeDasharray="6 4"
                    opacity="0.92"
                  />
                  {/* Traveling glowing packet bead */}
                  <circle r="6" fill={debugPacketVisual.color} opacity="0.32">
                    <animateMotion dur="0.72s" repeatCount="indefinite" path={debugPacketVisual.pathD} />
                  </circle>
                  <circle r="3.4" fill="#ffffff" stroke={debugPacketVisual.color} strokeWidth="1.4">
                    <animateMotion dur="0.72s" repeatCount="indefinite" path={debugPacketVisual.pathD} />
                  </circle>
                  {/* Floating payload pill (top channel so ESP32C3 label stays clear) */}
                  <rect
                    x={debugPacketVisual.pillX}
                    y={debugPacketVisual.pillY}
                    width={debugPacketVisual.labelW}
                    height="14"
                    rx="3"
                    fill="#041419"
                    stroke={debugPacketVisual.color}
                    strokeWidth="1"
                  />
                  <text
                    x={debugPacketVisual.midX}
                    y={debugPacketVisual.pillY + 9.5}
                    textAnchor="middle"
                    fill="#e8fcff"
                    fontSize="6.6"
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight="700"
                  >
                    {debugPacketVisual.label}
                  </text>
                </g>
              )}
            </svg>
          )}

          {/* Table View: Grouped multi-module wiring plan + combined MicroPython/Arduino snippet */}
          {wiringPlan && wiringView === 'table' && (
            <div className="custom-scroll flex max-h-[218px] flex-col gap-2 overflow-y-auto text-[11px]">
              {wiringPlan.conflicts.length > 0 && (
                <div className="border border-[#ef4444]/60 bg-[#2a1010] px-2 py-1.5 text-[#ffb4b4]">
                  {wiringPlan.conflicts.map((c, idx) => (
                    <div key={idx}>{c}</div>
                  ))}
                </div>
              )}
              {wiringPlan.modules.map((summary) => (
                <div key={summary.module.id} className="border border-[#28e5f5]/20 bg-[#041419] px-2 py-1.5">
                  <div className="mb-1 flex items-center justify-between font-mono text-[11px] font-semibold text-[#e8fcff]">
                    <span>{summary.module.name}</span>
                    <span className="text-[10px] font-normal text-[#7adbe6]">
                      {summary.module.bus} · {summary.module.logicVoltage}
                    </span>
                  </div>
                  <table className="w-full border-collapse font-mono text-[10px]">
                    <tbody className="divide-y divide-[#28e5f5]/10">
                      {summary.connections.map((c) => (
                        <tr key={c.id} className="text-[#c5f6fc]">
                          <td className="w-1/4 py-0.5 pr-2">
                            <span
                              aria-hidden="true"
                              className="mr-1 inline-block h-2 w-2 rounded-full"
                              style={{backgroundColor: c.color}}
                            />
                            {c.modulePin.name}
                          </td>
                          <td className="w-1/4 py-0.5 pr-2 text-[#8df4ff]">{c.boardPin.name}</td>
                          <td className="py-0.5 text-[#92cad2]">
                            {c.conflict ? (
                              <span className="text-[#ff9c9a]">{c.conflict}</span>
                            ) : c.warning ? (
                              <span className="text-[#ffb085]">{c.warning}</span>
                            ) : c.sharedWithCount > 1 ? (
                              <span>{c.signalLabel} · shared ×{c.sharedWithCount}</span>
                            ) : (
                              c.signalLabel
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => void handleCopySnippet('py')}
                  className="inline-flex cursor-pointer items-center gap-1 border border-[#28e5f5]/35 bg-[#041419] px-2 py-1 font-mono text-[10px] text-[#c5f6fc] hover:border-[#28e5f5]"
                >
                  {copiedSnippet === 'py' ? <Check className="h-3 w-3 text-[#4ade80]" /> : <Copy className="h-3 w-3" />}
                  Copy all MicroPython pins
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopySnippet('cpp')}
                  className="inline-flex cursor-pointer items-center gap-1 border border-[#28e5f5]/35 bg-[#041419] px-2 py-1 font-mono text-[10px] text-[#c5f6fc] hover:border-[#28e5f5]"
                >
                  {copiedSnippet === 'cpp' ? <Check className="h-3 w-3 text-[#4ade80]" /> : <Copy className="h-3 w-3" />}
                  Copy all Arduino pins
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Datasheet inspector / bus-sharing / conflict strip */}
        <div className="relative z-10 mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[#28e5f5]/15 pt-1 text-[10.5px]">
          <div className="min-w-0 flex-1 break-words font-mono text-[#7adbe6]">
            {hoveredWire ? (
              <span>
                {hoveredWire.moduleShortName} {hoveredWire.modulePin.name} → {hoveredWire.boardPin.name} ({hoveredWire.signalLabel}
                {hoveredWire.sharedWithCount > 1 ? `, shared ×${hoveredWire.sharedWithCount}` : ''})
              </span>
            ) : hoveredPin ? (
              <span>
                {hoveredPin.name} · {hoveredPin.voltage}
                {pinUsageList.length > 0
                  ? ` · Used by ${pinUsageList.map((u) => `${u.moduleShortName}(${u.pinName})`).join(', ')}`
                  : hoveredPin.strapping
                    ? ' · STRAPPING'
                    : hoveredPin.notes
                      ? ` — ${hoveredPin.notes}`
                      : ''}
              </span>
            ) : wiringPlan && wiringPlan.conflicts.length > 0 ? (
              <span className="inline-flex items-center gap-1 text-[#ff9c9a]">
                <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                {wiringPlan.conflicts[0]}
              </span>
            ) : wiringPlan && wiringPlan.warnings.length > 0 ? (
              <span className="inline-flex items-center gap-1 text-[#ffb085]">
                <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                {wiringPlan.warnings[0]}
              </span>
            ) : (
              <span>
                {isRunning ? 'Running' : 'Ready'} · {emulatedMs} ms · Board pins locked &amp; datasheet-accurate
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2 font-mono">
            <a
              href={
                (attachedModules.length > 0
                  ? attachedModules[attachedModules.length - 1].datasheetUrl
                  : activeBoard.datasheetUrl) || activeBoard.datasheetUrl
              }
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[#8df4ff] hover:underline"
            >
              <span>Datasheet</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
            {onOpenHardwareLibrary && (
              <button
                type="button"
                onClick={onOpenHardwareLibrary}
                className="cursor-pointer text-[#66b2bd] hover:text-[#e8fcff]"
              >
                + Library
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Clickable Onboard Parts Tray */}
      <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-3">
        {leds.map((led) => {
          const isOn = (pinOutputs[led.pin] ?? 0) === 1;
          const color = led.color ?? '#28e5f5';
          return (
            <div
              key={led.id}
              data-testid={`part-led-${led.pin}`}
              data-state={isOn ? 'on' : 'off'}
              className="flex min-h-[52px] flex-col justify-between border border-[#28e5f5]/25 bg-[#041419] px-2.5 py-1.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-semibold text-[#e8fcff]">{led.label}</span>
                <span
                  aria-hidden="true"
                  className="h-3 w-3 shrink-0 rounded-full border border-white/25"
                  style={{
                    backgroundColor: isOn ? color : '#112930',
                    boxShadow: isOn ? `0 0 10px ${color}` : 'none',
                  }}
                />
              </div>
              <div className="whitespace-nowrap font-mono text-[11px] text-[#7adbe6]">
                GPIO{led.pin} · {isOn ? 'HIGH' : 'LOW'}
              </div>
            </div>
          );
        })}

        {buttons.map((btn) => {
          const pressed = Boolean(buttonPressedPins[btn.pin]);
          return (
            <button
              key={btn.id}
              type="button"
              data-testid={`part-button-${btn.pin}`}
              aria-pressed={pressed}
              onClick={() => onToggleButtonPin(btn.pin, !pressed)}
              className={`flex min-h-[52px] cursor-pointer flex-col justify-between border px-2.5 py-1.5 text-left text-xs transition-colors ${
                pressed
                  ? 'border-[#28e5f5] bg-[#28e5f5]/20 text-[#e8fcff]'
                  : 'border-[#28e5f5]/40 bg-[#041419] text-[#c5f6fc] hover:border-[#28e5f5]'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="truncate font-semibold">{btn.label}</span>
                <span className="shrink-0 font-mono text-[10px] font-semibold text-[#28e5f5]">
                  {pressed ? 'ON' : 'TAP'}
                </span>
              </div>
              <div className="whitespace-nowrap font-mono text-[11px] text-[#7adbe6]">
                GPIO{btn.pin} · {pressed ? 'Pressed' : 'Released'}
              </div>
            </button>
          );
        })}

        {buzzers.map((buz) => {
          const buzzing = activeBuzzer && activeBuzzer.pin === buz.pin && activeBuzzer.duty > 0;
          return (
            <div
              key={buz.id}
              data-testid={`part-buzzer-${buz.pin}`}
              data-state={buzzing ? 'active' : 'silent'}
              className={`flex min-h-[52px] flex-col justify-between border px-2.5 py-1.5 text-xs ${
                buzzing
                  ? 'border-[#ff7a3d]/70 bg-[#2a160c] text-[#ffe1cf]'
                  : 'border-[#28e5f5]/25 bg-[#041419] text-[#c5f6fc]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-semibold">{buz.label}</span>
                <Volume2
                  className={`h-3.5 w-3.5 shrink-0 ${buzzing ? 'text-[#ff7a3d]' : 'text-[#3c6e77]'}`}
                  aria-hidden="true"
                />
              </div>
              <div className="whitespace-nowrap font-mono text-[11px] tabular-nums text-[#7adbe6]">
                GPIO{buz.pin} · {buzzing ? `${activeBuzzer.freq} Hz` : 'Silent'}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
