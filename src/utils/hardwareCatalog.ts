// SPDX-License-Identifier: Apache-2.0
// Datasheet-accurate ESP32 board pinouts, add-on module library (RF, RFID, sensors, displays, relays),
// auto-wiring resolver, and canonical GitHub contribution JSON templates.

import type {EspChipTarget} from './espEmuBridge';

export type HardwareKind =
  | 'board'
  | 'rf'
  | 'rfid'
  | 'sensor'
  | 'display'
  | 'relay'
  | 'actuator'
  | 'storage'
  | 'other';

export type PinRole =
  | 'power'
  | 'ground'
  | 'gpio'
  | 'adc'
  | 'spi-sck'
  | 'spi-mosi'
  | 'spi-miso'
  | 'spi-cs'
  | 'i2c-sda'
  | 'i2c-scl'
  | 'uart-tx'
  | 'uart-rx'
  | 'onewire'
  | 'pwm'
  | 'boot'
  | 'reset'
  | 'control'
  | 'signal'
  | 'nc';

export interface PinSpec {
  num: number;
  name: string;
  gpio?: number | null;
  roles: PinRole[];
  voltage: string;
  strapping?: boolean;
  inputOnly?: boolean;
  adc?: string;
  activeLow?: boolean;
  notes?: string;
}

export interface BoardSpec {
  formatVersion: 1;
  kind: 'board';
  id: string;
  name: string;
  shortName: string;
  chip: EspChipTarget;
  mcuArch: string;
  clockMhz: number;
  flashMb: number;
  supplyVoltage: string;
  logicVoltage: '3.3V';
  usbConnector: 'USB-C' | 'Micro-USB';
  builtinLedGpio: number | null;
  builtinLedActiveLow?: boolean;
  builtinButtonGpio: number | null;
  defaultSpi: {sck: number; mosi: number; miso: number; cs: number};
  defaultI2c: {sda: number; scl: number};
  defaultUart: {tx: number; rx: number};
  datasheetUrl: string;
  pinoutRefUrl: string;
  description: string;
  warnings: string[];
  leftPins: PinSpec[];
  rightPins: PinSpec[];
  source?: 'built-in' | 'community' | 'parsed';
}

export type ModuleBus = 'SPI' | 'I2C' | 'UART' | '1-Wire' | 'GPIO' | 'PWM' | 'ADC' | 'Mixed';

export type DataOutputDirection = 'module-to-board' | 'board-to-module' | 'bidirectional';

export interface DataOutputSpec {
  key: string;
  label: string;
  unit?: string;
  dataType: 'float' | 'int' | 'hex' | 'string' | 'bool' | 'bytes';
  registerOrFrame?: string;
  sampleValue: string;
  range?: string;
  direction: DataOutputDirection;
  pinName?: string;
  notes?: string;
}

export interface ModuleSpec {
  formatVersion: 1;
  kind: Exclude<HardwareKind, 'board'>;
  id: string;
  name: string;
  shortName: string;
  chipset: string;
  operatingVoltage: string;
  logicVoltage: string;
  requiresFiveVoltSupply?: boolean;
  fiveVoltTolerant: boolean;
  bus: ModuleBus;
  i2cAddresses?: string[];
  currentMa?: string;
  datasheetUrl: string;
  referenceUrl: string;
  description: string;
  warnings: string[];
  pins: PinSpec[];
  /** Datasheet-extracted or curated output/control data fields for sample code & live debugger */
  dataOutputs?: DataOutputSpec[];
  /** Optional MicroPython/Arduino quick-check library hint */
  libraryHint?: string;
  source?: 'built-in' | 'community' | 'parsed';
}

export type AnyHardwareSpec = BoardSpec | ModuleSpec;

export interface WireConnection {
  id: string;
  modulePin: PinSpec;
  boardPin: PinSpec;
  boardSide: 'left' | 'right';
  boardPinIndex: number;
  modulePinIndex: number;
  signalLabel: string;
  color: string;
  warning?: string;
}

export interface WiringPlan {
  board: BoardSpec;
  module: ModuleSpec;
  connections: WireConnection[];
  warnings: string[];
  micropythonSnippet: string;
  arduinoSnippet: string;
}

// =============================================================================
// Built-in Datasheet-Accurate Boards
// =============================================================================

