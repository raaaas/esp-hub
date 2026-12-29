import {Clock, Trash2} from 'lucide-react';
import type {FlashHistoryItem, FirmwareTheme} from '../types/firmware';
import {formatDuration} from '../utils/flashUtils';

interface HistoryViewProps {
  items: FlashHistoryItem[];
  onClear: () => void;
  onSelectFirmware: (firmwareId: string) => void;
  theme: FirmwareTheme;
}

export function HistoryView({items, onClear, onSelectFirmware}: HistoryViewProps) {
  return (
    <main className="custom-scroll mx-auto flex min-h-0 w-full max-w-[1280px] flex-1 flex-col gap-5 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8">
      <div className="chamfer-lg flex flex-1 flex-col gap-5 border border-[#28e5f5]/65 bg-[#041419]/92 p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#28e5f5]/30 pb-4">
          <div>
            <h1 className="font-display text-3xl font-bold tracking-wide text-[#e0fbff]">Flash Logs</h1>
            <p className="mt-1 text-sm text-[#8bc9d1]">
              Recent hardware flashes and simulated install runs stored locally in this browser.
            </p>
          </div>

          {items.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="chamfer-sm inline-flex items-center gap-2 border border-[#ff7a3d]/55 bg-[#2a130f]/80 px-3.5 py-2 font-mono text-xs font-medium text-[#ffb085] transition-colors hover:border-[#ff3e3a] cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Clear Logs</span>
            </button>
          )}
        </div>

        {items.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 border border-[#28e5f5]/25 bg-[#020a0d]/85 py-20 text-center">
            <Clock className="h-8 w-8 text-[#28e5f5]/60" aria-hidden="true" />
            <h2 className="font-display text-lg font-semibold text-[#e0fbff]">No flash sessions recorded</h2>
            <p className="max-w-md text-sm text-[#7adbe6]">
              Complete a real Web Serial flash or run a simulated install sequence to log your board, offset, and duration here.
            </p>
            <button
              type="button"
              onClick={() => onSelectFirmware('space-observatory')}
              className="chamfer-sm mt-2 border border-[#28e5f5] bg-[#28e5f5] px-5 py-2.5 font-display text-xs font-bold tracking-wider text-[#021217] cursor-pointer"
            >
              Open Flash Sequence
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto border border-[#28e5f5]/35 bg-[#020a0d]/92">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#28e5f5]/25 bg-[#061c23] font-mono text-xs font-medium text-[#8df4ff]">
                  <th className="px-4 py-3">Firmware</th>
                  <th className="px-4 py-3">Board / Chip</th>
                  <th className="px-4 py-3">Binary</th>
                  <th className="px-4 py-3">Offset</th>
                  <th className="px-4 py-3">Baud</th>
                  <th className="px-4 py-3">Duration</th>
                  <th className="px-4 py-3">Mode</th>
                  <th className="px-4 py-3 text-right">Time</th>
                </tr>
              </thead>
              <tbody>
                {items.map((entry) => (
                  <tr
                    key={entry.id}
                    className="border-b border-[#28e5f5]/10 text-[#d8f8fc] transition-colors hover:bg-[#08262e]/60"
                  >
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onSelectFirmware(entry.firmwareId)}
                        className="font-display font-semibold hover:underline cursor-pointer"
                        style={{color: entry.accent}}
                      >
                        {entry.firmwareName}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div>{entry.boardLabel}</div>
                      <div className="font-mono text-[#6dbcc6]">{entry.chip}</div>
                    </td>
                    <td className="max-w-[200px] truncate px-4 py-3 font-mono text-xs text-[#a8e2ea]">
                      {entry.binaryName}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#8df4ff]">
                      {entry.offsetHex}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#a8e2ea]">
                      {entry.baudrate}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#a8e2ea]">
                      {formatDuration(entry.durationSec)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">
                      <span className={entry.status === 'success' ? 'text-[#4ade80]' : 'text-[#ff6a67]'}>
                        {entry.mode === 'hardware' ? 'USB' : 'SIM'} · {entry.status === 'success' ? 'OK' : 'ERR'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#6dbcc6]">
                      {entry.timestamp}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </main>
  );
}
