export type EspChipFamily =
  | 'ESP32'
  | 'ESP32-S2'
  | 'ESP32-S3'
  | 'ESP32-C3'
  | 'ESP32-C5'
  | 'ESP32-C6'
  | 'ESP32-H2'
  | 'ESP32-P4';

export type BoardFormFactor = 'devkit-s3' | 'xiao-c6' | 'classic-wroom';

export type BackdropScene =
  | 'space'
  | 'radar'
  | 'bruce'
  | 'radio'
  | 'voice'
  | 'mesh'
  | 'marauder'
  | 'csi'
  | 'silicon';

export type ProgrammingMethod =
  | 'boot-en'
  | 'hold-g0-plug'
  | 'encoder-rst'
  | 'trackpad-rst'
  | 'jumper-g0-gnd'
  | 'ftdi-cam-jumper'
  | 'native-usb-auto';

export type FlashPhase = 'detect' | 'firmware' | 'install';

export interface FirmwareBoardOption {
  id: string;
  label: string;
  chip: EspChipFamily;
  formFactor: BoardFormFactor;
  flashSize: string;
  psramSize: string;
  cpuSpec: string;
  wifiSpec: string;
  bluetoothSpec: string;
  builder: string;
  defaultOffset: string;
  usbMode: 'USB-UART' | 'Native USB-JTAG' | 'Both' | 'FTDI USB-to-Serial';
  programmingMethod: ProgrammingMethod;
  programmingTitle: string;
  programmingSummary: string;
  programmingSteps: string[];
  assetHint: RegExp;
  notes: string;
}

export interface FirmwareTheme {
  accent: string;
  accentSoft: string;
  accentGlow: string;
  bgBase: string;
  surfaceTint: string;
  terminalText: string;
  pcbLed: string;
}

export interface FirmwareProject {
  id: string;
  name: string;
  shortName: string;
  role: string;
  tagline: string;
  description: string;
  repo: string | null;
  repoUrl: string | null;
  homepageUrl: string | null;
  imageUrl: string | null;
  scene: BackdropScene;
  theme: FirmwareTheme;
  terminalPrompt: string;
  defaultBaud: number;
  supportsErase: boolean;
  chips: EspChipFamily[];
  capabilities: string[];
  bootNote: string;
  boards: FirmwareBoardOption[];
  sampleReleaseTag: string;
  sampleBinaryName: string;
  sampleBinarySizeMB: number;
  category?: RepoCategory;
  license?: string;
  baselineStars?: number;
  baselineInstalls?: number;
  baselineVotes?: number;
  lastUpdated?: string;
  isCommunity?: boolean;
  verified?: boolean;
  hasMergedBin?: boolean;
  submissionId?: string;
  customDossier?: Partial<RepoDossier>;
  ownership?: ProjectOwnershipStatus;
}

export interface ProjectOwnershipStatus {
  claimed: boolean;
  claimedAt?: string;
  verifiedRepo?: string;
  verifiedVia?: 'dotfile' | 'readme';
}

export interface ReleaseAsset {
  name: string;
  size: number;
  downloadUrl: string;
  isBinary: boolean;
  sha256?: string | null;
  checksumSource?: 'github-digest' | 'checksum-file' | 'none';
}

export interface ReleaseMetadata {
  id: string;
  repo: string;
  tagName: string;
  releaseName: string;
  publishedAt: string | null;
  htmlUrl: string;
  summary: string;
  assets: ReleaseAsset[];
  fetchedAt: string;
  integrityNote?: string;
  signedManifestUrl?: string | null;
}

export interface BinarySegment {
  id: string;
  offsetHex: string;
  fileName: string;
  data: Uint8Array | null;
  size: number;
}

export interface TerminalEntry {
  id: string;
  time: string;
  level: 'info' | 'ok' | 'warn' | 'err' | 'raw';
  text: string;
}

export interface FlashHistoryItem {
  id: string;
  timestamp: string;
  firmwareId: string;
  firmwareName: string;
  boardLabel: string;
  chip: string;
  binaryName: string;
  offsetHex: string;
  baudrate: number;
  mode: 'hardware' | 'dry-run';
  durationSec: number;
  status: 'success' | 'error';
  accent: string;
}