export const BUILTIN_BOARDS: BoardSpec[] = [
  {
    formatVersion: 1,
    kind: 'board',
    id: 'esp32-c3-supermini',
    name: 'ESP32-C3 SuperMini',
    shortName: 'C3 SuperMini',
    chip: 'esp32c3',
    mcuArch: 'RISC-V RV32IMC (single-core)',
    clockMhz: 160,
    flashMb: 4,
    supplyVoltage: '5V (USB-C / 5V pin) or 3.3V',
    logicVoltage: '3.3V',
    usbConnector: 'USB-C',
    builtinLedGpio: 8,
    builtinLedActiveLow: true,
    builtinButtonGpio: 9,
    defaultSpi: {sck: 4, mosi: 6, miso: 5, cs: 7},
    defaultI2c: {sda: 8, scl: 9},
    defaultUart: {tx: 21, rx: 20},
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-c3_datasheet_en.pdf',
    pinoutRefUrl: 'https://docs.espressif.com/projects/esp-idf/en/latest/esp32c3/api-reference/peripherals/gpio.html',
    description: 'Ultra-compact 16-pin ESP32-C3 board with USB-C, onboard blue LED (GPIO8, active-LOW), and BOOT button (GPIO9).',
    warnings: [
      'GPIO2, GPIO8, and GPIO9 are strapping pins — keep GPIO9 high at boot (button pulls LOW).',
      'GPIO18 and GPIO19 are dedicated to native USB D-/D+ (not broken out on this header).',
      'All GPIOs are 3.3V logic only — never feed 5V directly into any GPIO pin.',
    ],
    leftPins: [
      {num: 1, name: 'GPIO5', gpio: 5, roles: ['gpio', 'adc', 'spi-miso'], adc: 'ADC2_CH0', voltage: '3.3V', notes: 'FSPI MISO (recommended)'},
      {num: 2, name: 'GPIO6', gpio: 6, roles: ['gpio', 'spi-mosi'], voltage: '3.3V', notes: 'FSPI MOSI (recommended)'},
      {num: 3, name: 'GPIO7', gpio: 7, roles: ['gpio', 'spi-cs'], voltage: '3.3V', notes: 'FSPI CS / SS'},
      {num: 4, name: 'GPIO8', gpio: 8, roles: ['gpio', 'i2c-sda', 'pwm'], strapping: true, activeLow: true, voltage: '3.3V', notes: 'Onboard blue LED (active-LOW) & strapping pin'},
      {num: 5, name: 'GPIO9', gpio: 9, roles: ['gpio', 'boot', 'i2c-scl'], strapping: true, activeLow: true, voltage: '3.3V', notes: 'BOOT button (pulls LOW) & strapping pin'},
      {num: 6, name: 'GPIO10', gpio: 10, roles: ['gpio', 'pwm'], voltage: '3.3V', notes: 'General I/O / SPI CS alternative'},
      {num: 7, name: 'GPIO20', gpio: 20, roles: ['gpio', 'uart-rx'], voltage: '3.3V', notes: 'U0RXD (default UART0 RX)'},
      {num: 8, name: 'GPIO21', gpio: 21, roles: ['gpio', 'uart-tx'], voltage: '3.3V', notes: 'U0TXD (default UART0 TX)'},
    ],
    rightPins: [
      {num: 16, name: '5V', gpio: null, roles: ['power'], voltage: '5V', notes: 'USB VBUS 5V power rail (output when plugged in)'},
      {num: 15, name: 'GND', gpio: null, roles: ['ground'], voltage: '0V', notes: 'Common ground'},
      {num: 14, name: '3V3', gpio: null, roles: ['power'], voltage: '3.3V', notes: 'Regulated 3.3V output (~500mA max)'},
      {num: 13, name: 'GPIO4', gpio: 4, roles: ['gpio', 'adc', 'spi-sck'], adc: 'ADC1_CH4', voltage: '3.3V', notes: 'FSPI SCK / ADC1 / Buzzer PWM'},
      {num: 12, name: 'GPIO3', gpio: 3, roles: ['gpio', 'adc'], adc: 'ADC1_CH3', voltage: '3.3V', notes: 'ADC1_CH3 / good general GPIO'},
      {num: 11, name: 'GPIO2', gpio: 2, roles: ['gpio', 'adc'], strapping: true, adc: 'ADC1_CH2', voltage: '3.3V', notes: 'Strapping pin (keep floating/HIGH at boot)'},
      {num: 10, name: 'GPIO1', gpio: 1, roles: ['gpio', 'adc'], adc: 'ADC1_CH1', voltage: '3.3V', notes: 'ADC1_CH1 / safe general I/O'},
      {num: 9, name: 'GPIO0', gpio: 0, roles: ['gpio', 'adc'], adc: 'ADC1_CH0', voltage: '3.3V', notes: 'ADC1_CH0 / safe general I/O'},
    ],
    source: 'built-in',
  },
  {
    formatVersion: 1,
    kind: 'board',
    id: 'esp32-c3-devkitm-1',
    name: 'ESP32-C3-DevKitM-1',
    shortName: 'C3 DevKitM-1',
    chip: 'esp32c3',
    mcuArch: 'RISC-V RV32IMC (single-core)',
    clockMhz: 160,
    flashMb: 4,
    supplyVoltage: '5V (Micro-USB / 5V) or 3.3V',
    logicVoltage: '3.3V',
    usbConnector: 'Micro-USB',
    builtinLedGpio: 8,
    builtinButtonGpio: 9,
    defaultSpi: {sck: 4, mosi: 6, miso: 5, cs: 7},
    defaultI2c: {sda: 4, scl: 5},
    defaultUart: {tx: 21, rx: 20},
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-c3_datasheet_en.pdf',
    pinoutRefUrl: 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32c3/esp32-c3-devkitm-1/user_guide.html',
    description: 'Official Espressif ESP32-C3 dev board with onboard addressable RGB LED on GPIO8 and CP2102 USB-UART bridge.',
    warnings: [
      'GPIO8 drives the onboard WS2812 RGB LED and is a strapping pin.',
      'GPIO18/19 are usable as GPIOs here unless you wire native USB directly.',
    ],
    leftPins: [
      {num: 1, name: 'GND', gpio: null, roles: ['ground'], voltage: '0V'},
      {num: 2, name: '3V3', gpio: null, roles: ['power'], voltage: '3.3V'},
      {num: 3, name: '3V3', gpio: null, roles: ['power'], voltage: '3.3V'},
      {num: 4, name: 'GPIO2', gpio: 2, roles: ['gpio', 'adc'], strapping: true, adc: 'ADC1_CH2', voltage: '3.3V'},
      {num: 5, name: 'GPIO3', gpio: 3, roles: ['gpio', 'adc'], adc: 'ADC1_CH3', voltage: '3.3V'},
      {num: 6, name: 'EN', gpio: null, roles: ['reset'], voltage: '3.3V', notes: 'Chip enable / RST'},
      {num: 7, name: 'GPIO4', gpio: 4, roles: ['gpio', 'adc', 'spi-sck', 'i2c-sda'], adc: 'ADC1_CH4', voltage: '3.3V'},
      {num: 8, name: 'GPIO5', gpio: 5, roles: ['gpio', 'adc', 'spi-miso', 'i2c-scl'], adc: 'ADC2_CH0', voltage: '3.3V'},
    ],
    rightPins: [
      {num: 16, name: 'GND', gpio: null, roles: ['ground'], voltage: '0V'},
      {num: 15, name: '5V', gpio: null, roles: ['power'], voltage: '5V'},
      {num: 14, name: 'GPIO21', gpio: 21, roles: ['gpio', 'uart-tx'], voltage: '3.3V', notes: 'U0TXD'},
      {num: 13, name: 'GPIO20', gpio: 20, roles: ['gpio', 'uart-rx'], voltage: '3.3V', notes: 'U0RXD'},
      {num: 12, name: 'GPIO10', gpio: 10, roles: ['gpio', 'pwm'], voltage: '3.3V'},
      {num: 11, name: 'GPIO9', gpio: 9, roles: ['gpio', 'boot'], strapping: true, activeLow: true, voltage: '3.3V'},
      {num: 10, name: 'GPIO8', gpio: 8, roles: ['gpio', 'pwm'], strapping: true, voltage: '3.3V', notes: 'RGB LED data'},
      {num: 9, name: 'GPIO7', gpio: 7, roles: ['gpio', 'spi-cs'], voltage: '3.3V'},
      {num: 17, name: 'GPIO6', gpio: 6, roles: ['gpio', 'spi-mosi'], voltage: '3.3V'},
    ],
    source: 'built-in',
  },
  {
    formatVersion: 1,
    kind: 'board',
    id: 'esp32-s3-devkitc-1',
    name: 'ESP32-S3-DevKitC-1',
    shortName: 'S3 DevKitC-1',
    chip: 'esp32s3',
    mcuArch: 'Xtensa LX7 dual-core',
    clockMhz: 240,
    flashMb: 8,
    supplyVoltage: '5V (USB-C) or 3.3V',
    logicVoltage: '3.3V',
    usbConnector: 'USB-C',
    builtinLedGpio: 48,
    builtinButtonGpio: 0,
    defaultSpi: {sck: 12, mosi: 11, miso: 13, cs: 10},
    defaultI2c: {sda: 8, scl: 9},
    defaultUart: {tx: 43, rx: 44},
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-s3_datasheet_en.pdf',
    pinoutRefUrl: 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/user_guide.html',
    description: 'Dual-core AI/USB dev board with native USB OTG (GPIO19/20), FSPI bus (10–13), and RGB LED on GPIO48.',
    warnings: [
      'Avoid GPIO35/36/37 on Octal PSRAM variants — reserved internally.',
      'GPIO0, GPIO3, GPIO45, GPIO46 are strapping pins.',
      'GPIO19/20 are used by the native USB port.',
    ],
    leftPins: [
      {num: 1, name: '3V3', gpio: null, roles: ['power'], voltage: '3.3V'},
      {num: 2, name: 'EN', gpio: null, roles: ['reset'], voltage: '3.3V'},
      {num: 3, name: 'GPIO4', gpio: 4, roles: ['gpio', 'adc'], adc: 'ADC1_CH3', voltage: '3.3V'},
      {num: 4, name: 'GPIO5', gpio: 5, roles: ['gpio', 'adc'], adc: 'ADC1_CH4', voltage: '3.3V'},
      {num: 5, name: 'GPIO6', gpio: 6, roles: ['gpio', 'adc'], adc: 'ADC1_CH5', voltage: '3.3V'},
      {num: 6, name: 'GPIO7', gpio: 7, roles: ['gpio', 'adc'], adc: 'ADC1_CH6', voltage: '3.3V'},
      {num: 7, name: 'GPIO8', gpio: 8, roles: ['gpio', 'adc', 'i2c-sda'], adc: 'ADC1_CH7', voltage: '3.3V', notes: 'Default I2C SDA'},
      {num: 8, name: 'GPIO9', gpio: 9, roles: ['gpio', 'adc', 'i2c-scl'], adc: 'ADC1_CH8', voltage: '3.3V', notes: 'Default I2C SCL'},
      {num: 9, name: 'GPIO10', gpio: 10, roles: ['gpio', 'adc', 'spi-cs'], adc: 'ADC1_CH9', voltage: '3.3V', notes: 'FSPI CS'},
      {num: 10, name: 'GPIO11', gpio: 11, roles: ['gpio', 'spi-mosi'], voltage: '3.3V', notes: 'FSPI MOSI'},
    ],
    rightPins: [
      {num: 20, name: 'GND', gpio: null, roles: ['ground'], voltage: '0V'},
      {num: 19, name: '5V', gpio: null, roles: ['power'], voltage: '5V'},
      {num: 18, name: 'GPIO43', gpio: 43, roles: ['gpio', 'uart-tx'], voltage: '3.3V', notes: 'U0TXD'},
      {num: 17, name: 'GPIO44', gpio: 44, roles: ['gpio', 'uart-rx'], voltage: '3.3V', notes: 'U0RXD'},
      {num: 16, name: 'GPIO1', gpio: 1, roles: ['gpio', 'adc'], adc: 'ADC1_CH0', voltage: '3.3V'},
      {num: 15, name: 'GPIO2', gpio: 2, roles: ['gpio', 'adc'], adc: 'ADC1_CH1', voltage: '3.3V'},
      {num: 14, name: 'GPIO48', gpio: 48, roles: ['gpio', 'pwm'], voltage: '3.3V', notes: 'Onboard RGB LED'},
      {num: 13, name: 'GPIO0', gpio: 0, roles: ['gpio', 'boot'], strapping: true, activeLow: true, voltage: '3.3V', notes: 'BOOT button'},
      {num: 12, name: 'GPIO13', gpio: 13, roles: ['gpio', 'spi-miso'], voltage: '3.3V', notes: 'FSPI MISO'},
      {num: 11, name: 'GPIO12', gpio: 12, roles: ['gpio', 'spi-sck'], voltage: '3.3V', notes: 'FSPI SCK'},
    ],
    source: 'built-in',
  },
  {
    formatVersion: 1,
    kind: 'board',
    id: 'esp32-devkitc-v4',
    name: 'ESP32-DevKitC V4 (WROOM-32)',
    shortName: 'ESP32 WROOM-32',
    chip: 'esp32',
    mcuArch: 'Xtensa LX6 dual-core',
    clockMhz: 240,
    flashMb: 4,
    supplyVoltage: '5V (Micro-USB / 5V) or 3.3V',
    logicVoltage: '3.3V',
    usbConnector: 'Micro-USB',
    builtinLedGpio: 2,
    builtinButtonGpio: 0,
    defaultSpi: {sck: 18, mosi: 23, miso: 19, cs: 5},
    defaultI2c: {sda: 21, scl: 22},
    defaultUart: {tx: 17, rx: 16},
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf',
    pinoutRefUrl: 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32/esp32-devkitc/user_guide.html',
    description: 'Classic ESP32 WROOM-32 board with VSPI (18/19/23/5), I2C (21/22), and ADC1 channels.',
    warnings: [
      'GPIO34, GPIO35, GPIO36 (VP), and GPIO39 (VN) are INPUT ONLY with no internal pull-up.',
      'GPIO6–11 are connected to internal SPI flash — never use them.',
      'GPIO12 is a flash voltage strapping pin (keep LOW during boot).',
    ],
    leftPins: [
      {num: 1, name: '3V3', gpio: null, roles: ['power'], voltage: '3.3V'},
      {num: 2, name: 'EN', gpio: null, roles: ['reset'], voltage: '3.3V'},
      {num: 3, name: 'GPIO36', gpio: 36, roles: ['adc'], inputOnly: true, adc: 'ADC1_CH0', voltage: '3.3V', notes: 'VP · INPUT ONLY'},
      {num: 4, name: 'GPIO39', gpio: 39, roles: ['adc'], inputOnly: true, adc: 'ADC1_CH3', voltage: '3.3V', notes: 'VN · INPUT ONLY'},
      {num: 5, name: 'GPIO34', gpio: 34, roles: ['adc'], inputOnly: true, adc: 'ADC1_CH6', voltage: '3.3V', notes: 'INPUT ONLY'},
      {num: 6, name: 'GPIO35', gpio: 35, roles: ['adc'], inputOnly: true, adc: 'ADC1_CH7', voltage: '3.3V', notes: 'INPUT ONLY'},
      {num: 7, name: 'GPIO32', gpio: 32, roles: ['gpio', 'adc', 'pwm'], adc: 'ADC1_CH4', voltage: '3.3V'},
      {num: 8, name: 'GPIO33', gpio: 33, roles: ['gpio', 'adc', 'pwm'], adc: 'ADC1_CH5', voltage: '3.3V'},
      {num: 9, name: 'GPIO25', gpio: 25, roles: ['gpio', 'adc', 'pwm'], voltage: '3.3V', notes: 'DAC1'},
      {num: 10, name: 'GPIO26', gpio: 26, roles: ['gpio', 'adc', 'pwm'], voltage: '3.3V', notes: 'DAC2'},
    ],
    rightPins: [
      {num: 20, name: 'GND', gpio: null, roles: ['ground'], voltage: '0V'},
      {num: 19, name: '5V', gpio: null, roles: ['power'], voltage: '5V'},
      {num: 18, name: 'GPIO23', gpio: 23, roles: ['gpio', 'spi-mosi'], voltage: '3.3V', notes: 'VSPI MOSI'},
      {num: 17, name: 'GPIO22', gpio: 22, roles: ['gpio', 'i2c-scl'], voltage: '3.3V', notes: 'Default I2C SCL'},
      {num: 16, name: 'GPIO21', gpio: 21, roles: ['gpio', 'i2c-sda'], voltage: '3.3V', notes: 'Default I2C SDA'},
      {num: 15, name: 'GPIO19', gpio: 19, roles: ['gpio', 'spi-miso'], voltage: '3.3V', notes: 'VSPI MISO'},
      {num: 14, name: 'GPIO18', gpio: 18, roles: ['gpio', 'spi-sck'], voltage: '3.3V', notes: 'VSPI SCK'},
      {num: 13, name: 'GPIO5', gpio: 5, roles: ['gpio', 'spi-cs'], strapping: true, voltage: '3.3V', notes: 'VSPI CS'},
      {num: 12, name: 'GPIO17', gpio: 17, roles: ['gpio', 'uart-tx'], voltage: '3.3V', notes: 'UART2 TX'},
      {num: 11, name: 'GPIO16', gpio: 16, roles: ['gpio', 'uart-rx'], voltage: '3.3V', notes: 'UART2 RX'},
    ],
    source: 'built-in',
  },
  {
    formatVersion: 1,
    kind: 'board',
    id: 'esp32-c6-devkitc-1',
    name: 'ESP32-C6-DevKitC-1',
    shortName: 'C6 DevKitC-1',
    chip: 'esp32c6',
    mcuArch: 'RISC-V Wi-Fi 6 + 802.15.4',
    clockMhz: 160,
    flashMb: 8,
    supplyVoltage: '5V (USB-C) or 3.3V',
    logicVoltage: '3.3V',
    usbConnector: 'USB-C',
    builtinLedGpio: 8,
    builtinButtonGpio: 9,
    defaultSpi: {sck: 6, mosi: 7, miso: 2, cs: 18},
    defaultI2c: {sda: 4, scl: 5},
    defaultUart: {tx: 16, rx: 17},
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-c6_datasheet_en.pdf',
    pinoutRefUrl: 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32c6/esp32-c6-devkitc-1/user_guide.html',
    description: 'Wi-Fi 6, BLE 5.3, Zigbee, and Thread board with dual USB-C ports and WS2812 RGB LED on GPIO8.',
    warnings: [
      'GPIO8, GPIO9, GPIO15 are strapping pins.',
      'GPIO12/13 are used for native USB Serial/JTAG.',
    ],
    leftPins: [
      {num: 1, name: '3V3', gpio: null, roles: ['power'], voltage: '3.3V'},
      {num: 2, name: 'EN', gpio: null, roles: ['reset'], voltage: '3.3V'},
      {num: 3, name: 'GPIO0', gpio: 0, roles: ['gpio', 'adc'], adc: 'ADC1_CH0', voltage: '3.3V'},
      {num: 4, name: 'GPIO1', gpio: 1, roles: ['gpio', 'adc'], adc: 'ADC1_CH1', voltage: '3.3V'},
      {num: 5, name: 'GPIO2', gpio: 2, roles: ['gpio', 'adc', 'spi-miso'], adc: 'ADC1_CH2', voltage: '3.3V'},
      {num: 6, name: 'GPIO3', gpio: 3, roles: ['gpio', 'adc'], adc: 'ADC1_CH3', voltage: '3.3V'},
      {num: 7, name: 'GPIO4', gpio: 4, roles: ['gpio', 'adc', 'i2c-sda'], adc: 'ADC1_CH4', voltage: '3.3V'},
      {num: 8, name: 'GPIO5', gpio: 5, roles: ['gpio', 'adc', 'i2c-scl'], adc: 'ADC1_CH5', voltage: '3.3V'},
    ],
    rightPins: [
      {num: 16, name: 'GND', gpio: null, roles: ['ground'], voltage: '0V'},
      {num: 15, name: '5V', gpio: null, roles: ['power'], voltage: '5V'},
      {num: 14, name: 'GPIO16', gpio: 16, roles: ['gpio', 'uart-tx'], voltage: '3.3V'},
      {num: 13, name: 'GPIO17', gpio: 17, roles: ['gpio', 'uart-rx'], voltage: '3.3V'},
      {num: 12, name: 'GPIO18', gpio: 18, roles: ['gpio', 'spi-cs'], voltage: '3.3V'},
      {num: 11, name: 'GPIO8', gpio: 8, roles: ['gpio', 'pwm'], strapping: true, voltage: '3.3V', notes: 'Onboard RGB LED'},
      {num: 10, name: 'GPIO9', gpio: 9, roles: ['gpio', 'boot'], strapping: true, activeLow: true, voltage: '3.3V'},
      {num: 9, name: 'GPIO7', gpio: 7, roles: ['gpio', 'spi-mosi'], voltage: '3.3V'},
      {num: 17, name: 'GPIO6', gpio: 6, roles: ['gpio', 'spi-sck'], voltage: '3.3V'},
    ],
    source: 'built-in',
  },
];

