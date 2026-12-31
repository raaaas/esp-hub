// SPDX-License-Identifier: Apache-2.0
// ESPHub Studio — unified workspace for Plan 1 (CodeMirror + MicroPython + raw REPL + clickable parts
// + WebSerial + arduino-wasm), Plan 2 (stateless # share links, Remix, GitHub CMS & SQLite),
// and Plan 3 (deterministic replays & games).

import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Cpu,
  Gamepad2,
  GitFork,
  History,
  Pause,
  Play,
  RefreshCw,
  Share2,
  ShieldCheck,
  SkipForward,
  Square,
  Terminal,
  Trash2,
  Usb,
  X,
} from 'lucide-react';
import {CodeMirrorEditor} from './CodeMirrorEditor';
import {StudioBoardPanel} from './StudioBoardPanel';
import {StudioProjectsPanel} from './StudioProjectsPanel';
import {StudioGamesPanel} from './StudioGamesPanel';
import {StudioHardwarePanel} from './StudioHardwarePanel';
import {
  BUILTIN_BOARDS,
  BUILTIN_MODULES,
  computeMultiModuleWiring,
  type AnyHardwareSpec,
  type BoardSpec,
  type ModuleSpec,
} from '../utils/hardwareCatalog';
import {
  buildModuleDebugFrames,
  generateMultiModuleCode,
  getInteractiveTriggerPresets,
  type DebugPacketStep,
  type ModuleCodeLineMap,
} from '../utils/moduleCodeGen';
import {
  DEFAULT_ARDUINO_BLINK,
  DEFAULT_MICROPYTHON_BLINK,
  DEFAULT_PARTS,
  PROJECT_FORMAT_VERSION,
  STARTER_PROJECTS,
  decodeProjectFromHash,
  decodeReplayFromHash,
  encodeProjectToHash,
  encodeReplayToHash,
  remixProject,
  type ProjectBundle,
  type ProjectLanguage,
  type ReplayFile,
} from '../utils/projectFormat';
import {
  ESP32C3_CYCLES_PER_MS,
  formatLocalRawReplHeader,
  runMicroPythonProgram,
  type ReplayInputEvent,
  type SimulationRunResult,
} from '../utils/micropythonSim';
import {
  buildRawReplSequence,
  canUseWebSerialRepl,
  runOverWebSerialRawRepl,
} from '../utils/rawRepl';
import {
  ARDUINO_WASM_PACKS,
  UNSUPPORTED_ARDUINO_WASM_CHIPS,
  checkArduinoSketch,
  getArduinoPackForChip,
  probeArduinoWasmPack,
  shouldWarnPhoneDownload,
  type ArduinoWasmTarget,
} from '../utils/arduinoWasm';
import {buildVerifiedReplay, sampleRunAtCycle, type DeterminismReport} from '../utils/replayEngine';
import type {EspChipTarget} from '../utils/espEmuBridge';

type StudioTab = 'editor' | 'parts' | 'projects' | 'replays' | 'games';

const DRAFT_STORAGE_KEY = 'esphub.studio.draft.v1';

export interface StudioWorkbenchViewProps {
  onOpenFlashWorkbench?: () => void;
}