export interface GuideStep {
  id: string;
  index: number;
  title: string;
  shortTitle: string;
  action: string;
  detail: string;
  cameraPos: [number, number, number];
  cameraTarget: [number, number, number];
  highlightPart: 'all' | 'usb' | 'boot' | 'en' | 'chip' | 'led';
  cablePlugged: boolean;
  bootPressed: boolean;
  enPressed: boolean;
  actionLoop?: 'en-tap' | 'none';
  ledState: 'off' | 'standby' | 'boot' | 'flashing' | 'done';
  explodeTarget: number;
}

export interface ModulePinRow {
  modulePin: string;
  espPin: string;
  color: string;
  note?: string;
}

export type ModuleVisualKind = 'cc1101' | 'pn532' | 'ws2812' | 'buzzer' | 'microsd' | 'mic' | 'amp' | 'oled' | 'antenna' | 'aioc' | 'lora';

export interface AddOnModule {
  id: string;
  name: string;
  protocol: string;
  voltage: '3.3V ONLY' | '5V' | '3.3V / 5V' | 'Passive' | 'USB-OTG' | 'RF Coax';
  required: boolean;
  summary: string;
  visualKind: ModuleVisualKind;
  accent: string;
  warning?: string;
  pins: ModulePinRow[];
}

export interface DetectedBoardInfo {
  chipName: string;
  chipFamily: string;
  macAddress: string;
  bridgeLabel: string;
  vendorId: number | null;
  productId: number | null;
  recommendedFormFactor: BoardFormFactor;
  wifiSpec: string;
  bluetoothSpec: string;
  storageSpec: string;
  builder: string;
  cpuSpec: string;
  programmingMethod: ProgrammingMethod;
  isSimulated?: boolean;
}

export type RepoCategory =
  | 'rf-security'
  | 'radio-mesh'
  | 'ai-voice'
  | 'sensors-sdr'
  | 'smart-home'
  | 'utilities';

export type HubSortOption =
  | 'installs'
  | 'stars'
  | 'votes'
  | 'updated'
  | 'name';

export type HubViewMode = 'list' | 'grid';

export interface RepoHubMetrics {
  stars: number;
  forks: number;
  installs: number;
  votes: number;
  updatedAt: string;
  hasMergedBin: boolean;
  verified: boolean;
  license?: string;
}

export interface GitHubRepoStats {
  stars: number;
  forks: number;
  updatedAt?: string;
}

export interface RepoSubmission {
  id: string;
  repo: string;
  repoUrl: string;
  name: string;
  tagline: string;
  category: RepoCategory;
  chips: EspChipFamily[];
  defaultOffset: string;
  defaultBaud: number;
  hasReleaseBin: boolean;
  latestTag?: string;
  stars?: number;
  forks?: number;
  imageUrl?: string;
  license?: string;
  submitterHandle: string;
  notes: string;
  votes: number;
  status: 'pending' | 'approved';
  createdAt: string;
  approvedAt?: string;
  dossier?: Partial<RepoDossier>;
  ownership?: ProjectOwnershipStatus;
}

export interface GitHubInspectResult {
  repo: string;
  repoUrl: string;
  name: string;
  description: string;
  stars: number;
  forks: number;
  license: string | null;
  topics: string[];
  updatedAt: string;
  homepageUrl: string | null;
  latestTag: string | null;
  binAssets: ReleaseAsset[];
  hasMergedBin: boolean;
  detectedChips: EspChipFamily[];
}

export interface DailyTrafficPoint {
  date: string;
  visits: number;
  newUsers: number;
}

export interface AnalyticsSnapshot {
  totalVisits: number;
  uniqueUsers: number;
  newUsersToday: number;
  newUsers7d: number;
  newUsers30d: number;
  visitsToday: number;
  visits7d: number;
  visits30d: number;
  windowDays: number;
  daily: DailyTrafficPoint[];
  repoStats: Record<
    string,
    {
      visits: number;
      uniqueUsers: number;
      installs: number;
      votes: number;
    }
  >;
}

export interface RepoDossier {
  plainSummary: string;
  oneLineNot: string;
  isList: string[];
  isNotList: string[];
  howItWorks: Array<{title: string; detail: string}>;
  bestFor: string[];
  skipIf: string[];
  needsExtraHardware: string;
  alternatives: Array<{repoId: string; reason: string}>;
  legalOrSafetyNote?: string;
  isAutoGenerated?: boolean;
}

export interface ApiAuthStatus {
  configured: boolean;
  source: 'env' | 'claimed' | 'none';
  keyHint: string | null;
}

export type AppView =
  | 'select'
  | 'repo'
  | 'studio'
  | 'workbench'
  | 'emulator'
  | 'submit'
  | 'api'
  | 'history';