// =============================================================================
// Built-in Datasheet-Accurate Modules, RF, RFID, Sensors, Displays, Relays
// =============================================================================

export const BUILTIN_MODULES: ModuleSpec[] = [
  {
    formatVersion: 1,
    kind: 'rf',
    id: 'cc1101',
    name: 'CC1101 Sub-GHz Transceiver',
    shortName: 'CC1101 RF',
    chipset: 'TI CC1101',
    operatingVoltage: '1.8V – 3.6V',
    logicVoltage: '3.3V ONLY',
    fiveVoltTolerant: false,
    bus: 'SPI',
    currentMa: '15–34 mA TX/RX',
    datasheetUrl: 'https://www.ti.com/lit/ds/symlink/cc1101.pdf',
    referenceUrl: 'https://github.com/LSatan/SmartRC-CC1101-Driver-Lib',
    description: 'Low-power Sub-1GHz transceiver module (315 / 433 / 868 / 915 MHz) used in Sub-GHz analyzers, Bruce, and weather station listeners.',
    warnings: [
      '3.3V ONLY — connecting VCC to 5V will permanently destroy the CC1101 chip.',
      'Match antenna length to module band (433 MHz vs 868/915 MHz matching network differs).',
      'Keep jumper wires short (< 10 cm) for clean SPI clock integrity.',
    ],
    pins: [
      {num: 1, name: 'GND', roles: ['ground'], voltage: '0V', notes: 'Ground'},
      {num: 2, name: 'VCC', roles: ['power'], voltage: '3.3V', notes: '1.8–3.6V ONLY (no 5V!)'},
      {num: 3, name: 'GDO0', roles: ['signal', 'gpio'], voltage: '3.3V', notes: 'Digital TX/RX / sync interrupt'},
      {num: 4, name: 'CSN', roles: ['spi-cs'], activeLow: true, voltage: '3.3V', notes: 'SPI Chip Select (active-LOW)'},
      {num: 5, name: 'SCK', roles: ['spi-sck'], voltage: '3.3V', notes: 'SPI Clock'},
      {num: 6, name: 'MOSI', roles: ['spi-mosi'], voltage: '3.3V', notes: 'SPI SI (data in)'},
      {num: 7, name: 'MISO', roles: ['spi-miso'], voltage: '3.3V', notes: 'SPI SO (data out / GDO1)'},
      {num: 8, name: 'GDO2', roles: ['signal', 'gpio'], voltage: '3.3V', notes: 'Optional status / IRQ'},
    ],
    dataOutputs: [
      {key: 'rx_packet', label: 'RX FIFO Packet', unit: 'bytes', dataType: 'hex', registerOrFrame: '0x3F RX FIFO', sampleValue: 'A5 5A 04 7E', range: '1–64 bytes', direction: 'module-to-board', pinName: 'MISO', notes: '433.92 MHz OOK/FSK demodulated payload'},
      {key: 'rssi_dbm', label: 'Signal RSSI', unit: 'dBm', dataType: 'int', registerOrFrame: '0x34 RSSI reg', sampleValue: '-62', range: '-110..-20 dBm', direction: 'module-to-board', pinName: 'MISO'},
      {key: 'gdo0_irq', label: 'Sync IRQ', dataType: 'bool', registerOrFrame: 'GDO0 edge', sampleValue: 'HIGH', direction: 'module-to-board', pinName: 'GDO0'},
    ],
    libraryHint: 'SmartRC-CC1101-Driver-Lib / micropython-cc1101',
    source: 'built-in',
  },
  {
    formatVersion: 1,
    kind: 'rfid',
    id: 'rc522',
    name: 'MFRC522 13.56MHz RFID Reader',
    shortName: 'RC522 RFID',
    chipset: 'NXP MFRC522',
    operatingVoltage: '2.5V – 3.3V',
    logicVoltage: '3.3V ONLY',
    fiveVoltTolerant: false,
    bus: 'SPI',
    currentMa: '13–26 mA',
    datasheetUrl: 'https://www.nxp.com/docs/en/data-sheet/MFRC522.pdf',
    referenceUrl: 'https://randomnerdtutorials.com/esp32-mfrc522-rfid-reader-arduino/',
    description: 'Popular blue 13.56MHz ISO/IEC 14443A card & key-fob reader/writer over SPI.',
    warnings: [
      '3.3V ONLY — do NOT connect the VCC pin to 5V.',
      'The pin labeled "SDA" on the RC522 PCB is actually SPI Chip Select (SS/CS), NOT I2C SDA.',
      'IRQ pin is optional for basic polling.',
    ],
    pins: [
      {num: 1, name: '3.3V', roles: ['power'], voltage: '3.3V', notes: '3.3V ONLY'},
      {num: 2, name: 'RST', roles: ['reset', 'gpio'], voltage: '3.3V', notes: 'Reset / power-down'},
      {num: 3, name: 'GND', roles: ['ground'], voltage: '0V'},
      {num: 4, name: 'IRQ', roles: ['signal', 'gpio'], voltage: '3.3V', notes: 'Optional interrupt'},
      {num: 5, name: 'MISO', roles: ['spi-miso'], voltage: '3.3V'},
      {num: 6, name: 'MOSI', roles: ['spi-mosi'], voltage: '3.3V'},
      {num: 7, name: 'SCK', roles: ['spi-sck'], voltage: '3.3V'},
      {num: 8, name: 'SDA', roles: ['spi-cs'], activeLow: true, voltage: '3.3V', notes: 'SPI CS / SS (mislabeled SDA on silkscreen)'},
    ],
    dataOutputs: [
      {key: 'card_uid', label: 'Card UID', dataType: 'hex', registerOrFrame: 'FIFO 0x09 (ISO14443A)', sampleValue: 'A3:7F:19:4C', range: '4 or 7 bytes', direction: 'module-to-board', pinName: 'MISO'},
      {key: 'sak', label: 'Card SAK', dataType: 'hex', registerOrFrame: 'Select Ack', sampleValue: '0x08', direction: 'module-to-board', pinName: 'MISO', notes: '0x08 = MIFARE Classic 1K'},
    ],
    libraryHint: 'MFRC522 (Arduino) / mfrc522 (MicroPython)',
    source: 'built-in',
  },
  {
    formatVersion: 1,
    kind: 'rfid',
    id: 'pn532',
    name: 'PN532 NFC / RFID v3 Module',
    shortName: 'PN532 NFC',
    chipset: 'NXP PN532',
    operatingVoltage: '3.3V – 5V',
    logicVoltage: '3.3V',
    fiveVoltTolerant: true,
    bus: 'I2C',
    i2cAddresses: ['0x24'],
    currentMa: '100–150 mA peak',
    datasheetUrl: 'https://www.nxp.com/docs/en/user-guide/141520.pdf',
    referenceUrl: 'https://learn.adafruit.com/adafruit-pn532-rfid-nfc',
    description: 'Full NFC & 13.56MHz RFID reader/writer supporting I2C, SPI, or HSU UART via onboard DIP switches.',
    warnings: [
      'Set the onboard DIP switch to I2C mode (SEL0=HIGH, SEL1=LOW) for this wiring.',
      'Power with 3.3V to keep I2C logic levels matched to ESP32.',
    ],
    pins: [
      {num: 1, name: 'VCC', roles: ['power'], voltage: '3.3V'},
      {num: 2, name: 'GND', roles: ['ground'], voltage: '0V'},
      {num: 3, name: 'SDA', roles: ['i2c-sda'], voltage: '3.3V'},
      {num: 4, name: 'SCL', roles: ['i2c-scl'], voltage: '3.3V'},
    ],
    dataOutputs: [
      {key: 'nfc_uid', label: 'NFC UID', dataType: 'hex', registerOrFrame: 'InListPassiveTarget', sampleValue: '04:82:CA:31:5B', range: '4–10 bytes', direction: 'module-to-board', pinName: 'SDA'},
      {key: 'tag_type', label: 'Tag Type', dataType: 'string', registerOrFrame: 'ATQA/SAK', sampleValue: 'NTAG215', direction: 'module-to-board', pinName: 'SDA'},
    ],
    libraryHint: 'Adafruit_PN532',
    source: 'built-in',
  },
  {
    formatVersion: 1,
    kind: 'sensor',
    id: 'bme280',
    name: 'BME280 Temp / Humidity / Pressure',
    shortName: 'BME280 Sensor',
    chipset: 'Bosch BME280',
    operatingVoltage: '1.8V – 3.6V (5V on reg boards)',
    logicVoltage: '3.3V',
    fiveVoltTolerant: false,
    bus: 'I2C',
    i2cAddresses: ['0x76', '0x77'],
    currentMa: '0.3–1 mA',
    datasheetUrl: 'https://www.bosch-sensortec.com/media/boschsensortec/downloads/datasheets/bst-bme280-ds002.pdf',
    referenceUrl: 'https://randomnerdtutorials.com/esp32-bme280-arduino-ide-pressure-temperature-humidity/',
    description: 'Precision barometric pressure, relative humidity, and temperature sensor over I2C (0x76 or 0x77).',
    warnings: [
      'Use 3.3V unless your breakout board explicitly includes a 5V regulator and level shifter.',
      'SDO LOW = address 0x76; SDO HIGH = address 0x77.',
    ],
    pins: [
      {num: 1, name: 'VCC', roles: ['power'], voltage: '3.3V'},
      {num: 2, name: 'GND', roles: ['ground'], voltage: '0V'},
      {num: 3, name: 'SCL', roles: ['i2c-scl'], voltage: '3.3V'},
      {num: 4, name: 'SDA', roles: ['i2c-sda'], voltage: '3.3V'},
    ],
    dataOutputs: [
      {key: 'temp_c', label: 'Temperature', unit: '°C', dataType: 'float', registerOrFrame: '0xFA–0xFC (20-bit)', sampleValue: '24.6', range: '-40..+85 °C', direction: 'module-to-board', pinName: 'SDA'},
      {key: 'humidity_pct', label: 'Humidity', unit: '%', dataType: 'float', registerOrFrame: '0xFD–0xFE (16-bit)', sampleValue: '48.2', range: '0..100 %RH', direction: 'module-to-board', pinName: 'SDA'},
      {key: 'pressure_hpa', label: 'Pressure', unit: 'hPa', dataType: 'float', registerOrFrame: '0xF7–0xF9 (20-bit)', sampleValue: '1013.2', range: '300..1100 hPa', direction: 'module-to-board', pinName: 'SDA'},
    ],
    libraryHint: 'Adafruit_BME280 / bme280 (MicroPython)',
    source: 'built-in',
  },
  {
    formatVersion: 1,
    kind: 'display',
    id: 'ssd1306-oled',
    name: 'SSD1306 0.96" OLED (128x64)',
    shortName: 'SSD1306 OLED',
    chipset: 'Solomon SSD1306',
    operatingVoltage: '3.3V – 5V',
    logicVoltage: '3.3V',
    fiveVoltTolerant: true,
    bus: 'I2C',
    i2cAddresses: ['0x3C', '0x3D'],
    currentMa: '15–25 mA',
    datasheetUrl: 'https://cdn-shop.adafruit.com/datasheets/SSD1306.pdf',
    referenceUrl: 'https://randomnerdtutorials.com/esp32-ssd1306-oled-display-arduino-ide/',
    description: 'High-contrast monochrome 128×64 OLED display using only two I2C wires.',
    warnings: [
      'Verify VCC/GND pin order — some SSD1306 modules swap pins 1 and 2.',
    ],
    pins: [
      {num: 1, name: 'GND', roles: ['ground'], voltage: '0V'},
      {num: 2, name: 'VCC', roles: ['power'], voltage: '3.3V'},
      {num: 3, name: 'SCL', roles: ['i2c-scl'], voltage: '3.3V'},
      {num: 4, name: 'SDA', roles: ['i2c-sda'], voltage: '3.3V'},
    ],
    dataOutputs: [
      {key: 'framebuffer', label: 'Display Frame', unit: 'bytes', dataType: 'bytes', registerOrFrame: '0x40 data stream', sampleValue: '128x64 OLED', range: '1024 bytes', direction: 'board-to-module', pinName: 'SDA'},
    ],
    libraryHint: 'ssd1306 (MicroPython) / Adafruit_SSD1306',
    source: 'built-in',
  },
  {
    formatVersion: 1,
    kind: 'sensor',
    id: 'mpu6050',
    name: 'MPU6050 6-Axis Accelerometer/Gyro',
    shortName: 'MPU6050 IMU',
    chipset: 'TDK InvenSense MPU-6050',
    operatingVoltage: '3.3V – 5V (GY-521 reg)',
    logicVoltage: '3.3V',
    fiveVoltTolerant: false,
    bus: 'I2C',
    i2cAddresses: ['0x68', '0x69'],
    currentMa: '3.9 mA',
    datasheetUrl: 'https://invensense.tdk.com/wp-content/uploads/2015/02/MPU-6000-Datasheet1.pdf',
    referenceUrl: 'https://randomnerdtutorials.com/esp32-mpu-6050-accelerometer-gyroscope-arduino/',
    description: '3-axis gyroscope and 3-axis accelerometer IMU module (GY-521) with DMP over I2C.',
    warnings: ['Tie AD0 LOW for address 0x68 or HIGH for 0x69.'],
    pins: [
      {num: 1, name: 'VCC', roles: ['power'], voltage: '3.3V'},
      {num: 2, name: 'GND', roles: ['ground'], voltage: '0V'},
      {num: 3, name: 'SCL', roles: ['i2c-scl'], voltage: '3.3V'},
      {num: 4, name: 'SDA', roles: ['i2c-sda'], voltage: '3.3V'},
      {num: 5, name: 'INT', roles: ['signal', 'gpio'], voltage: '3.3V', notes: 'Optional motion interrupt'},
    ],
    dataOutputs: [
      {key: 'accel_z_g', label: 'Accel X/Y/Z', unit: 'g', dataType: 'float', registerOrFrame: '0x3B–0x40 (14B burst)', sampleValue: '0.02, -0.04, 1.00', range: '±2..±16 g', direction: 'module-to-board', pinName: 'SDA'},
      {key: 'gyro_dps', label: 'Gyro X/Y/Z', unit: '°/s', dataType: 'float', registerOrFrame: '0x43–0x48', sampleValue: '0.4, -0.2, 0.1', range: '±250..2000 °/s', direction: 'module-to-board', pinName: 'SDA'},
    ],
    libraryHint: 'Adafruit_MPU6050',
    source: 'built-in',
  },
  {
    formatVersion: 1,
    kind: 'relay',
    id: 'relay-1ch',
    name: '1-Channel 5V Optocoupled Relay',
    shortName: '5V Relay 1-Ch',
    chipset: 'SRD-05VDC-SL-C',
    operatingVoltage: '5V coil',
    logicVoltage: '3.3V / 5V trigger',
    requiresFiveVoltSupply: true,
    fiveVoltTolerant: true,
    bus: 'GPIO',
    currentMa: '70–90 mA coil ON',
    datasheetUrl: 'https://www.circuitbasics.com/wp-content/uploads/2015/11/SRD-05VDC-SL-C-Datasheet.pdf',
    referenceUrl: 'https://randomnerdtutorials.com/esp32-relay-module-ac-web-server/',
    description: 'Electromechanical relay board for switching lamps, fans, solenoids, or low-voltage DC loads from one ESP32 GPIO.',
    warnings: [
      'MAINS SAFETY: High-voltage AC wiring can be lethal — keep AC terminals isolated and never touch when energized.',
      'Most 5V relay boards are active-LOW (GPIO LOW turns relay ON) and need 5V VCC for the coil.',
      'If 3.3V logic does not release the coil cleanly, power JD-VCC separately or use a transistor driver.',
    ],
    pins: [
      {num: 1, name: 'VCC', roles: ['power'], voltage: '5V', notes: '5V relay coil supply'},
      {num: 2, name: 'GND', roles: ['ground'], voltage: '0V'},
      {num: 3, name: 'IN', roles: ['control', 'gpio'], activeLow: true, voltage: '3.3V', notes: 'Trigger signal (often active-LOW)'},
    ],
    dataOutputs: [
      {key: 'relay_state', label: 'Coil State', dataType: 'bool', registerOrFrame: 'Active-LOW GPIO', sampleValue: 'OFF', direction: 'board-to-module', pinName: 'IN'},
    ],
    libraryHint: 'machine.Pin (built-in)',
    source: 'built-in',
  },
  {
    formatVersion: 1,
    kind: 'sensor',
    id: 'dht22',
    name: 'DHT22 / AM2302 Temp & Humidity',
    shortName: 'DHT22 Sensor',
    chipset: 'Aosong AM2302',
    operatingVoltage: '3.3V – 5.5V',
    logicVoltage: '3.3V',
    fiveVoltTolerant: true,
    bus: '1-Wire',
    currentMa: '1–1.5 mA',
    datasheetUrl: 'https://www.sparkfun.com/datasheets/Sensors/Temperature/DHT22.pdf',
    referenceUrl: 'https://randomnerdtutorials.com/esp32-dht11-dht22-temperature-humidity-sensor-arduino-ide/',
    description: 'Single-wire digital temperature (-40 to +80 °C) and humidity sensor.',
    warnings: [
      'Bare 4-pin sensors require a 10 kΩ pull-up resistor between DATA and VCC (PCB breakouts usually include it).',
      'Wait at least 2 seconds between reads.',
    ],
    pins: [
      {num: 1, name: 'VCC', roles: ['power'], voltage: '3.3V'},
      {num: 2, name: 'DATA', roles: ['onewire', 'gpio'], voltage: '3.3V', notes: '10kΩ pull-up to 3.3V'},
      {num: 3, name: 'GND', roles: ['ground'], voltage: '0V'},
    ],
    dataOutputs: [
      {key: 'temp_c', label: 'Temperature', unit: '°C', dataType: 'float', registerOrFrame: '40-bit 1-Wire frame', sampleValue: '23.4', range: '-40..+80 °C', direction: 'module-to-board', pinName: 'DATA'},
      {key: 'humidity_pct', label: 'Humidity', unit: '%', dataType: 'float', registerOrFrame: '40-bit 1-Wire frame', sampleValue: '54.0', range: '0..100 %RH', direction: 'module-to-board', pinName: 'DATA'},
    ],
    libraryHint: 'dht (MicroPython built-in) / DHT sensor library',
    source: 'built-in',
  },
  {
    formatVersion: 1,
    kind: 'sensor',
    id: 'ds18b20',
    name: 'DS18B20 Waterproof 1-Wire Temp',
    shortName: 'DS18B20',
    chipset: 'Maxim DS18B20',
    operatingVoltage: '3.0V – 5.5V',
    logicVoltage: '3.3V',
    fiveVoltTolerant: true,
    bus: '1-Wire',
    currentMa: '1.5 mA',
    datasheetUrl: 'https://www.analog.com/media/en/technical-documentation/data-sheets/ds18b20.pdf',
    referenceUrl: 'https://randomnerdtutorials.com/esp32-ds18b20-temperature-arduino-ide/',
    description: 'Digital thermometer probe (-55 to +125 °C) supporting multiple sensors on a single 1-Wire pin.',
    warnings: [
      'Add a 4.7 kΩ pull-up resistor between DQ (yellow/white wire) and 3.3V VCC.',
    ],
    pins: [
      {num: 1, name: 'VDD', roles: ['power'], voltage: '3.3V', notes: 'Red wire'},
      {num: 2, name: 'DQ', roles: ['onewire', 'gpio'], voltage: '3.3V', notes: 'Yellow wire · 4.7kΩ pull-up'},
      {num: 3, name: 'GND', roles: ['ground'], voltage: '0V', notes: 'Black wire'},
    ],
    dataOutputs: [
      {key: 'temp_c', label: 'Probe Temp', unit: '°C', dataType: 'float', registerOrFrame: 'Scratchpad 9B', sampleValue: '26.8', range: '-55..+125 °C', direction: 'module-to-board', pinName: 'DQ'},
    ],
    libraryHint: 'onewire + ds18x20 (MicroPython)',
    source: 'built-in',
  },
  {
    formatVersion: 1,
    kind: 'sensor',
    id: 'hc-sr04',
    name: 'HC-SR04 Ultrasonic Distance Sensor',
    shortName: 'HC-SR04',
    chipset: 'HC-SR04',
    operatingVoltage: '5V (or 3.3V on HC-SR04P)',
    logicVoltage: '5V ECHO',
    requiresFiveVoltSupply: true,
    fiveVoltTolerant: false,
    bus: 'GPIO',
    currentMa: '15 mA',
    datasheetUrl: 'https://cdn.sparkfun.com/datasheets/Sensors/Proximity/HCSR04.pdf',
    referenceUrl: 'https://randomnerdtutorials.com/esp32-hc-sr04-ultrasonic-arduino/',
    description: 'Non-contact distance sensor (2 cm – 400 cm) using sonar pulse timing on TRIG and ECHO pins.',
    warnings: [
      'DANGER FOR GPIO: Classic HC-SR04 outputs a 5V signal on ECHO. Use a 1 kΩ + 2 kΩ voltage divider before connecting ECHO to any 3.3V ESP32 GPIO!',
    ],
    pins: [
      {num: 1, name: 'VCC', roles: ['power'], voltage: '5V'},
      {num: 2, name: 'TRIG', roles: ['gpio', 'control'], voltage: '3.3V', notes: '10 µs trigger pulse'},
      {num: 3, name: 'ECHO', roles: ['signal', 'gpio'], voltage: '5V!', notes: 'Use 1kΩ/2kΩ voltage divider to 3.3V!'},
      {num: 4, name: 'GND', roles: ['ground'], voltage: '0V'},
    ],
    dataOutputs: [
      {key: 'distance_cm', label: 'Distance', unit: 'cm', dataType: 'float', registerOrFrame: 'ECHO pulse µs / 58', sampleValue: '42.5', range: '2..400 cm', direction: 'module-to-board', pinName: 'ECHO'},
      {key: 'echo_us', label: 'Echo Pulse', unit: 'µs', dataType: 'int', registerOrFrame: 'Pulse width', sampleValue: '2465', direction: 'module-to-board', pinName: 'ECHO'},
    ],
    libraryHint: 'HCSR04 / pulseIn',
    source: 'built-in',
  },
  {
    formatVersion: 1,
    kind: 'actuator',
    id: 'ws2812b',
    name: 'WS2812B Addressable RGB Strip',
    shortName: 'WS2812B LEDs',
    chipset: 'Worldsemi WS2812B',
    operatingVoltage: '5V',
    logicVoltage: '3.3V / 5V DIN',
    requiresFiveVoltSupply: true,
    fiveVoltTolerant: true,
    bus: 'PWM',
    currentMa: 'Up to 60 mA per LED (white)',
    datasheetUrl: 'https://cdn-shop.adafruit.com/datasheets/WS2812B.pdf',
    referenceUrl: 'https://randomnerdtutorials.com/esp32-neopixel-ws2812b-arduino/',
    description: 'Individually addressable NeoPixel LED strip driven from a single data wire.',
    warnings: [
      'Power long strips (> 8 LEDs) from an external 5V PSU, sharing GND with the ESP32.',
      'Place a 330 Ω resistor in series with DIN and consider a 3.3V→5V level shifter for long runs.',
    ],
    pins: [
      {num: 1, name: '5V', roles: ['power'], voltage: '5V'},
      {num: 2, name: 'DIN', roles: ['pwm', 'gpio'], voltage: '3.3V', notes: '330Ω series resistor recommended'},
      {num: 3, name: 'GND', roles: ['ground'], voltage: '0V'},
    ],
    dataOutputs: [
      {key: 'rgb_frame', label: 'LED Color Stream', dataType: 'hex', registerOrFrame: '800 kHz GRB', sampleValue: '#28E5F5', direction: 'board-to-module', pinName: 'DIN'},
    ],
    libraryHint: 'neopixel (MicroPython built-in) / FastLED',
    source: 'built-in',
  },
  {
    formatVersion: 1,
    kind: 'storage',
    id: 'microsd-spi',
    name: 'MicroSD Card Breakout (SPI)',
    shortName: 'MicroSD SPI',
    chipset: 'SPI SD Card',
    operatingVoltage: '3.3V (5V on reg modules)',
    logicVoltage: '3.3V',
    fiveVoltTolerant: false,
    bus: 'SPI',
    currentMa: '30–100 mA write peak',
    datasheetUrl: 'https://www.sdcard.org/downloads/pls/',
    referenceUrl: 'https://randomnerdtutorials.com/esp32-microsd-card-arduino/',
    description: 'SPI MicroSD card adapter for logging sensor CSVs, assets, or firmware backups.',
    warnings: [
      'Format cards as FAT32 (<= 32 GB recommended).',
      'Always share a solid 3.3V supply — SD writes draw sharp current spikes.',
    ],
    pins: [
      {num: 1, name: 'CS', roles: ['spi-cs'], activeLow: true, voltage: '3.3V'},
      {num: 2, name: 'SCK', roles: ['spi-sck'], voltage: '3.3V'},
      {num: 3, name: 'MOSI', roles: ['spi-mosi'], voltage: '3.3V'},
      {num: 4, name: 'MISO', roles: ['spi-miso'], voltage: '3.3V'},
      {num: 5, name: 'VCC', roles: ['power'], voltage: '3.3V'},
      {num: 6, name: 'GND', roles: ['ground'], voltage: '0V'},
    ],
    dataOutputs: [
      {key: 'sector_bytes', label: 'CSV Log Block', unit: 'bytes', dataType: 'bytes', registerOrFrame: 'CMD24 512B block', sampleValue: '512 B OK', direction: 'bidirectional', pinName: 'MOSI'},
    ],
    libraryHint: 'SD (Arduino) / sdcard (MicroPython)',
    source: 'built-in',
  },
];

