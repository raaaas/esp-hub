// SPDX-License-Identifier: Apache-2.0
// Parts & Pinouts workspace: datasheet-accurate Boards & Modules catalog (CC1101, RC522, sensors, relays),
// free zero-API-key Datasheet Parser, and canonical GitHub PR JSON templates.

import {useMemo, useState, type ChangeEvent} from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  HARDWARE_TEMPLATES,
  buildHardwareGitHubPath,
  type AnyHardwareSpec,
  type BoardSpec,
  type HardwareKind,
  type ModuleSpec,
  type TemplateCategory,
} from '../utils/hardwareCatalog';
import {parseDatasheetText, type DatasheetParseResult} from '../utils/datasheetParser';

export interface StudioHardwarePanelProps {
  boards: BoardSpec[];
  modules: ModuleSpec[];
  customIds: string[];
  onWireModule: (moduleId: string) => void;
  onSelectBoard: (boardId: string) => void;
  onHardwareSaved: (spec: AnyHardwareSpec) => void;
  onHardwareDeleted: (id: string) => void;
}

type HardwareSubTab = 'catalog' | 'parser' | 'templates';

const SAMPLE_DATASHEETS: Array<{label: string; kind: HardwareKind; name: string; text: string}> = [
  {
    label: 'CC1101 RF sample',
    kind: 'rf',
    name: 'CC1101 Sub-GHz RF',
    text: `TI CC1101 Low-Power Sub-1 GHz RF Transceiver
Operating voltage: 1.8V to 3.6V (3.3V only, not 5V tolerant)
Current: 15-34 mA TX/RX
| 1 | GND | Ground |
| 2 | VCC | 3.3V supply only |
| 3 | GDO0 | Digital sync / TX-RX interrupt |
| 4 | CSN | SPI chip select active-low |
| 5 | SCK | SPI clock input |
| 6 | MOSI | SPI SI data in |
| 7 | MISO | SPI SO data out |
| 8 | GDO2 | Optional status output |`,
  },
  {
    label: 'SHT31 Sensor sample',
    kind: 'sensor',
    name: 'SHT31 Temp/Humidity',
    text: `Sensirion SHT31 Temperature & Humidity Sensor
Supply: 3.3V, I2C address 0x44 or 0x45, pull-up resistor 10k recommended
1,VCC,3.3V power supply
2,GND,Ground
3,SCL,I2C clock
4,SDA,I2C data`,
  },
  {
    label: 'Relay 2-Ch sample',
    kind: 'relay',
    name: '2-Channel 5V Relay',
    text: `2-Channel 5V Optocoupled Relay Module
Supply: 5V coil, mains AC 250VAC 10A rated, active-low trigger
1  VCC   5V coil supply
2  GND   Ground
3  IN1   Channel 1 trigger (active-low)
4  IN2   Channel 2 trigger (active-low)`,
  },
];