export function StudioWorkbenchView({onOpenFlashWorkbench}: StudioWorkbenchViewProps) {
  const [activeTab, setActiveTab] = useState<StudioTab>('editor');
  const [bundle, setBundle] = useState<ProjectBundle>(() => {
    if (typeof window !== 'undefined') {
      const fromHash = decodeProjectFromHash(window.location.hash);
      if (fromHash) return fromHash;
      try {
        const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as ProjectBundle;
          if (parsed?.manifest && typeof parsed.code === 'string') return parsed;
        }
      } catch {
        // ignore storage errors
      }
    }
    return STARTER_PROJECTS[0];
  });

  const [untrustedBanner, setUntrustedBanner] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(decodeProjectFromHash(window.location.hash));
  });

  const [savedCodeByLang, setSavedCodeByLang] = useState<Record<ProjectLanguage, string>>({
    micropython: bundle.manifest.language === 'micropython' ? bundle.code : DEFAULT_MICROPYTHON_BLINK,
    cpp: bundle.manifest.language === 'cpp' ? bundle.code : DEFAULT_ARDUINO_BLINK,
  });

  // Live emulation state
  const [isRunning, setIsRunning] = useState(false);
  const [emulatedMs, setEmulatedMs] = useState(0);
  const [pinOutputs, setPinOutputs] = useState<Record<number, 0 | 1>>({});
  const [buttonPressedPins, setButtonPressedPins] = useState<Record<number, boolean>>({});
  const [activeBuzzer, setActiveBuzzer] = useState<{pin: number; freq: number; duty: number} | null>(null);
  const [serialText, setSerialText] = useState(
    'Ready. Press Run to execute main.py over MicroPython raw REPL (no reflash needed).\n',
  );
  const [lastRun, setLastRun] = useState<SimulationRunResult | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(false);

  // Replay recording & verification state (Plan 3)
  const [recordedInputs, setRecordedInputs] = useState<ReplayInputEvent[]>([]);
  const [determinismReport, setDeterminismReport] = useState<DeterminismReport | null>(null);
  const [loadedReplay, setLoadedReplay] = useState<ReplayFile | null>(() => {
    if (typeof window === 'undefined') return null;
    return decodeReplayFromHash(window.location.hash);
  });
  const [replayScrubMs, setReplayScrubMs] = useState(0);
  const [replayShareUrl, setReplayShareUrl] = useState<string | null>(null);

  // Share link state (Plan 2)
  const [shareCopied, setShareCopied] = useState(false);
  const [shareLinkStatus, setShareLinkStatus] = useState<string | null>(null);

  // "Make it real" source review & WebSerial raw REPL modal
  const [showMakeReal, setShowMakeReal] = useState(false);
  const [sourceReviewed, setSourceReviewed] = useState(false);
  const [serialBusy, setSerialBusy] = useState(false);
  const [serialStatus, setSerialStatus] = useState<string | null>(null);

  // arduino-wasm (Step 5) pack probe state
  const [packProbeMsg, setPackProbeMsg] = useState<string | null>(null);

  // Datasheet-accurate Boards, Modules & Wiring catalog state
  const [boards, setBoards] = useState<BoardSpec[]>(BUILTIN_BOARDS);
  const [modules, setModules] = useState<ModuleSpec[]>(BUILTIN_MODULES);
  const [customHardwareIds, setCustomHardwareIds] = useState<string[]>([]);
  const [selectedBoardId, setSelectedBoardId] = useState<string>('esp32-c3-supermini');
  const [attachedModuleIds, setAttachedModuleIds] = useState<string[]>([]);
  const [autoSyncCode, setAutoSyncCode] = useState<boolean>(true);
  const [codeLineMap, setCodeLineMap] = useState<Record<string, ModuleCodeLineMap>>({});

  // Live wire-level data debugger state
  const [debugPlaying, setDebugPlaying] = useState(false);
  const [debugSpeed, setDebugSpeed] = useState<0.5 | 1 | 2>(1);
  const [debugQueue, setDebugQueue] = useState<DebugPacketStep[]>([]);
  const [debugCursor, setDebugCursor] = useState<number>(-1);
  const [debugTick, setDebugTick] = useState<number>(0);
  const [debugWatches, setDebugWatches] = useState<Record<string, DebugPacketStep>>({});
  const [codeDirtySinceSync, setCodeDirtySinceSync] = useState(false);

  const lockedAssignmentsByBoardRef = useRef<Record<string, Record<string, string>>>({});
  const debugTimerRef = useRef<number | null>(null);
  const animTimerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const consoleRef = useRef<HTMLPreElement | null>(null);
  const runStartWallRef = useRef<number>(0);

  const activeBoard = useMemo(() => {
    const exact = boards.find((b) => b.id === selectedBoardId);
    if (exact) return exact;
    return boards.find((b) => b.chip === bundle.manifest.chip) ?? boards[0] ?? BUILTIN_BOARDS[0];
  }, [boards, bundle.manifest.chip, selectedBoardId]);

  const attachedModules = useMemo(
    () =>
      attachedModuleIds
        .map((id) => modules.find((m) => m.id === id))
        .filter((m): m is ModuleSpec => Boolean(m)),
    [attachedModuleIds, modules],
  );

  // Single source of truth for fixed-pin multi-module wiring across diagram, codegen & debugger
  const sharedWiringPlan = useMemo(() => {
    if (attachedModules.length === 0) {
      lockedAssignmentsByBoardRef.current[activeBoard.id] = {};
      return null;
    }
    const prevLocks = lockedAssignmentsByBoardRef.current[activeBoard.id] ?? {};
    const plan = computeMultiModuleWiring(activeBoard, attachedModules, prevLocks);
    lockedAssignmentsByBoardRef.current[activeBoard.id] = plan.assignmentMap;
    return plan;
  }, [activeBoard, attachedModules]);

  const activeDebugStep = debugCursor >= 0 && debugCursor < debugQueue.length ? debugQueue[debugCursor] : null;

  // Save draft to browser localStorage (never to GitHub on keystroke!)
  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(bundle));
    } catch {
      // ignore storage quota
    }
  }, [bundle]);

  useEffect(() => {
    const el = consoleRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [serialText]);

  useEffect(() => {
    return () => {
      if (animTimerRef.current !== null) window.clearInterval(animTimerRef.current);
      if (debugTimerRef.current !== null) window.clearInterval(debugTimerRef.current);
      if (audioCtxRef.current) void audioCtxRef.current.close().catch(() => {});
    };
  }, []);

  // Auto-sync editor sample code & lineMap when modules/board/language change
  const applyGeneratedCode = useCallback(
    (force = false) => {
      if (!force && !autoSyncCode) return;
      if (attachedModules.length === 0 && !force) return;
      const generated = generateMultiModuleCode(activeBoard, sharedWiringPlan, bundle.manifest.language);
      setBundle((prev) => ({...prev, code: generated.code}));
      setSavedCodeByLang((prev) => ({...prev, [bundle.manifest.language]: generated.code}));
      setCodeLineMap(generated.lineMap);
      setCodeDirtySinceSync(false);
    },
    [activeBoard, attachedModules.length, autoSyncCode, bundle.manifest.language, sharedWiringPlan],
  );

  const prevModuleSigRef = useRef<string>('');
  useEffect(() => {
    const sig = `${activeBoard.id}|${bundle.manifest.language}|${attachedModuleIds.join(',')}`;
    if (prevModuleSigRef.current === sig) return;
    const isInitialEmpty = prevModuleSigRef.current === '' && attachedModuleIds.length === 0;
    prevModuleSigRef.current = sig;
    if (isInitialEmpty) return;

    // Reset live debugger queue when wiring topology changes
    setDebugPlaying(false);
    setDebugQueue([]);
    setDebugCursor(-1);

    if (autoSyncCode) {
      const generated = generateMultiModuleCode(activeBoard, sharedWiringPlan, bundle.manifest.language);
      setBundle((prev) => ({...prev, code: generated.code}));
      setSavedCodeByLang((prev) => ({...prev, [bundle.manifest.language]: generated.code}));
      setCodeLineMap(generated.lineMap);
      setCodeDirtySinceSync(false);
      if (attachedModules.length > 0) {
        setSerialText(
          `[Auto-sync] Updated ${bundle.manifest.language === 'cpp' ? 'sketch.ino' : 'main.py'} for ${attachedModules.map((m) => m.shortName).join(' + ')} on ${activeBoard.shortName}.\nClick "Live Demo" below to animate data packets and step through the code.\n`,
        );
      }
    }
  }, [activeBoard, attachedModuleIds, attachedModules, autoSyncCode, bundle.manifest.language, sharedWiringPlan]);

  // Helper to commit a debugger step into live watches + serial log
  const commitDebugStep = useCallback((step: DebugPacketStep | undefined) => {
    if (!step) return;
    if (step.phase === 'response' || step.phase === 'action') {
      setDebugWatches((prev) => ({...prev, [step.moduleId]: step}));
    }
    if (step.serialLine) {
      setSerialText((prev) => {
        const next = `${prev}${prev.endsWith('\n') || !prev ? '' : '\n'}${step.serialLine}\n`;
        return next.length > 18_000 ? next.slice(-18_000) : next;
      });
    }
  }, []);

  const ensureLineMap = useCallback(() => {
    if (!sharedWiringPlan) return {};
    const hasAll = sharedWiringPlan.modules.every((m) => Boolean(codeLineMap[m.module.id]));
    if (hasAll && !codeDirtySinceSync) return codeLineMap;
    const generated = generateMultiModuleCode(activeBoard, sharedWiringPlan, bundle.manifest.language);
    setBundle((prev) => ({...prev, code: generated.code}));
    setSavedCodeByLang((prev) => ({...prev, [bundle.manifest.language]: generated.code}));
    setCodeLineMap(generated.lineMap);
    setCodeDirtySinceSync(false);
    return generated.lineMap;
  }, [activeBoard, bundle.manifest.language, codeDirtySinceSync, codeLineMap, sharedWiringPlan]);

  const handleDebugStep = useCallback(() => {
    if (!sharedWiringPlan || sharedWiringPlan.modules.length === 0) return;
    const map = ensureLineMap();
    if (debugCursor + 1 < debugQueue.length) {
      const nextIdx = debugCursor + 1;
      setDebugCursor(nextIdx);
      commitDebugStep(debugQueue[nextIdx]);
      return;
    }
    const nextTick = debugTick + 1;
    const nextFrames = buildModuleDebugFrames(sharedWiringPlan, map, nextTick);
    setDebugTick(nextTick);
    setDebugQueue(nextFrames);
    setDebugCursor(0);
    commitDebugStep(nextFrames[0]);
  }, [commitDebugStep, debugCursor, debugQueue, debugTick, ensureLineMap, sharedWiringPlan]);

  const handleDebugStop = useCallback(() => {
    setDebugPlaying(false);
    if (debugTimerRef.current !== null) {
      window.clearInterval(debugTimerRef.current);
      debugTimerRef.current = null;
    }
    setDebugCursor(-1);
  }, []);

  const handleDebugTrigger = useCallback(
    (moduleId: string, overrides: Record<string, string>, presetLabel: string) => {
      if (!sharedWiringPlan) return;
      const map = ensureLineMap();
      const nextTick = debugTick + 1;
      const frames = buildModuleDebugFrames(sharedWiringPlan, map, nextTick, {
        onlyModuleId: moduleId,
        overrides,
      });
      setDebugTick(nextTick);
      setDebugQueue(frames);
      setDebugCursor(0);
      setDebugPlaying(true);
      setSerialText((prev) => `${prev}${prev.endsWith('\n') || !prev ? '' : '\n'}[Inject] ${presetLabel}\n`);
      commitDebugStep(frames[0]);
    },
    [commitDebugStep, debugTick, ensureLineMap, sharedWiringPlan],
  );

  // Playback timer for Live Data Debugger (StrictMode-safe: no side effects inside state updaters)
  useEffect(() => {
    if (!debugPlaying) return;
    if (!sharedWiringPlan || sharedWiringPlan.modules.length === 0) {
      setDebugPlaying(false);
      return;
    }
    const intervalMs = Math.round(1050 / debugSpeed);
    const id = window.setTimeout(() => {
      const nextIdx = debugCursor + 1;
      if (nextIdx < debugQueue.length) {
        setDebugCursor(nextIdx);
        commitDebugStep(debugQueue[nextIdx]);
      } else {
        const nextTick = debugTick + 1;
        const nextFrames = buildModuleDebugFrames(sharedWiringPlan, codeLineMap, nextTick);
        setDebugTick(nextTick);
        setDebugQueue(nextFrames);
        setDebugCursor(0);
        commitDebugStep(nextFrames[0]);
      }
    }, intervalMs);
    return () => window.clearTimeout(id);
  }, [codeLineMap, commitDebugStep, debugCursor, debugPlaying, debugQueue, debugSpeed, debugTick, sharedWiringPlan]);

  // Load #replay hash automatically into Replays tab
  useEffect(() => {
    if (loadedReplay) {
      setActiveTab('replays');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load merged built-in + custom SQLite hardware catalog
  useEffect(() => {
    let active = true;
    fetch('/api/studio/hardware')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (Array.isArray(data.boards) && data.boards.length > 0) setBoards(data.boards);
        if (Array.isArray(data.modules) && data.modules.length > 0) setModules(data.modules);
        if (Array.isArray(data.customIds)) setCustomHardwareIds(data.customIds);
      })
      .catch(() => {
        // Keep built-in datasheet catalog available offline
      });
    return () => {
      active = false;
    };
  }, []);

  const stopPlayback = useCallback(() => {
    if (animTimerRef.current !== null) {
      window.clearInterval(animTimerRef.current);
      animTimerRef.current = null;
    }
    setIsRunning(false);
  }, []);

  const playTone = useCallback(
    (freq: number, duty: number) => {
      if (!soundEnabled || duty <= 0 || freq <= 0) return;
      try {
        if (!audioCtxRef.current) {
          audioCtxRef.current = new AudioContext();
        }
        const ctx = audioCtxRef.current;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.value = Math.min(4000, Math.max(80, freq));
        gain.gain.value = 0.04;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.09);
      } catch {
        // ignore audio errors
      }
    },
    [soundEnabled],
  );

  const animateSimulationResult = useCallback(
    (result: SimulationRunResult, headerText: string) => {
      stopPlayback();
      setLastRun(result);
      setSerialText(headerText);
      setPinOutputs({});
      setActiveBuzzer(null);
      setEmulatedMs(0);

      if (!result.ok && result.error) {
        setSerialText((prev) => prev + `\nError: ${result.error}\n`);
        return;
      }

      const totalMs = Math.max(100, result.totalMs);
      runStartWallRef.current = performance.now();
      setIsRunning(true);

      let lastBuzzerCycle = -1;
      let lastSerialLen = 0;

      animTimerRef.current = window.setInterval(() => {
        const elapsed = performance.now() - runStartWallRef.current;
        const currentMs = Math.min(totalMs, Math.round(elapsed));
        const currentCycle = currentMs * ESP32C3_CYCLES_PER_MS;
        const snap = sampleRunAtCycle(result, currentCycle);

        setEmulatedMs(currentMs);
        setPinOutputs(snap.pins);
        setActiveBuzzer(snap.buzzer ? {pin: 4, ...snap.buzzer} : null);

        if (snap.serialText.length > lastSerialLen) {
          const delta = snap.serialText.slice(lastSerialLen);
          lastSerialLen = snap.serialText.length;
          setSerialText((prev) => prev + delta);
        }

        if (snap.buzzer && snap.buzzer.duty > 0) {
          const ev = result.buzzerLog.find((b) => b.cycle <= currentCycle && b.cycle > lastBuzzerCycle && b.duty > 0);
          if (ev) {
            lastBuzzerCycle = ev.cycle;
            playTone(ev.freq, ev.duty);
          }
        }

        if (currentMs >= totalMs) {
          stopPlayback();
        }
      }, 40);
    },
    [playTone, stopPlayback],
  );

  const arduinoCheck = useMemo(
    () => (bundle.manifest.language === 'cpp' ? checkArduinoSketch(bundle.code) : null),
    [bundle.code, bundle.manifest.language],
  );
  const currentPack = useMemo(() => getArduinoPackForChip(bundle.manifest.chip), [bundle.manifest.chip]);
  const isNarrowViewport = typeof window !== 'undefined' && window.innerWidth < 640;

  const handleRun = useCallback(
    (overrideInputs?: ReplayInputEvent[]) => {
      if (bundle.manifest.language === 'cpp') {
        const check = checkArduinoSketch(bundle.code);
        const header = `[arduino-wasm] Target: ${bundle.manifest.chip.toUpperCase()}\n`;
        const lines = [
          header,
          check.valid
            ? 'Sketch check passed: setup(), loop(), and balanced braces detected.'
            : `Sketch issues:\n${check.errors.map((e) => `  - ${e}`).join('\n')}`,
          check.detectedPins.length > 0 ? `Detected GPIO pins: ${check.detectedPins.join(', ')}` : '',
          check.warnings.length > 0 ? `Warnings:\n${check.warnings.map((w) => `  - ${w}`).join('\n')}` : '',
          currentPack
            ? `Pack path: ${currentPack.packPath} (~${currentPack.estimatedDownloadMb} MB)\nLicense: ${currentPack.toolchainLicense}`
            : `Note: ${bundle.manifest.chip.toUpperCase()} is not listed in arduino-wasm (supported: ESP32, S3, C3, C6, ESP8266).`,
          `\n${check.packStatusMessage}\n`,
        ].filter(Boolean);
        setSerialText(lines.join('\n'));
        return;
      }

      const inputs = overrideInputs ?? recordedInputs;
      const frame = buildRawReplSequence(bundle.code);
      const header = formatLocalRawReplHeader(frame.code.length);
      const res = runMicroPythonProgram(bundle.code, {
        maxMs: 8000,
        inputs,
        initialPinInputs: Object.fromEntries(
          Object.entries(buttonPressedPins).map(([pin, pressed]) => [Number(pin), pressed ? 0 : 1]),
        ),
      });
      animateSimulationResult(res, header);
    },
    [animateSimulationResult, bundle.code, bundle.manifest.chip, bundle.manifest.language, buttonPressedPins, currentPack, recordedInputs],
  );

  const handleToggleButtonPin = useCallback(
    (pin: number, pressed: boolean) => {
      setButtonPressedPins((prev) => ({...prev, [pin]: pressed}));
      const cycle = isRunning
        ? Math.max(0, Math.round(performance.now() - runStartWallRef.current)) * ESP32C3_CYCLES_PER_MS
        : 100 * ESP32C3_CYCLES_PER_MS;
      const event: ReplayInputEvent = {cycle, kind: 'button', pin, value: pressed ? 0 : 1};
      const nextInputs = [...recordedInputs.slice(-40), event];
      setRecordedInputs(nextInputs);

      // Re-run smoothly so clicking the button immediately changes what the code does
      if (bundle.manifest.language === 'micropython') {
        const res = runMicroPythonProgram(bundle.code, {
          maxMs: 8000,
          inputs: nextInputs,
          initialPinInputs: {[pin]: pressed ? 0 : 1},
        });
        const label = pressed ? `GPIO${pin} pressed (0)` : `GPIO${pin} released (1)`;
        animateSimulationResult(res, `[Input] ${label} — re-evaluating via raw REPL\n`);
      }
    },
    [animateSimulationResult, bundle.code, bundle.manifest.language, isRunning, recordedInputs],
  );

  const handleLanguageChange = (nextLang: ProjectLanguage) => {
    setSavedCodeByLang((prev) => ({...prev, [bundle.manifest.language]: bundle.code}));
    const nextCode =
      savedCodeByLang[nextLang] ||
      (nextLang === 'cpp' ? DEFAULT_ARDUINO_BLINK : DEFAULT_MICROPYTHON_BLINK);
    setBundle((prev) => ({
      ...prev,
      manifest: {...prev.manifest, language: nextLang},
      code: nextCode,
    }));
    stopPlayback();
  };

  const handleShareLink = async () => {
    const hash = encodeProjectToHash(bundle);
    const url = `${window.location.origin}${window.location.pathname}?view=studio${hash}`;
    window.history.replaceState(null, '', `?view=studio${hash}`);
    try {
      await navigator.clipboard.writeText(url);
      setShareCopied(true);
      setShareLinkStatus(`Copied stateless share link (${hash.length} chars, nothing stored on server).`);
      setTimeout(() => setShareCopied(false), 1800);
    } catch {
      setShareLinkStatus(`Link updated in address bar (${hash.length} chars).`);
    }
  };

  const handleRemix = (source: ProjectBundle = bundle) => {
    const remixed = remixProject(source, 'you');
    setBundle(remixed);
    setUntrustedBanner(false);
    setActiveTab('editor');
    setSerialText(`Remixed "${source.manifest.name}" -> "${remixed.manifest.name}" (remixedFrom saved in esphub.json).\n`);
  };

  const handleRunDeterminismCheck = () => {
    const report = buildVerifiedReplay(bundle.code, recordedInputs, {
      chip: bundle.manifest.chip,
      projectVersion: bundle.manifest.version,
      title: bundle.manifest.name,
    });
    setDeterminismReport(report);
    setLoadedReplay(report.replay);
    setBundle((prev) => ({...prev, replay: report.replay}));
    setReplayScrubMs(0);
    const hash = encodeReplayToHash(report.replay);
    setReplayShareUrl(`${window.location.origin}${window.location.pathname}?view=studio${hash}`);
  };

  const handleSendWebSerialRawRepl = async () => {
    if (!canUseWebSerialRepl()) {
      setSerialStatus('WebSerial requires desktop Chrome, Edge, or Opera over HTTPS.');
      return;
    }
    setSerialBusy(true);
    setSerialStatus('Select your USB ESP32 board running MicroPython…');
    try {
      const serial = (navigator as unknown as {serial: {requestPort: () => Promise<Parameters<typeof runOverWebSerialRawRepl>[0]>}}).serial;
      const port = await serial.requestPort();
      setSerialText('[WebSerial] Connected — sending via raw REPL (Ctrl-C, Ctrl-A, code, Ctrl-D)…\n');
      const result = await runOverWebSerialRawRepl(port, bundle.code, {
        baudRate: 115200,
        onLog: (chunk) => setSerialText((prev) => (prev + chunk).slice(-40_000)),
      });
      setSerialStatus(
        result.ok
          ? 'Ran cleanly on hardware via raw REPL (no reflash needed).'
          : `Board reported: ${result.stderr || result.error || 'unknown error'}`,
      );
    } catch (err) {
      setSerialStatus(err instanceof Error ? err.message : 'WebSerial cancelled or failed.');
    } finally {
      setSerialBusy(false);
    }
  };

  const handleProbeArduinoPack = async () => {
    if (!currentPack) {
      setPackProbeMsg(`${bundle.manifest.chip.toUpperCase()} is not supported by arduino-wasm.`);
      return;
    }
    setPackProbeMsg(`Checking ${currentPack.packPath}/manifest.json…`);
    const res = await probeArduinoWasmPack(currentPack.target as ArduinoWasmTarget);
    setPackProbeMsg(
      res.available
        ? `Found pack manifest at ${currentPack.packPath}/manifest.json${res.licenses ? ' with licenses.json.' : '.'}`
        : `${res.error} Build packs once with PlatformIO + Docker and serve them under public/arduino-wasm/.`,
    );
  };

  const replaySample = useMemo(() => {
    if (!determinismReport) return null;
    return sampleRunAtCycle(determinismReport.runA, replayScrubMs * ESP32C3_CYCLES_PER_MS);
  }, [determinismReport, replayScrubMs]);

  return (
    <main className="custom-scroll mx-auto flex min-h-0 w-full max-w-[1440px] flex-1 flex-col gap-3 overflow-y-auto px-3 py-4 sm:px-6 lg:px-8">
      {/* Top Studio Header Toolbar */}
      <div className="flex flex-col gap-3 border border-[#28e5f5]/45 bg-[#041419]/95 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#28e5f5]/20 pb-3">
          <div className="min-w-0">
            <h1 className="font-display text-lg font-bold tracking-wide text-[#e8fcff] truncate">
              {bundle.manifest.name}
            </h1>
            <p className="text-xs text-[#7adbe6]">
              {bundle.manifest.chip.toUpperCase()} · {bundle.manifest.language === 'cpp' ? 'Arduino C++' : 'MicroPython'} · v{bundle.manifest.version}
              {bundle.manifest.remixedFrom ? ` · Remixed from ${bundle.manifest.remixedFrom}` : ''}
            </p>
          </div>

          {/* Primary Actions: Run & Make it real */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleShareLink}
              className="inline-flex cursor-pointer items-center gap-1.5 border border-[#28e5f5]/35 bg-[#020a0d] px-3 py-2 font-mono text-xs text-[#c5f6fc] hover:border-[#28e5f5]"
            >
              {shareCopied ? (
                <Check className="h-3.5 w-3.5 text-[#4ade80]" aria-hidden="true" />
              ) : (
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Share Link</span>
            </button>
            <button
              type="button"
              onClick={() => handleRemix(bundle)}
              className="inline-flex cursor-pointer items-center gap-1.5 border border-[#28e5f5]/35 bg-[#020a0d] px-3 py-2 font-mono text-xs text-[#c5f6fc] hover:border-[#28e5f5]"
            >
              <GitFork className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Remix</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceReviewed(false);
                setSerialStatus(null);
                setShowMakeReal(true);
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 border border-[#ff7a3d]/70 bg-[#2a130f]/80 px-4 py-2 font-mono text-xs font-semibold text-[#ffd0b8] hover:border-[#ff7a3d]"
            >
              <Usb className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Make it real</span>
            </button>
            {isRunning ? (
              <button
                type="button"
                onClick={stopPlayback}
                className="inline-flex cursor-pointer items-center gap-1.5 border border-[#28e5f5] bg-[#28e5f5]/20 px-4 py-2 font-mono text-xs font-semibold text-[#e8fcff]"
              >
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleRun()}
                data-testid="studio-run-button"
                className="inline-flex cursor-pointer items-center gap-1.5 border border-[#28e5f5] bg-[#28e5f5] px-5 py-2 font-mono text-xs font-semibold text-[#021217] hover:bg-[#8df4ff]"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Run</span>
              </button>
            )}
          </div>
        </div>

        {/* Workspace sub-navigation & chip/language controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="tablist" aria-label="Studio workspace views" className="flex flex-wrap items-center gap-1">
            {(
              [
                {id: 'editor', label: 'Editor', icon: Code2},
                {id: 'parts', label: 'Parts & Pinouts', icon: Cpu},
                {id: 'projects', label: 'Projects', icon: GitFork},
                {id: 'replays', label: 'Replays', icon: History},
                {id: 'games', label: 'Games', icon: Gamepad2},
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 border px-3 py-1.5 font-mono text-xs transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-[#28e5f5] bg-[#28e5f5]/18 text-[#8df4ff]'
                      : 'border-transparent bg-[#020a0d] text-[#7adbe6] hover:border-[#28e5f5]/40 hover:text-[#e8fcff]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="studio-lang-select" className="sr-only">
              Language
            </label>
            <select
              id="studio-lang-select"
              value={bundle.manifest.language}
              onChange={(e) => handleLanguageChange(e.target.value as ProjectLanguage)}
              className="border border-[#28e5f5]/35 bg-[#020a0d] px-2.5 py-1.5 font-mono text-xs text-[#e8fcff] focus:border-[#28e5f5] focus:outline-none"
            >
              <option value="micropython">MicroPython (raw REPL)</option>
              <option value="cpp">C++ (arduino-wasm)</option>
            </select>

            <label htmlFor="studio-chip-select" className="sr-only">
              Target chip
            </label>
            <select
              id="studio-chip-select"
              value={bundle.manifest.chip}
              onChange={(e) =>
                setBundle((prev) => ({
                  ...prev,
                  manifest: {...prev.manifest, chip: e.target.value as EspChipTarget},
                }))
              }
              className="border border-[#28e5f5]/35 bg-[#020a0d] px-2.5 py-1.5 font-mono text-xs text-[#e8fcff] focus:border-[#28e5f5] focus:outline-none"
            >
              <option value="esp32c3">ESP32-C3</option>
              <option value="esp32s3">ESP32-S3</option>
              <option value="esp32">ESP32</option>
              <option value="esp32c6">ESP32-C6</option>
              <option value="esp32s2">ESP32-S2</option>
              <option value="esp32h2">ESP32-H2</option>
              <option value="esp32p4">ESP32-P4</option>
            </select>
          </div>
        </div>

        {/* Untrusted shared link safety banner */}
        {untrustedBanner && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 border border-[#ff7a3d]/55 bg-[#24130a] px-3 py-2 text-xs text-[#ffd0b8]"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#ff7a3d]" aria-hidden="true" />
              <span>
                Loaded from a shared link. This code is untrusted — shown as plain text only. Review it before clicking Make it real.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setUntrustedBanner(false)}
              aria-label="Dismiss warning"
              className="cursor-pointer text-[#ffd0b8] hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {shareLinkStatus && (
          <div role="status" className="font-mono text-[11px] text-[#8df4ff]">
            {shareLinkStatus}
          </div>
        )}
      </div>

      {/* TAB 1: Plan 1 single-screen workbench (Code left, Board + Parts right, Serial below) */}
      {activeTab === 'editor' && (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            {/* Left: CodeMirror Editor */}
            <section className="flex h-[380px] flex-col overflow-hidden border border-[#28e5f5]/35 bg-[#02080a] lg:col-span-7 lg:h-[460px]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#28e5f5]/20 bg-[#061f27] px-3 py-1.5 font-mono text-xs text-[#8df4ff]">
                <div className="flex items-center gap-2">
                  <span>{bundle.manifest.language === 'cpp' ? 'sketch.ino' : 'main.py'}</span>
                  {activeDebugStep && (
                    <span className="border border-[#ff7a3d]/60 bg-[#2a130f] px-1.5 py-0.5 text-[10px] text-[#ffb085]">
                      L{activeDebugStep.codeLine} · {activeDebugStep.phase.toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[10.5px]">
                  <button
                    type="button"
                    onClick={() => setAutoSyncCode((v) => !v)}
                    className={`cursor-pointer border px-1.5 py-0.5 transition-colors ${
                      autoSyncCode
                        ? 'border-[#4ade80]/55 bg-[#052417] text-[#86efac]'
                        : 'border-[#28e5f5]/25 bg-[#020a0d] text-[#66b2bd]'
                    }`}
                    title="Automatically update sample code when modules are added or removed"
                  >
                    Auto-sync: {autoSyncCode ? 'ON' : 'OFF'}
                  </button>
                  {attachedModules.length > 0 && (
                    <button
                      type="button"
                      onClick={() => applyGeneratedCode(true)}
                      className="inline-flex cursor-pointer items-center gap-1 border border-[#28e5f5]/35 bg-[#020a0d] px-1.5 py-0.5 text-[#c5f6fc] hover:border-[#28e5f5]"
                      title="Regenerate sample code for all currently attached modules"
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      <span>Sync code</span>
                    </button>
                  )}
                </div>
              </div>
              <div className="min-h-0 flex-1">
                <CodeMirrorEditor
                  value={bundle.code}
                  language={bundle.manifest.language}
                  highlightedLine={activeDebugStep?.codeLine ?? null}
                  onChange={(next) => {
                    setBundle((prev) => ({...prev, code: next}));
                    setSavedCodeByLang((prev) => ({...prev, [bundle.manifest.language]: next}));
                    setCodeDirtySinceSync(true);
                  }}
                  ariaLabel="Project source code editor"
                />
              </div>
            </section>

            {/* Right: Board & Clickable Parts (or Step 5 arduino-wasm pack panel in C++ mode) */}
            <section className="flex min-h-[380px] flex-col overflow-hidden border border-[#28e5f5]/35 bg-[#020a0d] lg:col-span-5 lg:h-[460px]">
              {bundle.manifest.language === 'cpp' ? (
                <div className="flex h-full flex-col gap-3 overflow-y-auto p-4 text-xs text-[#c5f6fc]">
                  <div className="flex items-center gap-2 font-display text-sm font-bold text-[#e8fcff]">
                    <Cpu className="h-4 w-4 text-[#28e5f5]" aria-hidden="true" />
                    <span>arduino-wasm Browser Compiler</span>
                  </div>
                  <p className="text-[#a6dce4]">
                    Build board packs once with PlatformIO + Docker and serve them as static files. Visitors compile on their own machine.
                  </p>
                  {currentPack ? (
                    <div className="flex flex-col gap-1.5 border border-[#28e5f5]/25 bg-[#041419] p-3 font-mono text-[11px]">
                      <div>Target: {currentPack.label} ({currentPack.fqbn})</div>
                      <div>Est. pack size: ~{currentPack.estimatedDownloadMb} MB</div>
                      <div>Licenses: {currentPack.toolchainLicense}</div>
                      <div className="text-[#66b2bd]">GPL source offer: {currentPack.sourceOfferUrl}</div>
                    </div>
                  ) : (
                    <div className="border border-[#ff7a3d]/45 bg-[#24130a] p-3 text-[#ffd0b8]">
                      {bundle.manifest.chip.toUpperCase()} is not listed in arduino-wasm. Supported: ESP32, S3, C3, C6, ESP8266. Excluded: {UNSUPPORTED_ARDUINO_WASM_CHIPS.join(', ').toUpperCase()}.
                    </div>
                  )}
                  {currentPack && shouldWarnPhoneDownload(currentPack.estimatedDownloadMb, isNarrowViewport) && (
                    <div className="border border-[#ff7a3d]/45 bg-[#24130a] p-2.5 text-[#ffd0b8]">
                      Mobile data notice: this compiler pack is roughly {currentPack.estimatedDownloadMb} MB.
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleProbeArduinoPack()}
                      className="cursor-pointer border border-[#28e5f5] bg-[#28e5f5]/15 px-3 py-1.5 font-mono text-xs text-[#8df4ff] hover:bg-[#28e5f5]/25"
                    >
                      Check hosted pack
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRun()}
                      className="cursor-pointer border border-[#28e5f5]/40 bg-[#041419] px-3 py-1.5 font-mono text-xs text-[#e8fcff] hover:border-[#28e5f5]"
                    >
                      Check sketch
                    </button>
                  </div>
                  {packProbeMsg && (
                    <div className="border border-[#28e5f5]/25 bg-[#041419] p-2.5 font-mono text-[11px] text-[#a6dce4]">
                      {packProbeMsg}
                    </div>
                  )}
                  {arduinoCheck && (
                    <div className="font-mono text-[11px] text-[#7adbe6]">
                      Structure: {arduinoCheck.valid ? 'OK' : `${arduinoCheck.errors.length} issue(s)`} · Pins: {arduinoCheck.detectedPins.join(', ') || 'none'}
                    </div>
                  )}
                  <div className="mt-auto border-t border-[#28e5f5]/15 pt-2 font-mono text-[11px] text-[#66b2bd]">
                    Packs covered: {ARDUINO_WASM_PACKS.map((p) => p.target.toUpperCase()).join(', ')}
                  </div>
                </div>
              ) : (
                <StudioBoardPanel
                  chip={bundle.manifest.chip}
                  parts={bundle.manifest.parts.length > 0 ? bundle.manifest.parts : DEFAULT_PARTS}
                  pinOutputs={pinOutputs}
                  buttonPressedPins={buttonPressedPins}
                  activeBuzzer={activeBuzzer}
                  emulatedMs={emulatedMs}
                  isRunning={isRunning}
                  soundEnabled={soundEnabled}
                  onToggleSound={() => setSoundEnabled((s) => !s)}
                  onToggleButtonPin={handleToggleButtonPin}
                  boards={boards}
                  modules={modules}
                  selectedBoardId={selectedBoardId}
                  onSelectBoardId={(boardId) => {
                    setSelectedBoardId(boardId);
                    const found = boards.find((b) => b.id === boardId);
                    if (found) {
                      setBundle((prev) => ({...prev, manifest: {...prev.manifest, chip: found.chip}}));
                    }
                  }}
                  attachedModuleIds={attachedModuleIds}
                  onChangeModuleIds={setAttachedModuleIds}
                  wiringPlanOverride={sharedWiringPlan}
                  activeDebugStep={activeDebugStep}
                  onOpenHardwareLibrary={() => setActiveTab('parts')}
                />
              )}
            </section>
          </div>

          {/* Live Data Debugger & Packet Flow Strip (shown when 1+ modules are wired) */}
          {sharedWiringPlan && sharedWiringPlan.modules.length > 0 && (
            <section
              data-testid="live-data-debugger"
              className="flex flex-col gap-2 border border-[#ff7a3d]/45 bg-[#051217] p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 lg:flex-nowrap">
                <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
                  <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-xs font-semibold text-[#ffd0b8]">
                    <Activity className="h-4 w-4 text-[#ff7a3d]" aria-hidden="true" />
                    Live Data Debugger
                  </span>
                  {activeDebugStep ? (
                    <span
                      className="min-w-0 flex-1 truncate font-mono text-[11px] tabular-nums text-[#e8fcff]"
                      title={`${activeDebugStep.moduleShortName} · ${activeDebugStep.pinName} ${activeDebugStep.direction === 'board-to-module' ? '←' : '→'} ${activeDebugStep.boardPinName} · ${activeDebugStep.rawHex}`}
                    >
                      {activeDebugStep.moduleShortName} · {activeDebugStep.pinName} {activeDebugStep.direction === 'board-to-module' ? '←' : '→'} {activeDebugStep.boardPinName} · <span className="text-[#86efac]">{activeDebugStep.rawHex}</span>
                    </span>
                  ) : (
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-[#7adbe6]">
                      Watch packets travel over the exact wires while the active code line steps in sync.
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5 font-mono text-[11px]">
                  <button
                    type="button"
                    data-testid="debug-play-toggle"
                    onClick={() => {
                      if (debugPlaying) {
                        setDebugPlaying(false);
                      } else {
                        const map = ensureLineMap();
                        if (debugQueue.length === 0 || debugCursor < 0) {
                          const nextTick = debugTick + 1;
                          const frames = buildModuleDebugFrames(sharedWiringPlan, map, nextTick);
                          setDebugTick(nextTick);
                          setDebugQueue(frames);
                          setDebugCursor(0);
                          commitDebugStep(frames[0]);
                        }
                        setDebugPlaying(true);
                      }
                    }}
                    className="inline-flex w-[104px] shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap border border-[#ff7a3d] bg-[#ff7a3d]/20 px-2.5 py-1 font-semibold text-[#ffd0b8] hover:bg-[#ff7a3d]/30"
                  >
                    {debugPlaying ? <Pause className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                    <span>{debugPlaying ? 'Pause' : 'Live Demo'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="debug-step-button"
                    onClick={() => {
                      setDebugPlaying(false);
                      handleDebugStep();
                    }}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap border border-[#28e5f5]/35 bg-[#041419] px-2.5 py-1 text-[#c5f6fc] hover:border-[#28e5f5]"
                  >
                    <SkipForward className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Step</span>
                  </button>
                  <select
                    aria-label="Debugger playback speed"
                    value={debugSpeed}
                    onChange={(e) => setDebugSpeed(Number(e.target.value) as 0.5 | 1 | 2)}
                    className="shrink-0 border border-[#28e5f5]/30 bg-[#041419] px-1.5 py-1 tabular-nums text-[#8df4ff] focus:outline-none"
                  >
                    <option value={0.5}>0.5×</option>
                    <option value={1}>1×</option>
                    <option value={2}>2×</option>
                  </select>
                  <button
                    type="button"
                    data-testid="debug-stop-button"
                    disabled={!debugPlaying && !activeDebugStep}
                    onClick={handleDebugStop}
                    className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap border border-[#28e5f5]/25 bg-[#041419] px-2 py-1 ${
                      debugPlaying || activeDebugStep
                        ? 'cursor-pointer text-[#7adbe6] hover:text-[#e8fcff]'
                        : 'cursor-not-allowed text-[#4b7c85] opacity-50'
                    }`}
                  >
                    <Square className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>Stop</span>
                  </button>
                </div>
              </div>

              {/* Active instruction pointer explanation (always mounted at fixed height to prevent vertical jump) */}
              <div
                className={`flex h-7 items-center overflow-hidden border-l-2 bg-[#0a1d24] px-2.5 font-mono text-[11px] ${
                  activeDebugStep ? 'border-[#ff7a3d] text-[#e8fcff]' : 'border-[#28e5f5]/25 text-[#5e969e]'
                }`}
              >
                {activeDebugStep ? (
                  <span
                    className="truncate tabular-nums"
                    title={`Line ${activeDebugStep.codeLine}: ${activeDebugStep.codeSummary}`}
                  >
                    <span className="text-[#ffb085]">Line {activeDebugStep.codeLine}:</span> {activeDebugStep.codeSummary}
                  </span>
                ) : (
                  <span className="truncate">
                    Idle — press Live Demo or Step to trace execution.
                  </span>
                )}
              </div>

              {/* Watch Cards + Interactive Event Injectors per Attached Module */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {sharedWiringPlan.modules.map(({module: mod}) => {
                  const watch = debugWatches[mod.id];
                  const isActiveMod = activeDebugStep?.moduleId === mod.id;
                  const presets = getInteractiveTriggerPresets(mod);
                  const decodedLabel = watch ? `${watch.decodedKey}=${watch.decodedValue}` : mod.bus;
                  const detailLabel = watch
                    ? `Raw: ${watch.rawHex} · ${watch.pinName} ${watch.direction === 'board-to-module' ? '←' : '→'} ${watch.boardPinName}`
                    : `Outputs: ${(mod.dataOutputs ?? []).map((d) => d.label).join(', ') || mod.bus}`;
                  return (
                    <div
                      key={mod.id}
                      className={`flex min-w-0 flex-col gap-1.5 overflow-hidden border p-2 transition-colors ${
                        isActiveMod
                          ? 'border-[#ff7a3d] bg-[#1a1510]'
                          : 'border-[#28e5f5]/25 bg-[#031015]'
                      }`}
                    >
                      <div className="flex h-4 min-w-0 items-center justify-between gap-2 font-mono text-[11px]">
                        <span className="truncate font-semibold text-[#e8fcff]">{mod.shortName}</span>
                        <span
                          className="max-w-[62%] shrink-0 truncate text-[10px] tabular-nums text-[#86efac]"
                          title={decodedLabel}
                        >
                          {decodedLabel}
                        </span>
                      </div>
                      <div
                        className={`h-4 truncate font-mono text-[10px] leading-4 tabular-nums ${
                          watch ? 'text-[#7adbe6]' : 'text-[#5e969e]'
                        }`}
                        title={detailLabel}
                      >
                        {detailLabel}
                      </div>
                      <div className="flex min-h-[22px] flex-wrap gap-1">
                        {presets.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => handleDebugTrigger(mod.id, preset.overrides, `${mod.shortName}: ${preset.label}`)}
                            className="cursor-pointer border border-[#28e5f5]/35 bg-[#041419] px-1.5 py-0.5 font-mono text-[10px] text-[#8df4ff] hover:border-[#ff7a3d] hover:text-[#ffd0b8]"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Below: Serial & Raw REPL Output Console */}
          <section className="flex flex-col border border-[#28e5f5]/35 bg-[#020a0d]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#28e5f5]/20 bg-[#061f27] px-3.5 py-2">
              <div className="flex items-center gap-2 font-mono text-xs font-semibold text-[#8df4ff]">
                <Terminal className="h-4 w-4 text-[#28e5f5]" aria-hidden="true" />
                <span>Serial Output & Raw REPL</span>
              </div>
              <div className="flex items-center gap-3 text-xs text-[#66b2bd]">
                <span className="font-mono tabular-nums">
                  {recordedInputs.length} recorded input(s)
                </span>
                <button
                  type="button"
                  onClick={() => setRecordedInputs([])}
                  className="cursor-pointer font-mono text-[11px] text-[#7adbe6] hover:text-[#e8fcff]"
                >
                  Clear inputs
                </button>
                <button
                  type="button"
                  onClick={() => setSerialText('')}
                  aria-label="Clear serial console"
                  className="cursor-pointer text-[#7adbe6] hover:text-[#ff9c9a]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
            <pre
              ref={consoleRef}
              data-testid="studio-serial-output"
              className="terminal-scanlines custom-scroll h-44 overflow-y-auto whitespace-pre-wrap break-words bg-[#02080a] p-3 font-mono text-xs leading-relaxed text-[#9df3c0]"
            >
              {serialText}
            </pre>
          </section>
        </div>
      )}

      {/* TAB: Datasheet-Accurate Hardware Library, Free Datasheet Parser & GitHub Templates */}
      {activeTab === 'parts' && (
        <StudioHardwarePanel
          boards={boards}
          modules={modules}
          customIds={customHardwareIds}
          onSelectBoard={(boardId) => {
            setSelectedBoardId(boardId);
            const found = boards.find((b) => b.id === boardId);
            if (found) {
              setBundle((prev) => ({...prev, manifest: {...prev.manifest, chip: found.chip}}));
            }
            setActiveTab('editor');
          }}
          onWireModule={(moduleId) => {
            setAttachedModuleIds((prev) => (prev.includes(moduleId) ? prev : [...prev, moduleId]));
            setActiveTab('editor');
          }}
          onHardwareSaved={(spec: AnyHardwareSpec) => {
            if (spec.kind === 'board') {
              setBoards((prev) => [...prev.filter((b) => b.id !== spec.id), spec]);
            } else {
              setModules((prev) => [...prev.filter((m) => m.id !== spec.id), spec]);
            }
            setCustomHardwareIds((prev) => (prev.includes(spec.id) ? prev : [spec.id, ...prev]));
          }}
          onHardwareDeleted={(id) => {
            setBoards((prev) => prev.filter((b) => b.id !== id));
            setModules((prev) => prev.filter((m) => m.id !== id));
            setCustomHardwareIds((prev) => prev.filter((x) => x !== id));
            setAttachedModuleIds((prev) => prev.filter((x) => x !== id));
            if (selectedBoardId === id) setSelectedBoardId('esp32-c3-supermini');
          }}
        />
      )}

      {/* TAB 2: Plan 2 GitHub CMS & Projects */}
      {activeTab === 'projects' && (
        <StudioProjectsPanel
          currentBundle={bundle}
          onLoadProject={(next) => {
            setBundle(next);
            setActiveTab('editor');
            setSerialText(`Loaded "${next.manifest.name}" into editor.\n`);
          }}
          onRemixProject={(next) => handleRemix(next)}
        />
      )}

      {/* TAB 3: Plan 3 Deterministic Replays */}
      {activeTab === 'replays' && (
        <section className="flex flex-col gap-4 border border-[#28e5f5]/30 bg-[#020a0d] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#28e5f5]/20 pb-3">
            <div>
              <h2 className="font-display text-base font-bold text-[#e8fcff]">Replay Recorder & Determinism Check</h2>
              <p className="text-xs text-[#7adbe6]">
                Runs the same code and inputs twice, compares serial + GPIO + buzzer logs, and exports a shareable link.
              </p>
            </div>
            <button
              type="button"
              data-testid="verify-replay-button"
              onClick={handleRunDeterminismCheck}
              className="inline-flex cursor-pointer items-center gap-1.5 border border-[#28e5f5] bg-[#28e5f5] px-4 py-2 font-mono text-xs font-semibold text-[#021217] hover:bg-[#8df4ff]"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Run Determinism Check & Build Replay
            </button>
          </div>

          {determinismReport ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="flex flex-col gap-3 border border-[#28e5f5]/25 bg-[#041419] p-4 lg:col-span-6">
                <div className="font-display text-sm font-bold text-[#e8fcff]">
                  {determinismReport.deterministic
                    ? 'Deterministic — Inputs Only Mode'
                    : 'Non-deterministic — Full Output Recording'}
                </div>
                <div className="grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
                  <div className="border border-[#28e5f5]/20 bg-[#020a0d] p-2">
                    Serial: {determinismReport.serialMatches ? 'Match' : 'Diff'}
                  </div>
                  <div className="border border-[#28e5f5]/20 bg-[#020a0d] p-2">
                    GPIO: {determinismReport.gpioMatches ? 'Match' : 'Diff'}
                  </div>
                  <div className="border border-[#28e5f5]/20 bg-[#020a0d] p-2">
                    Buzzer: {determinismReport.buzzerMatches ? 'Match' : 'Diff'}
                  </div>
                </div>
                <label className="flex flex-col gap-1 font-mono text-xs text-[#c5f6fc]">
                  <span>Scrub emulated time: {replayScrubMs} / {determinismReport.runA.totalMs} ms</span>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(100, determinismReport.runA.totalMs)}
                    step={20}
                    value={replayScrubMs}
                    onChange={(e) => setReplayScrubMs(Number(e.target.value))}
                    className="deck-slider w-full"
                  />
                </label>
                {replaySample && (
                  <pre className="custom-scroll max-h-36 overflow-auto whitespace-pre-wrap border border-[#28e5f5]/20 bg-[#02080a] p-2.5 font-mono text-[11px] text-[#9df3c0]">
                    {`GPIO8: ${replaySample.pins[8] ? 'HIGH' : 'LOW'} · Buzzer: ${replaySample.buzzer ? `${replaySample.buzzer.freq} Hz` : 'Silent'}\n---\n${replaySample.serialText || '(no serial yet)'}`}
                  </pre>
                )}
              </div>

              <div className="flex flex-col gap-3 border border-[#28e5f5]/25 bg-[#041419] p-4 lg:col-span-6">
                <div className="flex items-center justify-between">
                  <span className="font-display text-sm font-bold text-[#e8fcff]">replay.json</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('editor');
                        handleRun(determinismReport.replay.inputs);
                      }}
                      className="cursor-pointer border border-[#28e5f5] bg-[#28e5f5]/15 px-3 py-1 font-mono text-xs text-[#8df4ff]"
                    >
                      Watch
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemix(bundle)}
                      className="cursor-pointer border border-[#28e5f5]/40 bg-[#020a0d] px-3 py-1 font-mono text-xs text-[#c5f6fc]"
                    >
                      Remix
                    </button>
                  </div>
                </div>
                {replayShareUrl && (
                  <div className="flex items-center gap-2 border border-[#28e5f5]/25 bg-[#020a0d] p-2">
                    <input
                      type="text"
                      readOnly
                      aria-label="Replay share link"
                      value={replayShareUrl}
                      className="min-w-0 flex-1 bg-transparent font-mono text-[11px] text-[#8df4ff] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void navigator.clipboard.writeText(replayShareUrl)}
                      aria-label="Copy replay link"
                      className="cursor-pointer text-[#7adbe6] hover:text-[#e8fcff]"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}
                <pre className="custom-scroll max-h-48 overflow-auto whitespace-pre-wrap border border-[#28e5f5]/20 bg-[#02080a] p-2.5 font-mono text-[11px] text-[#b9e8ef]">
                  {JSON.stringify(determinismReport.replay, null, 2)}
                </pre>
              </div>
            </div>
          ) : loadedReplay ? (
            <div className="border border-[#28e5f5]/25 bg-[#041419] p-4 font-mono text-xs text-[#c5f6fc]">
              Loaded replay: {loadedReplay.title || 'Shared replay'} ({loadedReplay.mode}, {loadedReplay.durationMs} ms). Click &ldquo;Run Determinism Check &amp; Build Replay&rdquo; to verify.
            </div>
          ) : (
            <p className="text-xs text-[#7adbe6]">
              Click the button on the Editor board to capture timestamped inputs, then run the determinism check here to verify and share a replay link.
            </p>
          )}
        </section>
      )}

      {/* TAB 4: Plan 3 Games & Signal City */}
      {activeTab === 'games' && (
        <StudioGamesPanel
          onLoadIntoEditor={(name, nextCode) => {
            setBundle((prev) => ({
              ...prev,
              manifest: {
                ...prev.manifest,
                formatVersion: PROJECT_FORMAT_VERSION,
                name,
                language: 'micropython',
              },
              code: nextCode,
            }));
            setActiveTab('editor');
          }}
        />
      )}

      {/* Source Review & Hardware Transfer Modal ("Make it real") */}
      {showMakeReal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Review source before flashing or running on hardware"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col gap-3 border border-[#28e5f5]/60 bg-[#041419] p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#28e5f5]/25 pb-3">
              <div>
                <h2 className="font-display text-base font-bold text-[#e8fcff]">
                  Make it real — Review source first
                </h2>
                <p className="text-xs text-[#7adbe6]">
                  Always inspect shared code as plain text before running it on a physical ESP32 board.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowMakeReal(false)}
                aria-label="Close hardware transfer dialog"
                className="cursor-pointer p-1 text-[#7adbe6] hover:text-white"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <pre className="custom-scroll max-h-60 overflow-auto whitespace-pre-wrap border border-[#28e5f5]/25 bg-[#02080a] p-3 font-mono text-xs text-[#d8f8fc]">
              {bundle.code}
            </pre>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-[#c5f6fc]">
              <input
                type="checkbox"
                checked={sourceReviewed}
                onChange={(e) => setSourceReviewed(e.target.checked)}
                className="h-4 w-4 accent-[#28e5f5]"
              />
              <span>I have reviewed this code and want to run it on real hardware.</span>
            </label>

            {serialStatus && (
              <div role="status" className="border border-[#28e5f5]/30 bg-[#020a0d] p-2.5 font-mono text-xs text-[#8df4ff]">
                {serialStatus}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              {onOpenFlashWorkbench && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMakeReal(false);
                    onOpenFlashWorkbench();
                  }}
                  className="cursor-pointer border border-[#28e5f5]/40 bg-[#020a0d] px-3 py-2 font-mono text-xs text-[#c5f6fc] hover:border-[#28e5f5]"
                >
                  Open Firmware Flasher (.bin)
                </button>
              )}
              <button
                type="button"
                disabled={!sourceReviewed || serialBusy || bundle.manifest.language !== 'micropython'}
                onClick={() => void handleSendWebSerialRawRepl()}
                className="inline-flex cursor-pointer items-center gap-1.5 border border-[#28e5f5] bg-[#28e5f5] px-4 py-2 font-mono text-xs font-semibold text-[#021217] hover:bg-[#8df4ff] disabled:opacity-45"
              >
                <Usb className="h-4 w-4" aria-hidden="true" />
                {serialBusy ? 'Sending…' : 'Send via WebSerial Raw REPL'}
              </button>
            </div>
            {lastRun && (
              <p className="font-mono text-[11px] text-[#66b2bd]">
                Last emulated run: {lastRun.totalMs} ms · {lastRun.gpioLog.length} GPIO transitions
              </p>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