export function getBoardForChip(chip: EspChipTarget, boards: BoardSpec[] = BUILTIN_BOARDS): BoardSpec {
  return boards.find((b) => b.chip === chip) ?? boards[0] ?? BUILTIN_BOARDS[0];
}

export function getAllBoardPins(board: BoardSpec): Array<{pin: PinSpec; side: 'left' | 'right'; index: number}> {
  const left = board.leftPins.map((pin, index) => ({pin, side: 'left' as const, index}));
  const right = board.rightPins.map((pin, index) => ({pin, side: 'right' as const, index}));
  return [...left, ...right];
}

function wireColorForRoles(roles: PinRole[], voltage: string): string {
  if (roles.includes('ground')) return '#64748b';
  if (roles.includes('power')) return voltage.includes('5V') ? '#ef4444' : '#f97316';
  if (roles.includes('spi-sck') || roles.includes('i2c-scl')) return '#facc15';
  if (roles.includes('spi-mosi') || roles.includes('i2c-sda') || roles.includes('uart-tx')) return '#38bdf8';
  if (roles.includes('spi-miso') || roles.includes('uart-rx')) return '#a78bfa';
  if (roles.includes('spi-cs') || roles.includes('onewire') || roles.includes('control') || roles.includes('pwm')) return '#4ade80';
  return '#28e5f5';
}

