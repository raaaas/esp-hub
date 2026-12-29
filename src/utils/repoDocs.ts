import {REPO_DOSSIERS} from '../data/repoDossiers';
import type {FirmwareProject, RepoDossier} from '../types/firmware';
import {REPO_CATEGORY_LABELS} from './hubUtils';
import {buildRepoPath} from './routeUtils';

/**
 * Splits a multi-line textarea into clean trimmed bullet items, stripping
 * leading markdown bullet prefixes like "- ", "* ", or "• ".
 */
export function parseBulletLines(raw: string, maxItems = 12, maxLength = 260): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•]+|\d+[.)])\s*/, '').trim())
    .filter(Boolean)
    .slice(0, maxItems)
    .map((line) => line.slice(0, maxLength));
}

/**
 * Parses step lines of the form "Title: detail" (or plain single-line descriptions).
 */
export function parseStepLines(
  raw: string,
  maxItems = 8,
): Array<{title: string; detail: string}> {
  const lines = parseBulletLines(raw, maxItems, 360);
  return lines.map((line, index) => {
    const colonIdx = line.indexOf(':');
    if (colonIdx > 1 && colonIdx < 80) {
      const title = line.slice(0, colonIdx).trim();
      const detail = line.slice(colonIdx + 1).trim();
      if (title && detail) {
        return {title: title.slice(0, 80), detail: detail.slice(0, 300)};
      }
    }
    return {title: `Step ${index + 1}`, detail: line.slice(0, 300)};
  });
}

/**
 * Sanitizes an untrusted/partial RepoDossier payload from a form or API request.
 * Returns undefined if no usable fields were provided.
 */
export function sanitizeCustomDossier(raw: unknown): Partial<RepoDossier> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;

  const cleanStr = (val: unknown, max: number): string | undefined => {
    if (typeof val !== 'string') return undefined;
    const trimmed = val.trim();
    return trimmed ? trimmed.slice(0, max) : undefined;
  };

  const cleanList = (val: unknown, maxItems = 12, maxLen = 260): string[] | undefined => {
    if (!Array.isArray(val)) return undefined;
    const items = val
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean)
      .slice(0, maxItems)
      .map((item) => item.slice(0, maxLen));
    return items.length > 0 ? items : undefined;
  };

  const cleanSteps = (
    val: unknown,
  ): Array<{title: string; detail: string}> | undefined => {
    if (!Array.isArray(val)) return undefined;
    const steps = val
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null;
        const e = entry as Record<string, unknown>;
        const title = cleanStr(e.title, 80);
        const detail = cleanStr(e.detail, 300);
        if (!title || !detail) return null;
        return {title, detail};
      })
      .filter((s): s is {title: string; detail: string} => s !== null)
      .slice(0, 8);
    return steps.length > 0 ? steps : undefined;
  };

  const out: Partial<RepoDossier> = {};
  const plainSummary = cleanStr(obj.plainSummary, 1000);
  const oneLineNot = cleanStr(obj.oneLineNot, 280);
  const isList = cleanList(obj.isList);
  const isNotList = cleanList(obj.isNotList);
  const howItWorks = cleanSteps(obj.howItWorks);
  const bestFor = cleanList(obj.bestFor, 8, 220);
  const skipIf = cleanList(obj.skipIf, 8, 220);
  const needsExtraHardware = cleanStr(obj.needsExtraHardware, 500);
  const legalOrSafetyNote = cleanStr(obj.legalOrSafetyNote, 500);

  if (plainSummary) out.plainSummary = plainSummary;
  if (oneLineNot) out.oneLineNot = oneLineNot;
  if (isList) out.isList = isList;
  if (isNotList) out.isNotList = isNotList;
  if (howItWorks) out.howItWorks = howItWorks;
  if (bestFor) out.bestFor = bestFor;
  if (skipIf) out.skipIf = skipIf;
  if (needsExtraHardware) out.needsExtraHardware = needsExtraHardware;
  if (legalOrSafetyNote) out.legalOrSafetyNote = legalOrSafetyNote;

  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Returns the full plain-English dossier for a firmware project.
 * Priority: built-in authored guide -> user-provided custom guide -> honest fallback.
 */