export function StudioHardwarePanel({
  boards,
  modules,
  customIds,
  onWireModule,
  onSelectBoard,
  onHardwareSaved,
  onHardwareDeleted,
}: StudioHardwarePanelProps) {
  const [subTab, setSubTab] = useState<HardwareSubTab>('catalog');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  // Datasheet parser state
  const [rawText, setRawText] = useState('');
  const [datasheetUrl, setDatasheetUrl] = useState('');
  const [nameHint, setNameHint] = useState('');
  const [kindHint, setKindHint] = useState<string>('auto');
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parseResult, setParseResult] = useState<DatasheetParseResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  // Template state
  const [activeTemplate, setActiveTemplate] = useState<TemplateCategory>('module');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const customSet = useMemo(() => new Set(customIds), [customIds]);

  const filteredModules = useMemo(() => {
    if (categoryFilter === 'all') return modules;
    if (categoryFilter === 'board') return [];
    return modules.filter((m) => m.kind === categoryFilter);
  }, [categoryFilter, modules]);

  const showBoards = categoryFilter === 'all' || categoryFilter === 'board';

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const downloadJson = (fileName: string, content: string) => {
    const blob = new Blob([content], {type: 'application/json;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParseError(null);
    if (file.size > 1_500_000) {
      setParseError('File is larger than 1.5 MB. Paste only the pinout table section instead.');
      return;
    }
    try {
      if (/\.pdf$/i.test(file.name)) {
        setParseError(
          'Local PDF upload is not parsed in-browser — paste the copied pinout table below or enter the public PDF URL to extract automatically.',
        );
        return;
      }
      const text = await file.text();
      setRawText(text.slice(0, 150_000));
      if (!nameHint) setNameHint(file.name.replace(/\.[^.]+$/, ''));
    } catch {
      setParseError('Could not read file.');
    }
  };

  const handleParse = async () => {
    setParsing(true);
    setParseError(null);
    setSaveMessage(null);
    try {
      if (rawText.trim()) {
        // Fast local zero-cost parse in browser
        const local = parseDatasheetText(rawText, {
          nameHint: nameHint.trim() || undefined,
          kindHint: kindHint !== 'auto' ? (kindHint as HardwareKind) : undefined,
          sourceUrl: datasheetUrl.trim() || undefined,
        });
        setParseResult(local);
      } else if (datasheetUrl.trim()) {
        // Free SSRF-safe server-side fetch + FlateDecode PDF / HTML / text extraction
        const res = await fetch('/api/studio/hardware/parse-datasheet', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            url: datasheetUrl.trim(),
            nameHint: nameHint.trim() || undefined,
            kindHint,
          }),
        });
        const data = (await res.json()) as DatasheetParseResult & {error?: string};
        if (!res.ok) {
          setParseError(data.error || 'Could not parse datasheet URL.');
        } else {
          setParseResult(data);
        }
      } else {
        setParseError('Paste datasheet pinout text, load a sample, or enter a public HTTPS datasheet URL.');
      }
    } catch {
      setParseError('Could not reach parser endpoint. Try pasting the pinout table text directly.');
    } finally {
      setParsing(false);
    }
  };

  const handleSaveParsed = async (wireAfterSave: boolean) => {
    if (!parseResult) return;
    setSaving(true);
    setSaveMessage(null);
    try {
      const res = await fetch('/api/studio/hardware', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({spec: parseResult.spec}),
      });
      const data = (await res.json()) as {
        saved?: boolean;
        spec?: AnyHardwareSpec;
        githubPath?: string;
        error?: string;
      };
      if (!res.ok || !data.spec) {
        setSaveMessage(data.error || `Save failed (${res.status}).`);
        return;
      }
      onHardwareSaved(data.spec);
      setSaveMessage(`Saved "${data.spec.name}" to library. Ready for GitHub PR at ${data.githubPath}.`);
      if (wireAfterSave) {
        if (data.spec.kind === 'board') onSelectBoard(data.spec.id);
        else onWireModule(data.spec.id);
      }
    } catch {
      setSaveMessage('Network error while saving hardware entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCustom = async (id: string) => {
    try {
      const res = await fetch(`/api/studio/hardware/${encodeURIComponent(id)}`, {method: 'DELETE'});
      if (res.ok) onHardwareDeleted(id);
    } catch {
      // ignore offline error
    }
  };

  const templateObj = HARDWARE_TEMPLATES[activeTemplate];
  const templateJson = JSON.stringify(templateObj, null, 2);
  const templatePath = buildHardwareGitHubPath(templateObj);

  return (
    <section className="flex flex-col gap-4 border border-[#28e5f5]/30 bg-[#020a0d] p-4">
      {/* Sub-navigation header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#28e5f5]/20 pb-3">
        <div>
          <h2 className="font-display text-base font-bold text-[#e8fcff]">
            Hardware Library, Datasheet Parser &amp; GitHub Templates
          </h2>
          <p className="text-xs text-[#7adbe6]">
            Datasheet-accurate ESP32 pinouts, RF/RFID/sensor/relay modules, free pinout extraction, and PR-ready JSON files.
          </p>
        </div>

        <div role="tablist" aria-label="Hardware library views" className="flex flex-wrap items-center gap-1">
          {(
            [
              {id: 'catalog', label: 'Catalog', icon: Plus},
              {id: 'parser', label: 'Datasheet Parser', icon: Sparkles},
              {id: 'templates', label: 'GitHub Templates', icon: FileText},
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSubTab(t.id)}
                className={`inline-flex cursor-pointer items-center gap-1.5 border px-3 py-1.5 font-mono text-xs transition-colors ${
                  active
                    ? 'border-[#28e5f5] bg-[#28e5f5]/18 text-[#8df4ff]'
                    : 'border-[#28e5f5]/20 bg-[#041419] text-[#7adbe6] hover:border-[#28e5f5]/50'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* SUB-TAB 1: Catalog */}
      {subTab === 'catalog' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              {id: 'all', label: `All (${boards.length + modules.length})`},
              {id: 'board', label: `Boards (${boards.length})`},
              {id: 'rf', label: 'RF / Sub-GHz'},
              {id: 'rfid', label: 'RFID / NFC'},
              {id: 'sensor', label: 'Sensors'},
              {id: 'display', label: 'Displays'},
              {id: 'relay', label: 'Relays'},
              {id: 'actuator', label: 'LED / Actuators'},
              {id: 'storage', label: 'Storage'},
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setCategoryFilter(f.id)}
                className={`cursor-pointer border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                  categoryFilter === f.id
                    ? 'border-[#28e5f5] bg-[#28e5f5]/20 text-[#e8fcff]'
                    : 'border-[#28e5f5]/25 bg-[#041419] text-[#7adbe6] hover:border-[#28e5f5]/60'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {showBoards && (
            <div className="flex flex-col gap-2">
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#66b2bd]">
                ESP32 Boards (datasheet-accurate headers)
              </h3>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {boards.map((board) => (
                  <article key={board.id} className="flex flex-col justify-between gap-2.5 border border-[#28e5f5]/25 bg-[#041419] p-3">
                    <div className="flex flex-col gap-1">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-display text-sm font-bold text-[#e8fcff]">{board.name}</h4>
                        <span className="shrink-0 font-mono text-[10px] text-[#7adbe6]">
                          {board.leftPins.length + board.rightPins.length} pins
                        </span>
                      </div>
                      <p className="font-mono text-[11px] text-[#8df4ff]">
                        {board.mcuArch} · {board.clockMhz} MHz · {board.flashMb} MB · {board.usbConnector}
                      </p>
                      <p className="text-xs text-[#a6dce4]">{board.description}</p>
                      <p className="font-mono text-[10px] text-[#66b2bd]">
                        SPI: {board.defaultSpi.sck}/{board.defaultSpi.mosi}/{board.defaultSpi.miso}/{board.defaultSpi.cs} · I2C: {board.defaultI2c.sda}/{board.defaultI2c.scl}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#28e5f5]/15 pt-2">
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <a
                          href={board.datasheetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#8df4ff] hover:underline"
                        >
                          <span>Datasheet</span>
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                        <a
                          href={board.pinoutRefUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#66b2bd] hover:text-[#e8fcff]"
                        >
                          <span>Guide</span>
                        </a>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {customSet.has(board.id) && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteCustom(board.id)}
                            aria-label={`Delete ${board.name}`}
                            className="cursor-pointer p-1 text-[#7adbe6] hover:text-[#ff9c9a]"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onSelectBoard(board.id)}
                          className="cursor-pointer border border-[#28e5f5] bg-[#28e5f5]/15 px-2.5 py-1 font-mono text-[11px] text-[#8df4ff] hover:bg-[#28e5f5]/25"
                        >
                          Use Board
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}

          {filteredModules.length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#66b2bd]">
                Modules, RF, RFID, Sensors &amp; Relays
              </h3>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {filteredModules.map((mod) => (
                  <article key={mod.id} className="flex flex-col justify-between gap-2.5 border border-[#28e5f5]/25 bg-[#041419] p-3">
                    <div className="flex flex-col gap-1">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-display text-sm font-bold text-[#e8fcff]">{mod.name}</h4>
                        <span
                          className={`shrink-0 font-mono text-[10px] font-semibold ${
                            mod.fiveVoltTolerant ? 'text-[#4ade80]' : 'text-[#ffb085]'
                          }`}
                        >
                          {mod.bus} · {mod.logicVoltage}
                        </span>
                      </div>
                      <p className="font-mono text-[11px] text-[#7adbe6]">
                        Supply: {mod.operatingVoltage}
                        {mod.i2cAddresses?.length ? ` · Addr: ${mod.i2cAddresses.join(', ')}` : ''}
                      </p>
                      <p className="text-xs text-[#a6dce4]">{mod.description}</p>
                      {mod.warnings[0] && (
                        <p className="flex items-start gap-1 text-[11px] text-[#ffb085]">
                          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>{mod.warnings[0]}</span>
                        </p>
                      )}
                      <div className="mt-1 font-mono text-[10px] text-[#66b2bd]">
                        Pins: {mod.pins.map((p) => p.name).join(' · ')}
                      </div>
                      {mod.dataOutputs && mod.dataOutputs.length > 0 && (
                        <div className="font-mono text-[10px] text-[#86efac]">
                          Data: {mod.dataOutputs.map((d) => (d.unit ? `${d.label} (${d.unit})` : d.label)).join(' · ')}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#28e5f5]/15 pt-2">
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        {mod.datasheetUrl && (
                          <a
                            href={mod.datasheetUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#8df4ff] hover:underline"
                          >
                            <span>Datasheet</span>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        )}
                        {mod.referenceUrl && mod.referenceUrl !== mod.datasheetUrl && (
                          <a
                            href={mod.referenceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#66b2bd] hover:text-[#e8fcff]"
                          >
                            Wiring Ref
                          </a>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {customSet.has(mod.id) && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteCustom(mod.id)}
                            aria-label={`Delete ${mod.name}`}
                            className="cursor-pointer p-1 text-[#7adbe6] hover:text-[#ff9c9a]"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onWireModule(mod.id)}
                          className="cursor-pointer border border-[#28e5f5] bg-[#28e5f5]/15 px-2.5 py-1 font-mono text-[11px] text-[#8df4ff] hover:bg-[#28e5f5]/25"
                        >
                          Wire on Board
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: Free Zero-Cost Datasheet Parser */}
      {subTab === 'parser' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="flex flex-col gap-3 border border-[#28e5f5]/25 bg-[#041419] p-4 lg:col-span-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-[#e8fcff]">
                Free Datasheet Pinout Extractor
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {SAMPLE_DATASHEETS.map((sample) => (
                  <button
                    key={sample.label}
                    type="button"
                    onClick={() => {
                      setNameHint(sample.name);
                      setKindHint(sample.kind);
                      setRawText(sample.text);
                      setParseError(null);
                      setSaveMessage(null);
                    }}
                    className="cursor-pointer border border-[#28e5f5]/30 bg-[#020a0d] px-2 py-1 font-mono text-[10px] text-[#8df4ff] hover:border-[#28e5f5]"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs text-[#7adbe6]">
                <span>Part Name (optional)</span>
                <input
                  type="text"
                  value={nameHint}
                  onChange={(e) => setNameHint(e.target.value)}
                  placeholder="e.g. SX1278 LoRa RA-02"
                  className="border border-[#28e5f5]/30 bg-[#020a0d] px-2.5 py-1.5 font-mono text-xs text-[#e8fcff] focus:border-[#28e5f5] focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#7adbe6]">
                <span>Part Type</span>
                <select
                  value={kindHint}
                  onChange={(e) => setKindHint(e.target.value)}
                  className="border border-[#28e5f5]/30 bg-[#020a0d] px-2.5 py-1.5 font-mono text-xs text-[#e8fcff] focus:border-[#28e5f5] focus:outline-none"
                >
                  <option value="auto">Auto-detect</option>
                  <option value="board">Board (ESP32)</option>
                  <option value="rf">RF / Sub-GHz</option>
                  <option value="rfid">RFID / NFC</option>
                  <option value="sensor">Sensor</option>
                  <option value="display">Display</option>
                  <option value="relay">Relay</option>
                  <option value="actuator">Actuator / LED</option>
                  <option value="storage">Storage / SD</option>
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-1 text-xs text-[#7adbe6]">
              <span className="inline-flex items-center gap-1">
                <Globe className="h-3.5 w-3.5 text-[#28e5f5]" aria-hidden="true" />
                Public HTTPS Datasheet URL (optional — text/HTML/PDF)
              </span>
              <input
                type="url"
                value={datasheetUrl}
                onChange={(e) => setDatasheetUrl(e.target.value)}
                placeholder="https://www.ti.com/lit/ds/symlink/cc1101.pdf"
                className="border border-[#28e5f5]/30 bg-[#020a0d] px-2.5 py-1.5 font-mono text-xs text-[#e8fcff] focus:border-[#28e5f5] focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs text-[#7adbe6]">
              <span>Paste pinout table (Markdown, CSV, bullet list, or datasheet text)</span>
              <textarea
                rows={7}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={`| 1 | VCC | 3.3V only |\n| 2 | GND | Ground |\n| 3 | SCL | I2C clock |\n| 4 | SDA | I2C data |`}
                className="custom-scroll border border-[#28e5f5]/30 bg-[#020a0d] p-2.5 font-mono text-xs text-[#e8fcff] focus:border-[#28e5f5] focus:outline-none"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 border border-[#28e5f5]/30 bg-[#020a0d] px-3 py-1.5 font-mono text-xs text-[#c5f6fc] hover:border-[#28e5f5]">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Load .txt/.md/.csv</span>
                <input
                  type="file"
                  accept=".txt,.md,.csv,.tsv,.pdf"
                  onChange={(e) => void handleFileUpload(e)}
                  className="sr-only"
                />
              </label>

              <button
                type="button"
                data-testid="parse-datasheet-button"
                disabled={parsing}
                onClick={() => void handleParse()}
                className="inline-flex cursor-pointer items-center gap-1.5 border border-[#28e5f5] bg-[#28e5f5] px-4 py-2 font-mono text-xs font-semibold text-[#021217] hover:bg-[#8df4ff] disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                {parsing ? 'Extracting…' : 'Extract Pinout'}
              </button>
            </div>

            {parseError && (
              <div role="alert" className="border border-[#ff7a3d]/50 bg-[#24130a] p-2.5 text-xs text-[#ffd0b8]">
                {parseError}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-3 border border-[#28e5f5]/25 bg-[#041419] p-4 lg:col-span-6">
            <h3 className="font-display text-sm font-bold text-[#e8fcff]">Extracted Spec &amp; GitHub JSON</h3>
            {parseResult ? (
              <>
                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#8df4ff]">
                  <span>{parseResult.spec.name}</span>
                  <span>·</span>
                  <span>{parseResult.spec.kind.toUpperCase()}</span>
                  <span>·</span>
                  <span>{parseResult.extractedPinCount} pin(s)</span>
                  <span>·</span>
                  <span className={parseResult.confidence === 'high' ? 'text-[#4ade80]' : 'text-[#ffb085]'}>
                    {parseResult.confidence} confidence
                  </span>
                </div>

                {parseResult.notes.map((n, idx) => (
                  <p key={idx} className="text-xs text-[#a6dce4]">
                    {n}
                  </p>
                ))}

                {parseResult.spec.warnings.length > 0 && (
                  <div className="flex flex-col gap-1 border border-[#ff7a3d]/40 bg-[#24130a] p-2.5 text-[11px] text-[#ffd0b8]">
                    {parseResult.spec.warnings.map((w, idx) => (
                      <div key={idx} className="flex items-start gap-1.5">
                        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-[#ff7a3d]" aria-hidden="true" />
                        <span>{w}</span>
                      </div>
                    ))}
                  </div>
                )}

                {'dataOutputs' in parseResult.spec && parseResult.spec.dataOutputs && parseResult.spec.dataOutputs.length > 0 && (
                  <div className="flex flex-col gap-1 border border-[#4ade80]/30 bg-[#041d14] p-2.5 text-[11px] text-[#a7f3d0]">
                    <div className="font-mono text-[10px] font-semibold uppercase tracking-wide text-[#4ade80]">
                      Detected Output Data &amp; Frames (Live Debugger Ready)
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10.5px]">
                      {parseResult.spec.dataOutputs.map((d) => (
                        <span key={d.key}>
                          {d.label}: {d.sampleValue}
                          {d.unit ? ` ${d.unit}` : ''}
                          {d.registerOrFrame ? ` (${d.registerOrFrame})` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <pre className="custom-scroll max-h-56 overflow-auto whitespace-pre-wrap border border-[#28e5f5]/20 bg-[#02080a] p-2.5 font-mono text-[11px] text-[#b9e8ef]">
                  {JSON.stringify(parseResult.spec, null, 2)}
                </pre>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveParsed(true)}
                    className="cursor-pointer border border-[#28e5f5] bg-[#28e5f5] px-3 py-1.5 font-mono text-xs font-semibold text-[#021217] hover:bg-[#8df4ff] disabled:opacity-50"
                  >
                    {saving ? 'Saving…' : 'Save & Wire on Board'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyText('parsed-json', JSON.stringify(parseResult.spec, null, 2))}
                    className="inline-flex cursor-pointer items-center gap-1 border border-[#28e5f5]/40 bg-[#020a0d] px-3 py-1.5 font-mono text-xs text-[#c5f6fc] hover:border-[#28e5f5]"
                  >
                    {copiedId === 'parsed-json' ? <Check className="h-3.5 w-3.5 text-[#4ade80]" /> : <Copy className="h-3.5 w-3.5" />}
                    Copy GitHub JSON
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadJson(`${parseResult.spec.id}.json`, JSON.stringify(parseResult.spec, null, 2))
                    }
                    className="inline-flex cursor-pointer items-center gap-1 border border-[#28e5f5]/40 bg-[#020a0d] px-3 py-1.5 font-mono text-xs text-[#c5f6fc] hover:border-[#28e5f5]"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download
                  </button>
                </div>

                {saveMessage && (
                  <div role="status" className="border border-[#28e5f5]/35 bg-[#020a0d] p-2 font-mono text-[11px] text-[#8df4ff]">
                    {saveMessage}
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-[#7adbe6]">
                Runs completely free using local pattern matching (plus optional server-side text extraction for public HTTPS HTML/PDF datasheets up to 2 MB). Load one of the samples on the left to preview instant pinout extraction.
              </p>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 3: Canonical GitHub PR JSON Templates */}
      {subTab === 'templates' && (
        <div className="flex flex-col gap-3 border border-[#28e5f5]/25 bg-[#041419] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  {id: 'board', label: 'Board (ESP32)'},
                  {id: 'module', label: 'Module (RF / RFID / Display)'},
                  {id: 'sensor', label: 'Sensor (I2C / 1-Wire)'},
                  {id: 'relay', label: 'Relay / Actuator'},
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTemplate(t.id)}
                  className={`cursor-pointer border px-3 py-1.5 font-mono text-xs ${
                    activeTemplate === t.id
                      ? 'border-[#28e5f5] bg-[#28e5f5]/18 text-[#8df4ff]'
                      : 'border-[#28e5f5]/25 bg-[#020a0d] text-[#7adbe6] hover:border-[#28e5f5]/50'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void copyText(`tpl-${activeTemplate}`, templateJson)}
                className="inline-flex cursor-pointer items-center gap-1 border border-[#28e5f5]/40 bg-[#020a0d] px-3 py-1.5 font-mono text-xs text-[#c5f6fc] hover:border-[#28e5f5]"
              >
                {copiedId === `tpl-${activeTemplate}` ? (
                  <Check className="h-3.5 w-3.5 text-[#4ade80]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                Copy Template
              </button>
              <button
                type="button"
                onClick={() => downloadJson(`${templateObj.id}.json`, templateJson)}
                className="inline-flex cursor-pointer items-center gap-1 border border-[#28e5f5] bg-[#28e5f5]/15 px-3 py-1.5 font-mono text-xs text-[#8df4ff] hover:bg-[#28e5f5]/25"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Download JSON
              </button>
            </div>
          </div>

          <div className="font-mono text-[11px] text-[#7adbe6]">
            Submit as Pull Request file: <span className="text-[#e8fcff]">{templatePath}</span> (see{' '}
            <span className="text-[#e8fcff]">hardware/README.md</span> in repo)
          </div>

          <pre className="custom-scroll max-h-80 overflow-auto whitespace-pre-wrap border border-[#28e5f5]/20 bg-[#02080a] p-3 font-mono text-xs text-[#b9e8ef]">
            {templateJson}
          </pre>
        </div>
      )}
    </section>
  );
}