/**
 * Computes a datasheet-accurate, conflict-free wiring plan from any BoardSpec to any ModuleSpec.
 * Strictly routes 3.3V-only parts (CC1101, RC522, BME280, etc.) to 3V3 — never 5V.
 */
export function computeModuleWiring(board: BoardSpec, mod: ModuleSpec): WiringPlan {
  const allBoardPins = getAllBoardPins(board);
  const usedGpios = new Set<number>();
  const connections: WireConnection[] = [];
  const warnings: string[] = [...mod.warnings];

  const findPower = (wants5v: boolean) => {
    const exact = allBoardPins.find(
      (entry) =>
        entry.pin.roles.includes('power') &&
        (wants5v ? entry.pin.name.includes('5V') || entry.pin.voltage === '5V' : entry.pin.name.includes('3V3') || entry.pin.voltage === '3.3V'),
    );
    return exact ?? allBoardPins.find((entry) => entry.pin.roles.includes('power')) ?? allBoardPins[0];
  };

  const findGround = () =>
    allBoardPins.find((entry) => entry.pin.roles.includes('ground')) ?? allBoardPins[allBoardPins.length - 1];

  const findByGpio = (gpio: number) =>
    allBoardPins.find((entry) => entry.pin.gpio === gpio && !usedGpios.has(gpio));

  const findByRole = (role: PinRole) =>
    allBoardPins.find(
      (entry) =>
        entry.pin.gpio !== null &&
        entry.pin.gpio !== undefined &&
        !usedGpios.has(entry.pin.gpio) &&
        !entry.pin.inputOnly &&
        entry.pin.roles.includes(role),
    );

  const findSpareGpio = (allowInputOnly = false) => {
    const ranked = allBoardPins.filter(
      (entry) =>
        entry.pin.gpio !== null &&
        entry.pin.gpio !== undefined &&
        !usedGpios.has(entry.pin.gpio) &&
        (allowInputOnly || !entry.pin.inputOnly),
    );
    // Prefer non-strapping, non-builtin-button/led pins first.
    ranked.sort((a, b) => {
      const score = (e: typeof a) => {
        let s = 0;
        if (e.pin.strapping) s += 10;
        if (e.pin.gpio === board.builtinButtonGpio) s += 8;
        if (e.pin.gpio === board.builtinLedGpio) s += 4;
        if (e.pin.roles.includes('uart-tx') || e.pin.roles.includes('uart-rx')) s += 6;
        return s;
      };
      return score(a) - score(b);
    });
    return ranked[0] ?? allBoardPins[0];
  };

  // Two-pass allocation: reserve power, ground, and dedicated bus pins (SPI/I2C/UART) first
  // so flexible signal/IRQ pins (e.g. GDO0, RST, IRQ) never steal a board's hardware bus pin.
  const isDedicatedPin = (p: PinSpec) =>
    p.roles.some((r) =>
      r === 'ground' ||
      r === 'power' ||
      r === 'spi-sck' ||
      r === 'spi-mosi' ||
      r === 'spi-miso' ||
      r === 'spi-cs' ||
      r === 'i2c-sda' ||
      r === 'i2c-scl' ||
      r === 'uart-tx' ||
      r === 'uart-rx',
    );

  const orderedEntries = mod.pins
    .map((mPin, mIdx) => ({mPin, mIdx}))
    .sort((a, b) => Number(isDedicatedPin(b.mPin)) - Number(isDedicatedPin(a.mPin)));

  orderedEntries.forEach(({mPin, mIdx}) => {
    let target = findSpareGpio(false);
    let signalLabel = mPin.name;
    let wireWarning: string | undefined;

    if (mPin.roles.includes('ground')) {
      target = findGround();
      signalLabel = 'GND';
    } else if (mPin.roles.includes('power')) {
      const wants5v = Boolean(mod.requiresFiveVoltSupply && (mPin.voltage.includes('5V') || mPin.name.includes('5V')));
      target = findPower(Boolean(wants5v && (mod.fiveVoltTolerant || mod.requiresFiveVoltSupply)));
      if (!mod.fiveVoltTolerant && mod.operatingVoltage.includes('3.6V') && target.pin.name.includes('5V')) {
        wireWarning = 'Danger: module requires 3.3V max!';
      }
      signalLabel = wants5v ? '5V' : '3V3';
    } else if (mPin.roles.includes('spi-sck')) {
      target = findByGpio(board.defaultSpi.sck) ?? findByRole('spi-sck') ?? findSpareGpio();
      signalLabel = 'SPI SCK';
    } else if (mPin.roles.includes('spi-mosi')) {
      target = findByGpio(board.defaultSpi.mosi) ?? findByRole('spi-mosi') ?? findSpareGpio();
      signalLabel = 'SPI MOSI';
    } else if (mPin.roles.includes('spi-miso')) {
      target = findByGpio(board.defaultSpi.miso) ?? findByRole('spi-miso') ?? findSpareGpio(true);
      signalLabel = 'SPI MISO';
    } else if (mPin.roles.includes('spi-cs')) {
      target = findByGpio(board.defaultSpi.cs) ?? findByRole('spi-cs') ?? findSpareGpio();
      signalLabel = 'SPI CS';
    } else if (mPin.roles.includes('i2c-sda')) {
      target = findByGpio(board.defaultI2c.sda) ?? findByRole('i2c-sda') ?? findSpareGpio();
      signalLabel = 'I2C SDA';
    } else if (mPin.roles.includes('i2c-scl')) {
      target = findByGpio(board.defaultI2c.scl) ?? findByRole('i2c-scl') ?? findSpareGpio();
      signalLabel = 'I2C SCL';
    } else if (mPin.roles.includes('uart-tx')) {
      // Crossover: module TX -> board RX
      target = findByGpio(board.defaultUart.rx) ?? findByRole('uart-rx') ?? findSpareGpio();
      signalLabel = 'UART TX→RX';
    } else if (mPin.roles.includes('uart-rx')) {
      // Crossover: module RX -> board TX
      target = findByGpio(board.defaultUart.tx) ?? findByRole('uart-tx') ?? findSpareGpio();
      signalLabel = 'UART RX←TX';
    } else {
      target = findSpareGpio(mPin.name === 'ECHO');
      if (mPin.voltage.includes('5V!')) {
        wireWarning = 'Use 1kΩ/2kΩ voltage divider (5V → 3.3V)!';
      }
      signalLabel = mPin.roles.includes('onewire') ? '1-Wire' : mPin.roles.includes('reset') ? 'RST' : mPin.name;
    }

    if (target.pin.gpio !== null && target.pin.gpio !== undefined) {
      usedGpios.add(target.pin.gpio);
    }

    connections.push({
      id: `${mod.id}-${mPin.name}-${mIdx}`,
      modulePin: mPin,
      boardPin: target.pin,
      boardSide: target.side,
      boardPinIndex: target.index,
      modulePinIndex: mIdx,
      signalLabel,
      color: wireColorForRoles(mPin.roles, mPin.voltage),
      warning: wireWarning,
    });
  });

  // Restore exact physical module pin order for schematic & table readability
  connections.sort((a, b) => a.modulePinIndex - b.modulePinIndex);

  // Deduplicate warnings
  const uniqueWarnings = Array.from(
    new Set([...warnings, ...connections.map((c) => c.warning).filter(Boolean) as string[]]),
  );

  // Build ready-to-paste MicroPython & Arduino C++ pin maps
  const pyLines = [`# Wiring for ${mod.name} on ${board.name}`, `# Ref: ${mod.datasheetUrl}`];
  const cppLines = [`// Wiring for ${mod.name} on ${board.name}`, `// Ref: ${mod.datasheetUrl}`];
  connections.forEach((c) => {
    if (c.boardPin.gpio === null || c.boardPin.gpio === undefined) return;
    const sym = `${mod.shortName.replace(/[^a-zA-Z0-9]+/g, '_').toUpperCase()}_${c.modulePin.name.replace(/[^a-zA-Z0-9]+/g, '_').toUpperCase()}`;
    pyLines.push(`${sym} = ${c.boardPin.gpio}  # ${c.signalLabel}`);
    cppLines.push(`constexpr int ${sym} = ${c.boardPin.gpio}; // ${c.signalLabel}`);
  });
  if (mod.bus === 'SPI') {
    const sck = connections.find((c) => c.modulePin.roles.includes('spi-sck'))?.boardPin.gpio ?? board.defaultSpi.sck;
    const mosi = connections.find((c) => c.modulePin.roles.includes('spi-mosi'))?.boardPin.gpio ?? board.defaultSpi.mosi;
    const miso = connections.find((c) => c.modulePin.roles.includes('spi-miso'))?.boardPin.gpio ?? board.defaultSpi.miso;
    pyLines.push(`from machine import Pin, SPI`);
    pyLines.push(`spi = SPI(1, baudrate=1_000_000, sck=Pin(${sck}), mosi=Pin(${mosi}), miso=Pin(${miso}))`);
  } else if (mod.bus === 'I2C') {
    const sda = connections.find((c) => c.modulePin.roles.includes('i2c-sda'))?.boardPin.gpio ?? board.defaultI2c.sda;
    const scl = connections.find((c) => c.modulePin.roles.includes('i2c-scl'))?.boardPin.gpio ?? board.defaultI2c.scl;
    pyLines.push(`from machine import Pin, I2C`);
    pyLines.push(`i2c = I2C(0, sda=Pin(${sda}), scl=Pin(${scl}), freq=400_000)`);
    pyLines.push(`print("I2C devices:", [hex(a) for a in i2c.scan()])`);
  }

  return {
    board,
    module: mod,
    connections,
    warnings: uniqueWarnings,
    micropythonSnippet: pyLines.join('\n'),
    arduinoSnippet: cppLines.join('\n'),
  };
}

// =============================================================================
// Multi-Module Wiring Engine (fixed board pins + shared buses + stable locks)
// =============================================================================

export interface MultiModuleConnection extends WireConnection {
  moduleId: string;
  moduleName: string;
  moduleShortName: string;
  sharedBus: boolean;
  sharedWithCount: number;
  conflict?: string;
}

export interface ModuleWiringSummary {
  module: ModuleSpec;
  connections: MultiModuleConnection[];
  warnings: string[];
}

export interface MultiModuleWiringPlan {
  board: BoardSpec;
  modules: ModuleWiringSummary[];
  connections: MultiModuleConnection[];
  /** Board pin name -> list of module shortNames connected to that exact physical pin */
  boardPinUsage: Record<string, Array<{moduleId: string; moduleShortName: string; signalLabel: string; color: string; pinName: string}>>;
  sharedBuses: {
    spiModules: string[];
    i2cModules: string[];
    uartModules: string[];
  };
  /** Snapshot of pin assignments (`${moduleId}:${pinIndex}:${pinName}` -> boardPinName) so adding new modules never shifts existing ones. */
  assignmentMap: Record<string, string>;
  warnings: string[];
  conflicts: string[];
  micropythonSnippet: string;
  arduinoSnippet: string;
}