export function getRepoDossier(fw: FirmwareProject): RepoDossier {
  const authored = REPO_DOSSIERS[fw.id];
  if (authored) return authored;

  const categoryLabel = REPO_CATEGORY_LABELS[fw.category ?? 'utilities'];
  const chipList = fw.chips.length > 0 ? fw.chips.join(', ') : 'ESP32';
  const defaultOffset = fw.boards[0]?.defaultOffset ?? '0x0';
  const custom = fw.customDossier;

  const fallback: RepoDossier = {
    plainSummary:
      fw.description ||
      `${fw.tagline} This is a community-submitted ${categoryLabel} repository targeting ${chipList}.`,
    oneLineNot:
      'Community submission — not independently audited by ESPHub; verify binaries, wiring, and offsets on its GitHub repo first.',
    isList: [
      `A community-submitted ${categoryLabel.toLowerCase()} firmware targeting ${chipList}.`,
      fw.tagline,
      fw.repo
        ? `Linked directly to the upstream GitHub repository (${fw.repo}) for release binaries and source inspection.`
        : 'Flashable using your own local .bin files via Web Serial.',
      `Configured with a default flash offset of ${defaultOffset} at ${fw.defaultBaud} baud.`,
    ],
    isNotList: [
      'Not independently reviewed, audited, or hardware-tested by ESPHub.',
      'Not guaranteed to include a pre-compiled merged .bin for your exact board pinout or screen.',
      'Not a substitute for reading the upstream GitHub README for required add-ons, wiring, and legal notes.',
    ],
    howItWorks: [
      {
        title: 'Read the upstream GitHub README first',
        detail:
          'Check required peripherals, screen drivers, and exact board revisions before flashing community firmware.',
      },
      {
        title: 'Verify chip & flash offset',
        detail: `Confirm your board matches ${chipList} and check whether release assets expect ${defaultOffset} or a split IDF layout.`,
      },
      {
        title: 'Flash & monitor serial logs',
        detail:
          'Run the Flash Workbench and watch the serial console on first boot to confirm startup messages.',
      },
    ],
    bestFor: [
      `Builders already familiar with ${fw.name} who want faster browser-based Web Serial flashing.`,
      'Tinkerers testing newly added community ESP32 repositories.',
    ],
    skipIf: [
      'You are looking for beginner-tested documentation and step-by-step wiring guides.',
      'You are unsure whether your specific board variant matches the upstream release files.',
    ],
    needsExtraHardware: `Check ${fw.repo ?? 'the upstream repo'} for exact wiring, antennas, displays, or sensors required beyond a bare ${chipList} board.`,
    alternatives: [],
    isAutoGenerated: true,
  };

  if (!custom) return fallback;

  const hasUserExplanation = Boolean(
    custom.plainSummary ||
      (custom.isList && custom.isList.length > 0) ||
      (custom.isNotList && custom.isNotList.length > 0),
  );

  return {
    plainSummary: custom.plainSummary || fallback.plainSummary,
    oneLineNot:
      custom.oneLineNot ||
      (custom.isNotList && custom.isNotList[0]) ||
      fallback.oneLineNot,
    isList: custom.isList && custom.isList.length > 0 ? custom.isList : fallback.isList,
    isNotList:
      custom.isNotList && custom.isNotList.length > 0 ? custom.isNotList : fallback.isNotList,
    howItWorks:
      custom.howItWorks && custom.howItWorks.length > 0
        ? custom.howItWorks
        : fallback.howItWorks,
    bestFor: custom.bestFor && custom.bestFor.length > 0 ? custom.bestFor : fallback.bestFor,
    skipIf: custom.skipIf && custom.skipIf.length > 0 ? custom.skipIf : fallback.skipIf,
    needsExtraHardware: custom.needsExtraHardware || fallback.needsExtraHardware,
    alternatives: custom.alternatives ?? fallback.alternatives,
    legalOrSafetyNote: custom.legalOrSafetyNote,
    isAutoGenerated: !hasUserExplanation,
  };
}

/**
 * Resolves alternative/comparison repo entries against the live catalog,
 * skipping any missing IDs or self-references.
 */
export function resolveRepoComparisons(
  fw: FirmwareProject,
  catalog: FirmwareProject[],
): Array<{repo: FirmwareProject; reason: string}> {
  const dossier = getRepoDossier(fw);
  const byId = new Map(catalog.map((item) => [item.id, item]));
  const out: Array<{repo: FirmwareProject; reason: string}> = [];

  for (const alt of dossier.alternatives) {
    if (alt.repoId === fw.id) continue;
    const target = byId.get(alt.repoId);
    if (target) {
      out.push({repo: target, reason: alt.reason});
    }
  }

  // Fallback for community repos: show up to 2 curated repos in the same category
  if (out.length === 0) {
    const sameCat = catalog.filter(
      (item) => item.id !== fw.id && (item.category ?? 'utilities') === (fw.category ?? 'utilities'),
    );
    for (const candidate of sameCat.slice(0, 2)) {
      out.push({
        repo: candidate,
        reason: `Another ${REPO_CATEGORY_LABELS[candidate.category ?? 'utilities'].toLowerCase()} option in the catalog.`,
      });
    }
  }

  return out;
}

/**
 * Builds the clean, shareable path for a dedicated repository guide page.
 */
export function buildRepoPageUrl(repoId: string): string {
  return buildRepoPath(repoId);
}