/**
 * Computes an accurate, conflict-aware multi-module wiring plan against a FIXED physical board pinout.
 * - Never mutates or reorders board.leftPins / board.rightPins.
 * - Shares power rails (3V3, 5V, GND), SPI (SCK, MOSI, MISO), and I2C (SDA, SCL) cleanly.
 * - Gives every SPI module its own unique CS pin, and every signal/control/reset/data pin a unique free GPIO.
 * - Locks existing pin assignments via `lockedAssignments` so adding or removing a module never shifts pins on already-wired modules.
 */
export function computeMultiModuleWiring(
  board: BoardSpec,
  modules: ModuleSpec[],
  lockedAssignments: Record<string, string> = {},
): MultiModuleWiringPlan {
  const allBoardPins = getAllBoardPins(board);
  const byName = new Map(allBoardPins.map((entry) => [entry.pin.name, entry]));
  const byGpio = new Map<number, (typeof allBoardPins)[number]>();
  for (const entry of allBoardPins) {
    if (entry.pin.gpio !== null && entry.pin.gpio !== undefined) {
      byGpio.set(entry.pin.gpio, entry);
    }
  }

  // Track which GPIOs are claimed by dedicated (non-shared) functions or shared bus lines.
  const busSharedGpios = new Set<number>(); // SCK, MOSI, MISO, SDA, SCL
  const exclusiveGpios = new Set<number>(); // CS, GDO*, RST, IRQ, DATA, DQ, IN, TRIG, ECHO, DIN
  const uartTxUsers = new Set<string>();
  const uartRxUsers = new Set<string>();
  const spiModules: string[] = [];
  const i2cModules: string[] = [];
  const uartModules: string[] = [];
  const warnings: string[] = [];
  const conflicts: string[] = [];
  const nextAssignments: Record<string, string> = {};

  const isReservedSharedBusGpio = (gpio: number, currentBus: 'spi' | 'i2c' | 'uart' | 'none') => {
    if (spiModules.length > 0 && currentBus !== 'spi') {
      if (gpio === board.defaultSpi.sck || gpio === board.defaultSpi.mosi || gpio === board.defaultSpi.miso) {
        return true;
      }
    }
    if (i2cModules.length > 0 && currentBus !== 'i2c') {
      if (gpio === board.defaultI2c.sda || gpio === board.defaultI2c.scl) {
        return true;
      }
    }
    return false;
  };

  // Pre-scan which shared buses are active across the attached modules
  for (const m of modules) {
    if (m.pins.some((p) => p.roles.includes('spi-sck') || p.roles.includes('spi-mosi') || p.roles.includes('spi-miso'))) {
      if (!spiModules.includes(m.shortName)) spiModules.push(m.shortName);
    }
    if (m.pins.some((p) => p.roles.includes('i2c-sda') || p.roles.includes('i2c-scl'))) {
      if (!i2cModules.includes(m.shortName)) i2cModules.push(m.shortName);
    }
    if (m.pins.some((p) => p.roles.includes('uart-tx') || p.roles.includes('uart-rx'))) {
      if (!uartModules.includes(m.shortName)) uartModules.push(m.shortName);
    }
  }

  // Detect I2C address collisions
  const i2cAddrOwners = new Map<string, string[]>();
  for (const m of modules) {
    if (m.bus === 'I2C' && m.i2cAddresses && m.i2cAddresses.length > 0) {
      const rawAddr = m.i2cAddresses[0].trim();
      const addr = `0x${rawAddr.replace(/^0x/i, '').toUpperCase()}`;
      const owners = i2cAddrOwners.get(addr) ?? [];
      owners.push(m.shortName);
      i2cAddrOwners.set(addr, owners);
    }
  }
  for (const [addr, owners] of i2cAddrOwners.entries()) {
    if (owners.length > 1) {
      conflicts.push(
        `I2C address collision at ${addr}: ${owners.join(' & ')} — change AD0/SDO jumper on one module.`,
      );
    }
  }

  const findPower = (wants5v: boolean) => {
    const exact = allBoardPins.find(
      (entry) =>
        entry.pin.roles.includes('power') &&
        (wants5v
          ? entry.pin.name.includes('5V') || entry.pin.voltage === '5V'
          : entry.pin.name.includes('3V3') || entry.pin.voltage === '3.3V'),
    );
    return exact ?? allBoardPins.find((entry) => entry.pin.roles.includes('power')) ?? allBoardPins[0];
  };

  const findGround = () =>
    allBoardPins.find((entry) => entry.pin.roles.includes('ground')) ?? allBoardPins[allBoardPins.length - 1];

  const isFreeExclusive = (entry: (typeof allBoardPins)[number]) => {
    const g = entry.pin.gpio;
    if (g === null || g === undefined) return false;
    if (exclusiveGpios.has(g) || busSharedGpios.has(g)) return false;
    if (isReservedSharedBusGpio(g, 'none')) return false;
    return true;
  };

  const findSpareGpio = (allowInputOnly = false, preferCs = false): {entry: (typeof allBoardPins)[number]; exhausted: boolean} => {
    const ranked = allBoardPins.filter(
      (entry) => isFreeExclusive(entry) && (allowInputOnly || !entry.pin.inputOnly),
    );
    if (ranked.length === 0) {
      return {
        entry: allBoardPins.find((e) => e.pin.gpio !== null && e.pin.gpio !== undefined) ?? allBoardPins[0],
        exhausted: true,
      };
    }
    ranked.sort((a, b) => {
      const score = (e: typeof a) => {
        let s = 0;
        if (preferCs && e.pin.gpio === board.defaultSpi.cs) s -= 20;
        if (preferCs && e.pin.roles.includes('spi-cs')) s -= 6;
        if (e.pin.strapping) s += 10;
        if (e.pin.gpio === board.builtinButtonGpio) s += 8;
        if (e.pin.gpio === board.builtinLedGpio) s += 5;
        if (e.pin.roles.includes('uart-tx') || e.pin.roles.includes('uart-rx')) s += 7;
        return s;
      };
      return score(a) - score(b);
    });
    return {entry: ranked[0], exhausted: false};
  };

  // Helper to resolve a pin that participates in a shared SPI/I2C line
  const resolveSharedBusPin = (
    preferredGpio: number,
    fallbackRole: PinRole,
  ): (typeof allBoardPins)[number] => {
    const exact = byGpio.get(preferredGpio);
    if (exact && !exclusiveGpios.has(preferredGpio)) return exact;
    const byRole = allBoardPins.find(
      (e) =>
        e.pin.gpio !== null &&
        e.pin.gpio !== undefined &&
        !exclusiveGpios.has(e.pin.gpio) &&
        !e.pin.inputOnly &&
        e.pin.roles.includes(fallbackRole),
    );
    if (byRole) return byRole;
    return findSpareGpio(false).entry;
  };

  // Check if default SPI and default I2C overlap on the same board (e.g. C3 DevKitM-1 uses GPIO4/5 for both)
  const spiBusSet = new Set([board.defaultSpi.sck, board.defaultSpi.mosi, board.defaultSpi.miso]);
  const i2cBusSet = new Set([board.defaultI2c.sda, board.defaultI2c.scl]);
  let busOverlapWarning = false;
  if (spiModules.length > 0 && i2cModules.length > 0) {
    for (const g of i2cBusSet) {
      if (spiBusSet.has(g)) busOverlapWarning = true;
    }
  }

  // First pass: check locked assignments so existing modules stay anchored on their exact GPIOs.
  // Second pass: allocate new modules cleanly around already-claimed pins.
  const moduleSummaries: ModuleWiringSummary[] = [];
  const allConnections: MultiModuleConnection[] = [];

  // Determine exact shared bus GPIOs before placing individual exclusive pins
  const activeSpiPins =
    spiModules.length > 0
      ? {
          sck: resolveSharedBusPin(board.defaultSpi.sck, 'spi-sck'),
          mosi: resolveSharedBusPin(board.defaultSpi.mosi, 'spi-mosi'),
          miso: resolveSharedBusPin(board.defaultSpi.miso, 'spi-miso'),
        }
      : null;

  if (activeSpiPins) {
    if (activeSpiPins.sck.pin.gpio !== null && activeSpiPins.sck.pin.gpio !== undefined) busSharedGpios.add(activeSpiPins.sck.pin.gpio);
    if (activeSpiPins.mosi.pin.gpio !== null && activeSpiPins.mosi.pin.gpio !== undefined) busSharedGpios.add(activeSpiPins.mosi.pin.gpio);
    if (activeSpiPins.miso.pin.gpio !== null && activeSpiPins.miso.pin.gpio !== undefined) busSharedGpios.add(activeSpiPins.miso.pin.gpio);
  }

  const pickI2cPins = () => {
    const canUseDefault =
      !busSharedGpios.has(board.defaultI2c.sda) && !busSharedGpios.has(board.defaultI2c.scl);
    if (canUseDefault && byGpio.has(board.defaultI2c.sda) && byGpio.has(board.defaultI2c.scl)) {
      return {
        sda: byGpio.get(board.defaultI2c.sda)!,
        scl: byGpio.get(board.defaultI2c.scl)!,
        relocated: false,
      };
    }
    const spares = allBoardPins.filter(
      (e) =>
        e.pin.gpio !== null &&
        e.pin.gpio !== undefined &&
        !busSharedGpios.has(e.pin.gpio) &&
        !e.pin.inputOnly,
    );
    spares.sort((a, b) => Number(Boolean(a.pin.strapping)) - Number(Boolean(b.pin.strapping)));
    return {
      sda: spares[0] ?? byGpio.get(board.defaultI2c.sda) ?? allBoardPins[0],
      scl: spares[1] ?? byGpio.get(board.defaultI2c.scl) ?? allBoardPins[1] ?? allBoardPins[0],
      relocated: true,
    };
  };

  const activeI2cPins = i2cModules.length > 0 ? pickI2cPins() : null;
  if (activeI2cPins) {
    if (activeI2cPins.sda.pin.gpio !== null && activeI2cPins.sda.pin.gpio !== undefined) busSharedGpios.add(activeI2cPins.sda.pin.gpio);
    if (activeI2cPins.scl.pin.gpio !== null && activeI2cPins.scl.pin.gpio !== undefined) busSharedGpios.add(activeI2cPins.scl.pin.gpio);
    if (busOverlapWarning && activeI2cPins.relocated) {
      warnings.push(
        `I2C relocated to ${activeI2cPins.sda.pin.name} (SDA) / ${activeI2cPins.scl.pin.name} (SCL) to avoid colliding with SPI on ${board.shortName}.`,
      );
    }
  }

  // Reserve valid locked exclusive GPIOs first (preserves previously attached modules!)
  const lockedKeyFor = (modId: string, mIdx: number, pinName: string) => `${modId}:${mIdx}:${pinName}`;
  const isDedicatedBusOrRail = (p: PinSpec) =>
    p.roles.some((r) =>
      r === 'ground' ||
      r === 'power' ||
      r === 'spi-sck' ||
      r === 'spi-mosi' ||
      r === 'spi-miso' ||
      r === 'i2c-sda' ||
      r === 'i2c-scl' ||
      r === 'uart-tx' ||
      r === 'uart-rx',
    );

  // Build exclusive reservation set for locks that are still free & valid on this board
  for (const mod of modules) {
    mod.pins.forEach((mPin, mIdx) => {
      if (isDedicatedBusOrRail(mPin)) return;
      const lockedBoardPinName = lockedAssignments[lockedKeyFor(mod.id, mIdx, mPin.name)];
      if (!lockedBoardPinName) return;
      const found = byName.get(lockedBoardPinName);
      if (
        found &&
        found.pin.gpio !== null &&
        found.pin.gpio !== undefined &&
        !busSharedGpios.has(found.pin.gpio) &&
        !exclusiveGpios.has(found.pin.gpio)
      ) {
        exclusiveGpios.add(found.pin.gpio);
        nextAssignments[lockedKeyFor(mod.id, mIdx, mPin.name)] = lockedBoardPinName;
      }
    });
  }

  // Now resolve every module's pins cleanly (shared lines + locked exclusives + newly assigned exclusives)
  // Process spi-cs before flexible signal/control pins so GDO0/RST/IRQ never steal board.defaultSpi.cs.
  const pinPriority = (p: PinSpec) => {
    if (isDedicatedBusOrRail(p)) return 0;
    if (p.roles.includes('spi-cs')) return 1;
    return 2;
  };

  for (const mod of modules) {
    const modConnections: MultiModuleConnection[] = [];
    const modWarnings: string[] = [...mod.warnings];

    const sortedModPins = mod.pins
      .map((mPin, mIdx) => ({mPin, mIdx}))
      .sort((a, b) => pinPriority(a.mPin) - pinPriority(b.mPin));

    sortedModPins.forEach(({mPin, mIdx}) => {
      let target = allBoardPins[0];
      let signalLabel = mPin.name;
      let wireWarning: string | undefined;
      let conflictMsg: string | undefined;
      let isSharedBus = false;
      const lockKey = lockedKeyFor(mod.id, mIdx, mPin.name);

      if (mPin.roles.includes('ground')) {
        target = findGround();
        signalLabel = 'GND';
        isSharedBus = true;
      } else if (mPin.roles.includes('power')) {
        const wants5v = Boolean(mod.requiresFiveVoltSupply && (mPin.voltage.includes('5V') || mPin.name.includes('5V')));
        target = findPower(Boolean(wants5v && (mod.fiveVoltTolerant || mod.requiresFiveVoltSupply)));
        if (!mod.fiveVoltTolerant && mod.operatingVoltage.includes('3.6V') && target.pin.name.includes('5V')) {
          wireWarning = 'Danger: module requires 3.3V max!';
          conflicts.push(`${mod.shortName}: ${mPin.name} must not receive 5V!`);
        }
        signalLabel = wants5v ? '5V' : '3V3';
        isSharedBus = true;
      } else if (mPin.roles.includes('spi-sck') && activeSpiPins) {
        target = activeSpiPins.sck;
        signalLabel = 'SPI SCK';
        isSharedBus = true;
      } else if (mPin.roles.includes('spi-mosi') && activeSpiPins) {
        target = activeSpiPins.mosi;
        signalLabel = 'SPI MOSI';
        isSharedBus = true;
      } else if (mPin.roles.includes('spi-miso') && activeSpiPins) {
        target = activeSpiPins.miso;
        signalLabel = 'SPI MISO';
        isSharedBus = true;
      } else if (mPin.roles.includes('i2c-sda') && activeI2cPins) {
        target = activeI2cPins.sda;
        signalLabel = 'I2C SDA';
        isSharedBus = true;
      } else if (mPin.roles.includes('i2c-scl') && activeI2cPins) {
        target = activeI2cPins.scl;
        signalLabel = 'I2C SCL';
        isSharedBus = true;
      } else if (mPin.roles.includes('uart-tx')) {
        const rxPin = byGpio.get(board.defaultUart.rx) ?? findSpareGpio(false).entry;
        target = rxPin;
        signalLabel = 'UART TX→RX';
        uartRxUsers.add(mod.shortName);
        if (uartRxUsers.size > 1) {
          conflictMsg = `UART RX conflict on ${rxPin.pin.name}`;
          conflicts.push(`UART conflict: multiple modules wired to ${rxPin.pin.name}.`);
        }
      } else if (mPin.roles.includes('uart-rx')) {
        const txPin = byGpio.get(board.defaultUart.tx) ?? findSpareGpio(false).entry;
        target = txPin;
        signalLabel = 'UART RX←TX';
        uartTxUsers.add(mod.shortName);
        if (uartTxUsers.size > 1) {
          conflictMsg = `UART TX conflict on ${txPin.pin.name}`;
          conflicts.push(`UART conflict: multiple modules wired to ${txPin.pin.name}.`);
        }
      } else {
        // Exclusive pin (SPI CS, GDO0/2, RST, IRQ, 1-Wire DATA/DQ, Relay IN, TRIG, ECHO, DIN)
        const lockedPinName = nextAssignments[lockKey];
        if (lockedPinName && byName.has(lockedPinName)) {
          target = byName.get(lockedPinName)!;
        } else {
          const isCs = mPin.roles.includes('spi-cs');
          const {entry, exhausted} = findSpareGpio(mPin.name === 'ECHO', isCs);
          target = entry;
          if (exhausted) {
            conflictMsg = `No free GPIO left for ${mod.shortName} ${mPin.name}`;
            conflicts.push(conflictMsg);
          } else if (entry.pin.gpio !== null && entry.pin.gpio !== undefined) {
            exclusiveGpios.add(entry.pin.gpio);
          }
        }
        if (mPin.voltage.includes('5V!')) {
          wireWarning = 'Use 1kΩ/2kΩ voltage divider (5V → 3.3V)!';
        }
        signalLabel = mPin.roles.includes('spi-cs')
          ? 'SPI CS'
          : mPin.roles.includes('onewire')
            ? '1-Wire'
            : mPin.roles.includes('reset')
              ? 'RST'
              : mPin.name;
      }

      nextAssignments[lockKey] = target.pin.name;

      const conn: MultiModuleConnection = {
        id: `${mod.id}-${mPin.name}-${mIdx}`,
        moduleId: mod.id,
        moduleName: mod.name,
        moduleShortName: mod.shortName,
        modulePin: mPin,
        boardPin: target.pin,
        boardSide: target.side,
        boardPinIndex: target.index,
        modulePinIndex: mIdx,
        signalLabel,
        color: wireColorForRoles(mPin.roles, mPin.voltage),
        warning: wireWarning,
        sharedBus: isSharedBus,
        sharedWithCount: 1,
        conflict: conflictMsg,
      };
      modConnections.push(conn);
      allConnections.push(conn);
    });

    modConnections.sort((a, b) => a.modulePinIndex - b.modulePinIndex);

    moduleSummaries.push({
      module: mod,
      connections: modConnections,
      warnings: Array.from(new Set(modWarnings)),
    });
    warnings.push(...modWarnings);
  }

  // Compute exact board pin usage & update sharedWithCount accurately
  const boardPinUsage: MultiModuleWiringPlan['boardPinUsage'] = {};
  for (const conn of allConnections) {
    const key = conn.boardPin.name;
    if (!boardPinUsage[key]) boardPinUsage[key] = [];
    boardPinUsage[key].push({
      moduleId: conn.moduleId,
      moduleShortName: conn.moduleShortName,
      signalLabel: conn.signalLabel,
      color: conn.color,
      pinName: conn.modulePin.name,
    });
  }
  for (const conn of allConnections) {
    const count = boardPinUsage[conn.boardPin.name]?.length ?? 1;
    conn.sharedWithCount = count;
  }

  // Surface helpful multi-module bus-sharing summary notes
  if (spiModules.length > 1) {
    warnings.unshift(
      `Shared SPI bus (${spiModules.join(' + ')}): SCK/MOSI/MISO shared; each module has its own unique CS pin.`,
    );
  }
  if (i2cModules.length > 1) {
    warnings.unshift(
      `Shared I2C bus (${i2cModules.join(' + ')}): SDA/SCL shared across all I2C modules.`,
    );
  }

  // Build combined MicroPython & Arduino C++ pin definitions
  const pyLines = [
    `# Multi-module wiring on ${board.name}`,
    `# Modules: ${modules.map((m) => m.name).join(', ') || 'none'}`,
  ];
  const cppLines = [
    `// Multi-module wiring on ${board.name}`,
    `// Modules: ${modules.map((m) => m.name).join(', ') || 'none'}`,
  ];

  if (activeSpiPins) {
    pyLines.push(
      `from machine import Pin, SPI`,
      `spi = SPI(1, baudrate=1_000_000, sck=Pin(${activeSpiPins.sck.pin.gpio}), mosi=Pin(${activeSpiPins.mosi.pin.gpio}), miso=Pin(${activeSpiPins.miso.pin.gpio}))`,
    );
    cppLines.push(
      `// Shared SPI bus`,
      `constexpr int BUS_SPI_SCK = ${activeSpiPins.sck.pin.gpio};`,
      `constexpr int BUS_SPI_MOSI = ${activeSpiPins.mosi.pin.gpio};`,
      `constexpr int BUS_SPI_MISO = ${activeSpiPins.miso.pin.gpio};`,
    );
  }
  if (activeI2cPins) {
    pyLines.push(
      `from machine import Pin, I2C`,
      `i2c = I2C(0, sda=Pin(${activeI2cPins.sda.pin.gpio}), scl=Pin(${activeI2cPins.scl.pin.gpio}), freq=400_000)`,
      `print("I2C devices:", [hex(a) for a in i2c.scan()])`,
    );
    cppLines.push(
      `// Shared I2C bus`,
      `constexpr int BUS_I2C_SDA = ${activeI2cPins.sda.pin.gpio};`,
      `constexpr int BUS_I2C_SCL = ${activeI2cPins.scl.pin.gpio};`,
    );
  }

  for (const summary of moduleSummaries) {
    const prefix = summary.module.shortName.replace(/[^a-zA-Z0-9]+/g, '_').toUpperCase();
    pyLines.push(`\n# ${summary.module.name}`);
    cppLines.push(`\n// ${summary.module.name}`);
    for (const c of summary.connections) {
      if (c.boardPin.gpio === null || c.boardPin.gpio === undefined) continue;
      const pinSym = c.modulePin.name.replace(/[^a-zA-Z0-9]+/g, '_').toUpperCase();
      pyLines.push(`${prefix}_${pinSym} = ${c.boardPin.gpio}  # ${c.signalLabel}`);
      cppLines.push(`constexpr int ${prefix}_${pinSym} = ${c.boardPin.gpio}; // ${c.signalLabel}`);
    }
  }

  return {
    board,
    modules: moduleSummaries,
    connections: allConnections,
    boardPinUsage,
    sharedBuses: {spiModules, i2cModules, uartModules},
    assignmentMap: nextAssignments,
    warnings: Array.from(new Set(warnings)),
    conflicts: Array.from(new Set(conflicts)),
    micropythonSnippet: pyLines.join('\n'),
    arduinoSnippet: cppLines.join('\n'),
  };
}

// =============================================================================
// Canonical GitHub PR Templates (Boards, Modules, Sensors, Relays)
// =============================================================================

export type TemplateCategory = 'board' | 'module' | 'sensor' | 'relay';

export const HARDWARE_TEMPLATES: Record<TemplateCategory, AnyHardwareSpec> = {
  board: {
    formatVersion: 1,
    kind: 'board',
    id: 'my-esp32-board',
    name: 'My Custom ESP32 Board',
    shortName: 'My ESP32',
    chip: 'esp32c3',
    mcuArch: 'RISC-V RV32IMC (single-core)',
    clockMhz: 160,
    flashMb: 4,
    supplyVoltage: '5V (USB-C) or 3.3V',
    logicVoltage: '3.3V',
    usbConnector: 'USB-C',
    builtinLedGpio: 8,
    builtinButtonGpio: 9,
    defaultSpi: {sck: 4, mosi: 6, miso: 5, cs: 7},
    defaultI2c: {sda: 8, scl: 9},
    defaultUart: {tx: 21, rx: 20},
    datasheetUrl: 'https://www.espressif.com/sites/default/files/documentation/esp32-c3_datasheet_en.pdf',
    pinoutRefUrl: 'https://docs.espressif.com/',
    description: 'Replace with board summary and verified revision.',
    warnings: ['List strapping pins, input-only pins, and USB-reserved GPIOs here.'],
    leftPins: [
      {num: 1, name: 'GPIO5', gpio: 5, roles: ['gpio', 'spi-miso'], voltage: '3.3V'},
      {num: 2, name: 'GPIO6', gpio: 6, roles: ['gpio', 'spi-mosi'], voltage: '3.3V'},
    ],
    rightPins: [
      {num: 4, name: '5V', gpio: null, roles: ['power'], voltage: '5V'},
      {num: 3, name: 'GND', gpio: null, roles: ['ground'], voltage: '0V'},
    ],
    source: 'community',
  },
  module: {
    formatVersion: 1,
    kind: 'rf',
    id: 'nrf24l01-pa',
    name: 'NRF24L01+ 2.4GHz Transceiver',
    shortName: 'NRF24L01+',
    chipset: 'Nordic nRF24L01+',
    operatingVoltage: '1.9V – 3.6V',
    logicVoltage: '3.3V',
    fiveVoltTolerant: false,
    bus: 'SPI',
    currentMa: '115 mA TX peak (PA+LNA)',
    datasheetUrl: 'https://www.sparkfun.com/datasheets/Components/SMD/nRF24L01Pluss_Preliminary_Product_Specification_v1_0.pdf',
    referenceUrl: 'https://github.com/nRF24/RF24',
    description: '2.4GHz wireless transceiver over SPI (use a 10uF decoupling capacitor across VCC/GND).',
    warnings: ['3.3V VCC ONLY — 5V destroys the chip.'],
    pins: [
      {num: 1, name: 'GND', roles: ['ground'], voltage: '0V'},
      {num: 2, name: 'VCC', roles: ['power'], voltage: '3.3V'},
      {num: 3, name: 'CE', roles: ['control', 'gpio'], voltage: '3.3V'},
      {num: 4, name: 'CSN', roles: ['spi-cs'], activeLow: true, voltage: '3.3V'},
      {num: 5, name: 'SCK', roles: ['spi-sck'], voltage: '3.3V'},
      {num: 6, name: 'MOSI', roles: ['spi-mosi'], voltage: '3.3V'},
      {num: 7, name: 'MISO', roles: ['spi-miso'], voltage: '3.3V'},
      {num: 8, name: 'IRQ', roles: ['signal', 'gpio'], voltage: '3.3V'},
    ],
    libraryHint: 'RF24 / nrf24l01',
    source: 'community',
  },
  sensor: {
    formatVersion: 1,
    kind: 'sensor',
    id: 'bh1750-light',
    name: 'BH1750 Ambient Light Sensor',
    shortName: 'BH1750 Lux',
    chipset: 'ROHM BH1750FVI',
    operatingVoltage: '2.4V – 3.6V',
    logicVoltage: '3.3V',
    fiveVoltTolerant: false,
    bus: 'I2C',
    i2cAddresses: ['0x23', '0x5C'],
    currentMa: '0.12 mA',
    datasheetUrl: 'https://www.mouser.com/datasheet/2/348/bh1750fvi-e-186247.pdf',
    referenceUrl: 'https://github.com/claws/BH1750',
    description: 'Digital I2C ambient light intensity (lux) sensor.',
    warnings: ['ADDR LOW = 0x23; ADDR HIGH = 0x5C.'],
    pins: [
      {num: 1, name: 'VCC', roles: ['power'], voltage: '3.3V'},
      {num: 2, name: 'GND', roles: ['ground'], voltage: '0V'},
      {num: 3, name: 'SCL', roles: ['i2c-scl'], voltage: '3.3V'},
      {num: 4, name: 'SDA', roles: ['i2c-sda'], voltage: '3.3V'},
    ],
    dataOutputs: [
      {key: 'lux', label: 'Illuminance', unit: 'lx', dataType: 'float', registerOrFrame: '0x10 H-Res 2B', sampleValue: '312.5', range: '1..65535 lx', direction: 'module-to-board', pinName: 'SDA'},
    ],
    libraryHint: 'BH1750',
    source: 'community',
  },
  relay: {
    formatVersion: 1,
    kind: 'relay',
    id: 'relay-2ch-5v',
    name: '2-Channel 5V Relay Module',
    shortName: '5V Relay 2-Ch',
    chipset: 'SRD-05VDC-SL-C x2',
    operatingVoltage: '5V coil',
    logicVoltage: '3.3V / 5V trigger',
    requiresFiveVoltSupply: true,
    fiveVoltTolerant: true,
    bus: 'GPIO',
    currentMa: '140–180 mA both ON',
    datasheetUrl: 'https://www.circuitbasics.com/wp-content/uploads/2015/11/SRD-05VDC-SL-C-Datasheet.pdf',
    referenceUrl: 'https://randomnerdtutorials.com/esp32-relay-module-ac-web-server/',
    description: 'Dual optocoupled relay module to switch two independent loads.',
    warnings: [
      'MAINS SAFETY: Isolate high-voltage AC lines completely inside an insulated enclosure.',
      'Triggers are typically active-LOW.',
    ],
    pins: [
      {num: 1, name: 'VCC', roles: ['power'], voltage: '5V'},
      {num: 2, name: 'GND', roles: ['ground'], voltage: '0V'},
      {num: 3, name: 'IN1', roles: ['control', 'gpio'], activeLow: true, voltage: '3.3V'},
      {num: 4, name: 'IN2', roles: ['control', 'gpio'], activeLow: true, voltage: '3.3V'},
    ],
    libraryHint: 'machine.Pin (built-in)',
    source: 'community',
  },
};

export function buildHardwareGitHubPath(spec: AnyHardwareSpec): string {
  const safeId = spec.id.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'custom-part';
  return spec.kind === 'board' ? `hardware/boards/${safeId}.json` : `hardware/modules/${safeId}.json`;
}

export function isSafeHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeHardwareSpec(input: unknown): AnyHardwareSpec | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Record<string, unknown>;
  const cleanStr = (v: unknown, fb: string, max: number) =>
    typeof v === 'string'
      ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) || fb
      : fb;

  const validKinds = new Set<HardwareKind>([
    'board',
    'rf',
    'rfid',
    'sensor',
    'display',
    'relay',
    'actuator',
    'storage',
    'other',
  ]);
  const kind: HardwareKind = validKinds.has(raw.kind as HardwareKind)
    ? (raw.kind as HardwareKind)
    : 'other';

  const id = cleanStr(raw.id, 'custom-part', 48)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, '') || 'custom-part';

  const validRoles = new Set<PinRole>([
    'power', 'ground', 'gpio', 'adc', 'spi-sck', 'spi-mosi', 'spi-miso', 'spi-cs',
    'i2c-sda', 'i2c-scl', 'uart-tx', 'uart-rx', 'onewire', 'pwm', 'boot', 'reset',
    'control', 'signal', 'nc',
  ]);

  const cleanPins = (arr: unknown): PinSpec[] => {
    if (!Array.isArray(arr)) return [];
    return arr.slice(0, 48).map((p, idx) => {
      const obj = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
      const roles = Array.isArray(obj.roles)
        ? obj.roles.filter((r): r is PinRole => typeof r === 'string' && validRoles.has(r as PinRole))
        : (['gpio'] as PinRole[]);
      return {
        num: Number.isInteger(obj.num) ? Number(obj.num) : idx + 1,
        name: cleanStr(obj.name, `P${idx + 1}`, 24),
        gpio: Number.isInteger(obj.gpio) ? Math.max(0, Math.min(48, Number(obj.gpio))) : null,
        roles: roles.length > 0 ? roles : ['gpio'],
        voltage: cleanStr(obj.voltage, '3.3V', 16),
        strapping: Boolean(obj.strapping),
        inputOnly: Boolean(obj.inputOnly),
        activeLow: Boolean(obj.activeLow),
        adc: typeof obj.adc === 'string' ? cleanStr(obj.adc, '', 20) || undefined : undefined,
        notes: typeof obj.notes === 'string' ? cleanStr(obj.notes, '', 140) || undefined : undefined,
      };
    });
  };

  const dsUrlRaw = cleanStr(raw.datasheetUrl, '', 320);
  const refUrlRaw = cleanStr(raw.referenceUrl ?? raw.pinoutRefUrl, '', 320);
  const datasheetUrl = isSafeHttpUrl(dsUrlRaw) ? dsUrlRaw : '';
  const safeRefUrl = isSafeHttpUrl(refUrlRaw) ? refUrlRaw : datasheetUrl;

  const warnings = Array.isArray(raw.warnings)
    ? raw.warnings.slice(0, 12).map((w) => cleanStr(w, '', 200)).filter(Boolean)
    : [];

  if (kind === 'board') {
    const validChips = new Set<EspChipTarget>([
      'esp32', 'esp32s2', 'esp32s3', 'esp32c3', 'esp32c5', 'esp32c6', 'esp32h2', 'esp32p4',
    ]);
    const chip = validChips.has(raw.chip as EspChipTarget) ? (raw.chip as EspChipTarget) : 'esp32c3';
    const leftPins = cleanPins(raw.leftPins);
    const rightPins = cleanPins(raw.rightPins);
    if (leftPins.length === 0 && rightPins.length === 0) return null;
    const busObj = (v: unknown, fb: Record<string, number>) => {
      const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
      return Object.fromEntries(
        Object.entries(fb).map(([k, d]) => [k, Number.isInteger(o[k]) ? Number(o[k]) : d]),
      );
    };
    const spi = busObj(raw.defaultSpi, {sck: 4, mosi: 6, miso: 5, cs: 7}) as BoardSpec['defaultSpi'];
    const i2c = busObj(raw.defaultI2c, {sda: 8, scl: 9}) as BoardSpec['defaultI2c'];
    const uart = busObj(raw.defaultUart, {tx: 21, rx: 20}) as BoardSpec['defaultUart'];
    return {
      formatVersion: 1,
      kind: 'board',
      id,
      name: cleanStr(raw.name, id, 64),
      shortName: cleanStr(raw.shortName, cleanStr(raw.name, id, 24), 24),
      chip,
      mcuArch: cleanStr(raw.mcuArch, 'ESP32', 48),
      clockMhz: Math.max(10, Math.min(500, Number(raw.clockMhz) || 160)),
      flashMb: Math.max(1, Math.min(64, Number(raw.flashMb) || 4)),
      supplyVoltage: cleanStr(raw.supplyVoltage, '5V USB / 3.3V', 36),
      logicVoltage: '3.3V',
      usbConnector: raw.usbConnector === 'Micro-USB' ? 'Micro-USB' : 'USB-C',
      builtinLedGpio: Number.isInteger(raw.builtinLedGpio) ? Number(raw.builtinLedGpio) : null,
      builtinLedActiveLow: Boolean(raw.builtinLedActiveLow),
      builtinButtonGpio: Number.isInteger(raw.builtinButtonGpio) ? Number(raw.builtinButtonGpio) : null,
      defaultSpi: spi,
      defaultI2c: i2c,
      defaultUart: uart,
      datasheetUrl: datasheetUrl || 'https://www.espressif.com/en/support/documents/technical-documents',
      pinoutRefUrl: safeRefUrl || 'https://docs.espressif.com/',
      description: cleanStr(raw.description, 'Community-contributed ESP32 board definition.', 280),
      warnings,
      leftPins,
      rightPins,
      source: raw.source === 'parsed' ? 'parsed' : 'community',
    };
  }

  const pins = cleanPins(raw.pins);
  if (pins.length === 0) return null;
  const validBuses = new Set<ModuleBus>(['SPI', 'I2C', 'UART', '1-Wire', 'GPIO', 'PWM', 'ADC', 'Mixed']);
  const bus: ModuleBus = validBuses.has(raw.bus as ModuleBus) ? (raw.bus as ModuleBus) : 'GPIO';

  const validDirections = new Set<DataOutputDirection>(['module-to-board', 'board-to-module', 'bidirectional']);
  const validDataTypes = new Set<DataOutputSpec['dataType']>(['float', 'int', 'hex', 'string', 'bool', 'bytes']);
  const dataOutputs: DataOutputSpec[] = Array.isArray(raw.dataOutputs)
    ? raw.dataOutputs
        .slice(0, 12)
        .map((item, idx) => {
          const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
          const key = cleanStr(obj.key, `field_${idx + 1}`, 32).toLowerCase().replace(/[^a-z0-9_]+/g, '_');
          const dataType = validDataTypes.has(obj.dataType as DataOutputSpec['dataType'])
            ? (obj.dataType as DataOutputSpec['dataType'])
            : 'float';
          const direction = validDirections.has(obj.direction as DataOutputDirection)
            ? (obj.direction as DataOutputDirection)
            : 'module-to-board';
          return {
            key: key || `field_${idx + 1}`,
            label: cleanStr(obj.label, key, 40),
            unit: typeof obj.unit === 'string' ? cleanStr(obj.unit, '', 16) || undefined : undefined,
            dataType,
            registerOrFrame:
              typeof obj.registerOrFrame === 'string' ? cleanStr(obj.registerOrFrame, '', 48) || undefined : undefined,
            sampleValue: cleanStr(obj.sampleValue, '0', 40),
            range: typeof obj.range === 'string' ? cleanStr(obj.range, '', 36) || undefined : undefined,
            direction,
            pinName: typeof obj.pinName === 'string' ? cleanStr(obj.pinName, '', 20) || undefined : undefined,
            notes: typeof obj.notes === 'string' ? cleanStr(obj.notes, '', 120) || undefined : undefined,
          };
        })
    : [];

  return {
    formatVersion: 1,
    kind,
    id,
    name: cleanStr(raw.name, id, 64),
    shortName: cleanStr(raw.shortName, cleanStr(raw.name, id, 24), 24),
    chipset: cleanStr(raw.chipset, id.toUpperCase(), 48),
    operatingVoltage: cleanStr(raw.operatingVoltage, '3.3V', 36),
    logicVoltage: cleanStr(raw.logicVoltage, '3.3V', 24),
    requiresFiveVoltSupply: Boolean(raw.requiresFiveVoltSupply),
    fiveVoltTolerant: Boolean(raw.fiveVoltTolerant),
    bus,
    i2cAddresses: Array.isArray(raw.i2cAddresses)
      ? raw.i2cAddresses.filter((a): a is string => typeof a === 'string' && /^0x[0-9a-f]{2}$/i.test(a)).slice(0, 8)
      : undefined,
    currentMa: typeof raw.currentMa === 'string' ? cleanStr(raw.currentMa, '', 32) || undefined : undefined,
    datasheetUrl,
    referenceUrl: safeRefUrl,
    description: cleanStr(raw.description, 'Community hardware module extracted from datasheet.', 280),
    warnings,
    pins,
    dataOutputs: dataOutputs.length > 0 ? dataOutputs : undefined,
    libraryHint: typeof raw.libraryHint === 'string' ? cleanStr(raw.libraryHint, '', 80) || undefined : undefined,
    source: raw.source === 'parsed' ? 'parsed' : 'community',
  };
}
