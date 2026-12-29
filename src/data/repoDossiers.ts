import type {RepoDossier} from '../types/firmware';

/**
 * Hand-authored, plain-English documentation for every built-in repository.
 * Every entry explicitly covers BOTH what the firmware actually does AND what it
 * is NOT (common misconceptions, hardware limits, and non-goals).
 */
export const REPO_DOSSIERS: Record<string, RepoDossier> = {
  'space-observatory': {
    plainSummary:
      'Turns a cheap $6 ESP32-C6 or ESP32-S3 into a receive-only software-defined radio (SDR) listener. It captures raw radio energy from the ESP32 ADC so you can spot overhead satellite carriers (Starlink Direct-to-Cell, SiriusXM) and nearby LTE/5G cell tower signals without buying an expensive SDR dongle or satellite dish.',
    oneLineNot:
      'Not satellite internet — it is strictly receive-only and cannot connect to Starlink or send any data.',
    isList: [
      'A bare-metal, receive-only RF signal detector that reads raw I/Q samples from the ESP32 radio front-end.',
      'Capable of detecting strong overhead carriers such as Starlink D2C downlinks, SiriusXM, and local cellular tower bands.',
      'Designed to stream telemetry to a companion desktop/browser sky viewer so you can watch signal passes in real time.',
      'Hardened with a TXAUDIT RX-only design so the radio does not intentionally transmit packets.',
    ],
    isNotList: [
      'Not free Starlink internet or a satellite modem — you cannot browse the web, send texts, or bypass a carrier plan.',
      'Not a full general-purpose SDR like HackRF, RTL-SDR, or USRP — bandwidth, dynamic range, and tuning range are tightly limited by ESP32 silicon.',
      'Not a satellite image decoder (NOAA APT / Meteor weather photos) out of the box.',
      'Not a transmitter or jammer — it has no transmit path for satellite or cellular frequencies.',
      'Not a GPS receiver for high-precision outdoor navigation.',
    ],
    howItWorks: [
      {
        title: 'Flash the RX-only merged binary',
        detail:
          'Write the merged image to offset 0x0 on a Seeed XIAO ESP32-C6 (recommended) or ESP32-S3 over USB-C.',
      },
      {
        title: 'Attach a 2.4 GHz U.FL antenna near a window',
        detail:
          'Stick the external antenna flat against glass facing open sky; PCB trace antennas inside a metal desk case severely cut SNR.',
      },
      {
        title: 'Open the sky monitor & track passes',
        detail:
          'Connect over USB/serial to the companion viewer to inspect signal spikes, carrier presence, and pass timing.',
      },
    ],
    bestFor: [
      'Radio hobbyists curious about squeezing SDR experiments out of a $6 microcontroller.',
      'Developers learning raw I/Q sampling and low-level ESP32 radio internals.',
      'Indoor window-mounted demo rigs showing real-time orbital pass telemetry.',
    ],
    skipIf: [
      'You want to connect to Starlink Wi-Fi or get off-grid satellite messaging (buy a Starlink terminal or Garmin inReach instead).',
      'You want wide-spectrum tuning across HF/VHF/UHF (buy a $30 RTL-SDR dongle).',
      'You want a standalone battery-powered gadget with buttons and a built-in screen.',
    ],
    needsExtraHardware:
      'Bare XIAO ESP32-C6 works, but a snap-on 2.4 GHz U.FL sticker antenna is practically mandatory to pick up usable overhead signals.',
    alternatives: [
      {
        repoId: 'signalsweep',
        reason: 'Want to detect nearby drones, trackers, and surveillance transmitters instead of satellites?',
      },
      {
        repoId: 'ruview',
        reason: 'Want to use Wi-Fi radio waves to sense human movement inside a room?',
      },
    ],
  },

  signalsweep: {
    plainSummary:
      'A passive, pocket-sized counter-surveillance scanner that quietly listens for wireless transmitters around you. It watches Wi-Fi (2.4 GHz + 5 GHz on ESP32-C5) and BLE for FAA Remote ID drones, Bluetooth tracker spam (like AirTags), and suspicious camera/sensor signatures, then alerts you with beeps or LEDs.',
    oneLineNot:
      'Not a drone jammer or Wi-Fi hacker — it only listens passively and never transmits or attacks devices.',
    isList: [
      'A passive receiver that sniffs ASTM F3411 Drone Remote ID broadcasts over Wi-Fi and Bluetooth.',
      'A proximity alert tool ("Hunt Mode") using buzzer chirps and an optional LED bar that intensify as you walk closer to a signal.',
      'An AirTag / BLE tracker flood and surveillance camera signature detector.',
      'A headless field node that can log hits to a MicroSD card without needing a phone or laptop attached.',
    ],
    isNotList: [
      'Not a drone jammer, hijacker, or deauther — it never jams, blocks, or takes control of drones or cameras.',
      'Not guaranteed to detect every drone — drones that do not broadcast Remote ID (older, custom FPV, or analog-only) will not appear.',
      'Not a hidden-camera lens finder or RF bug detector for cellular (4G/5G), analog FM, or wired pinhole cameras.',
      'Not a replacement for a full wireless audit suite with interactive screen menus and packet injection.',
      'Not a guarantee that an area is "bug-free" — silent or low-power devices outside Wi-Fi/BLE bands are invisible to it.',
    ],
    howItWorks: [
      {
        title: 'Choose C5 for dual-band or S3 for 2.4 GHz',
        detail:
          'XIAO ESP32-C5 unlocks both 2.4 GHz and 5 GHz Wi-Fi sweeping so you do not miss 5 GHz Remote ID drones.',
      },
      {
        title: 'Optionally wire a buzzer, LED bar, and SD card',
        detail:
          'Since SignalSweep is headless, the passive piezo buzzer and WS2812 LED bar give you instant pocket feedback.',
      },
      {
        title: 'Walk the perimeter & switch to Hunt Mode',
        detail:
          'Listen for chirp cadence changes to triangulate active broadcasters while reviewing logs on MicroSD later.',
      },
    ],
    bestFor: [
      'Security-minded travelers, event staff, or drone operators checking local Remote ID airspace.',
      'People who want a tiny, always-on passive alert badge with zero screen clutter.',
      'Builders who want a simple ESP32-C5 dual-band project.',
    ],
    skipIf: [
      'You want an interactive screen, menus, IR remote, and active testing tools (flash Bruce instead).',
      'You need to save raw Wireshark .pcap captures for deep packet forensics (flash ESP32 Marauder instead).',
      'You expect to detect non-Wi-Fi/BLE bugs or analog hidden cameras.',
    ],
    needsExtraHardware:
      'Runs headless on a bare board, but you will really want a passive piezo buzzer and/or WS2812 8-LED bar to hear or see alerts in the field. MicroSD module is optional for logging.',
    alternatives: [
      {
        repoId: 'marauder',
        reason: 'Need full PCAP packet capture, Wireshark exports, and Flipper Zero integration?',
      },
      {
        repoId: 'bruce',
        reason: 'Want a handheld multi-tool with a screen, IR remote, NFC, and Sub-GHz replay?',
      },
    ],
    legalOrSafetyNote:
      'SignalSweep is strictly passive receive-only, making it much safer legally than active transmit tools. Still follow local privacy and airspace regulations when logging wireless identifiers.',
  },

  bruce: {
    plainSummary:
      'An all-in-one handheld security and hardware tinkering multi-tool firmware for ESP32 devices with screens (Cardputer, M5StickC Plus2, LilyGO T-Embed, CYD). Think of it as a DIY Flipper-style menu interface that packs Wi-Fi testing, BLE tools, infrared universal remote, Sub-GHz RF, NFC/RFID, and BadUSB scripts into one firmware.',
    oneLineNot:
      'Not a magical skeleton key or plug-and-play Flipper Zero clone — extra RF/NFC modules are required on most boards.',
    isList: [
      'A rich, screen-driven multi-tool firmware with built-in menus, SD card file browser, and JavaScript/scriptable automation.',
      'An infrared (IR) remote cloner and sender on boards with an IR LED (like Cardputer and M5StickC).',
      'A Wi-Fi & BLE security testing toolkit for authorized lab networks, plus BadUSB HID scripting on USB-OTG chips.',
      'A host firmware for external CC1101 Sub-GHz radios and PN532 NFC/RFID boards (already built into LilyGO T-Embed CC1101).',
    ],
    isNotList: [
      'Not a full Flipper Zero replacement out of the box — a bare ESP32 has NO Sub-GHz radio, NO NFC/RFID antenna, and NO 125 kHz LF reader unless you buy and wire them.',
      'Not able to crack modern WPA2/WPA3 Wi-Fi passwords instantly or bypass banking/chip-and-PIN NFC security.',
      'Not a dedicated passive drone/Remote ID scanner like SignalSweep.',
      'Not ideal for headless tiny boards without a display or buttons — Bruce is built around a physical UI.',
      'Not meant for targeting networks, devices, or buildings you do not own or have written permission to test.',
    ],
    howItWorks: [
      {
        title: 'Pick the exact board image',
        detail:
          'Bruce builds are hardware-specific (Cardputer, T-Embed CC1101, M5StickC Plus2, CYD). Flashing the wrong board build gives a blank screen or dead buttons.',
      },
      {
        title: 'Add optional RF/NFC hardware if your board lacks it',
        detail:
          'Wire a 3.3V CC1101 for Sub-GHz (315/433/868/915 MHz) or a PN532 set to I2C mode for 13.56 MHz NFC tags.',
      },
      {
        title: 'Load scripts & captures on MicroSD',
        detail:
          'Navigate modules directly from the onboard keyboard, encoder, or touchscreen to run authorized tests and IR remotes.',
      },
    ],
    bestFor: [
      'Owners of M5Stack Cardputer, M5StickC Plus2, LilyGO T-Embed CC1101, or Cheap Yellow Display (CYD).',
      'Tinkerers who want one firmware that does IR remotes, RF lab experiments, NFC tag reading, and BadUSB.',
      'Security students practicing on their own lab equipment.',
    ],
    skipIf: [
      'You only have a bare headless ESP32 DevKit with no screen or buttons.',
      'You specifically want Wireshark PCAP exports and Flipper Zero Wi-Fi Devboard compatibility (use Marauder).',
      'You want passive counter-surveillance alerts without touching menus (use SignalSweep).',
    ],
    needsExtraHardware:
      'Needs a supported display/input board (Cardputer, T-Embed, StickC Plus2, or CYD). For Sub-GHz and NFC features on boards other than T-Embed CC1101, you must buy and wire external 3.3V CC1101 and PN532 modules.',
    alternatives: [
      {
        repoId: 'marauder',
        reason: 'Focused purely on Wi-Fi/BLE packet capture, wardriving, and Flipper Devboard serial CLI?',
      },
      {
        repoId: 'signalsweep',
        reason: 'Want a quiet passive drone & tracker detector instead of an offensive multi-tool?',
      },
    ],
    legalOrSafetyNote:
      'Use Bruce strictly on hardware, networks, and RF devices you own or have explicit written permission to test. Active deauth, jamming, BLE spam, and unauthorized replay are illegal in most jurisdictions.',
  },

  aiocgate: {
    plainSummary:
      'Turns an ESP32-S3 into a tiny, low-power gateway between a handheld ham radio (via an All-In-One Cable / AIOC) and the internet-based APRS-IS network. It decodes 1200-baud AX.25 radio packets from the air, uploads them to APRS maps over Wi-Fi, and gives you a web dashboard with live audio levels and KISS TCP.',
    oneLineNot:
      'Not a walkie-talkie or standalone radio — you still need an amateur radio license, an FM radio, and an AIOC cable.',
    isList: [
      'A standalone, headless 1200-baud AX.25 APRS iGate and digipeater controller running on ESP32-S3.',
      'A KISS TCP bridge so apps like APRSdroid or PinPoint can share your radio over Wi-Fi.',
      'A built-in web UI with live station map, packet logs, audio input/output level meters, and signed OTA updates.',
      'A low-power replacement for running a full Raspberry Pi + Direwolf setup just to gate APRS packets.',
    ],
    isNotList: [
      'Not a radio transceiver itself — the ESP32 cannot tune VHF/UHF ham bands (like 144.390 MHz) without an external FM radio.',
      'Not usable without an AIOC (All-In-One Cable) USB audio/PTT interface plugged into the S3 native OTG port.',
      'Not voice-over-IP, DMR, D-Star, or encrypted messaging (ham radio APRS is unencrypted 1200-baud packet data).',
      'Not LoRa / Meshtastic — it does not talk to SX1262 LoRa nodes or off-grid 915/868 MHz mesh devices.',
      'Not legal to transmit on ham bands without a valid amateur radio license and your callsign configured.',
    ],
    howItWorks: [
      {
        title: 'Flash via the UART USB-C port',
        detail:
          'Write the merged image to your ESP32-S3 DevKitC-1 using the UART/COM port so the native USB-OTG port stays free.',
      },
      {
        title: 'Move the AIOC cable to the native OTG port',
        detail:
          'Connect the AIOC USB-C audio/PTT interface to the ESP32-S3 native USB port and plug the radio side into your handheld transceiver.',
      },
      {
        title: 'Configure callsign, passcode & audio gain',
        detail:
          'Connect to the web dashboard over Wi-Fi, enter your APRS-IS credentials, and tune audio levels using the live meter.',
      },
    ],
    bestFor: [
      'Licensed amateur radio operators who want a tiny, cheap, low-wattage APRS iGate.',
      'Portable field kits replacing a bulky Raspberry Pi + soundcard dongle.',
      'Hams who already own a Baofeng/Kenwood-pinout handheld and an AIOC cable.',
    ],
    skipIf: [
      'You do not have a ham radio license or an external VHF/UHF radio.',
      'You want license-free off-grid text messaging over LoRa (use Meshtastic instead).',
      'You do not own (or plan to buy) an AIOC USB audio/PTT cable.',
    ],
    needsExtraHardware:
      'Requires an ESP32-S3 board with accessible USB-OTG host pins, an AIOC USB-C cable, and an external FM handheld/mobile radio tuned to your regional APRS frequency.',
    alternatives: [
      {
        repoId: 'meshtastic',
        reason: 'Want license-free, encrypted off-grid text messaging without a ham radio or AIOC cable?',
      },
    ],
    legalOrSafetyNote:
      'Receive-only iGating is open to anyone, but transmitting packets (digipeating / TX iGate) requires a valid amateur radio license and your assigned callsign.',
  },

  xiaozhi: {
    plainSummary:
      'Turns an ESP32-S3 (with mic, speaker, and optional screen) into a real-time conversational AI voice desk companion. You speak to it, it wakes on a keyword, streams your audio over Wi-Fi/4G to a cloud LLM backend, speaks back naturally, shows animated emoji faces on an OLED/LCD, and can trigger smart-home/device actions via MCP.',
    oneLineNot:
      'Not an offline local LLM — the ESP32 only handles audio/screen I/O; AI thinking happens on a cloud server over internet.',
    isList: [
      'A real-time streaming voice assistant client with wake-word detection, barge-in audio, and animated OLED/LCD expressions.',
      'Compatible with MCP (Model Context Protocol) tool calls so the voice assistant can toggle lights, servos, or connected devices.',
      'Supported across popular breadboard kits (INMP441 mic + MAX98357A speaker + SSD1306) and commercial S3 voice boxes.',
      'A bridge to cloud speech-to-text, LLM, and text-to-speech services configured on the XiaoZhi server.',
    ],
    isNotList: [
      'Not an offline AI model running on the chip — an ESP32 has only megabytes of RAM and cannot run an LLM locally without internet.',
      'Not zero-hardware plug-and-play on a bare DevKit — you need an I2S microphone, I2S amplifier, and speaker (unless buying an all-in-one board).',
      'Not a private air-gapped voice recorder — your audio streams to the configured cloud backend during conversations.',
      'Not a radio/RF scanner or security testing firmware.',
      'Not guaranteed to work completely free forever if you exceed third-party LLM/API quotas or run your own backend.',
    ],
    howItWorks: [
      {
        title: 'Wire mic, amp/speaker, and optional OLED',
        detail:
          'Keep the INMP441 mic (I2S input) and MAX98357A amp (I2S output) on their separate GPIO clocks; never connect speaker (-) to GND.',
      },
      {
        title: 'Flash the matching board binary at 0x0',
        detail:
          'Pick the pre-compiled merged binary matching your exact pinout (e.g., bread-compact-wifi-s3) or build a custom pin map.',
      },
      {
        title: 'Pair Wi-Fi & link your backend account',
        detail:
          'On first boot, join the setup AP, enter Wi-Fi credentials, and register the displayed verification code with the XiaoZhi/MCP server.',
      },
    ],
    bestFor: [
      'Makers building a cute desk AI companion, talking robot, or smart-home voice box.',
      'Developers experimenting with MCP tool-calling from real hardware sensors and actuators.',
      'Anyone wanting low-latency voice chat on inexpensive ESP32-S3 hardware.',
    ],
    skipIf: [
      'You need 100% offline speech recognition and AI with zero internet connection.',
      'You only have a bare ESP32 with no microphone or speaker and do not want to wire parts.',
      'You want an RF, LoRa, or security tool.',
    ],
    needsExtraHardware:
      'A bare DevKit will boot but stay mute. You need an INMP441 digital I2S mic, a MAX98357A I2S amp + 8Ω 3W speaker, and optionally an SSD1306 I2C OLED (or an all-in-one S3 voice board).',
    alternatives: [
      {
        repoId: 'custom',
        reason: 'Have a custom board pinout or your own compiled ESPHome/XiaoZhi binary to flash?',
      },
    ],
  },

  meshtastic: {
    plainSummary:
      'Off-grid, encrypted text messaging and GPS location sharing over long-range LoRa radio — zero cell towers, zero Wi-Fi, zero monthly subscription. Phones pair via Bluetooth to a LoRa-equipped ESP32 board (like Heltec V3, LilyGO T-Deck, or T-Beam), and nodes automatically hop/relay messages across miles of terrain.',
    oneLineNot:
      'Not voice calls, photos, or internet — LoRa is ultra-low-bandwidth text, GPS pins, and tiny telemetry packets only.',
    isList: [
      'A decentralized, AES-256 encrypted text chat and GPS location mesh using unlicensed ISM LoRa bands (e.g., 915 MHz US, 868 MHz EU).',
      'A multi-hop relay network where hilltop/solar nodes automatically extend range between handheld devices.',
      'A companion to the free iOS/Android Meshtastic app over BLE (or standalone on keyboard devices like T-Deck).',
      'A lightweight telemetry platform for battery voltage, environment sensors, and emergency check-ins.',
    ],
    isNotList: [
      'Not a replacement for cell service, WhatsApp, voice calling, video, or photo sharing — bandwidth is tiny (bytes per second).',
      'Not functional on a bare standard ESP32 DevKit — it requires an external or onboard LoRa radio chip (like SX1262 or SX1276).',
      'Not global instant reach on its own — distance depends heavily on line-of-sight and nearby community mesh nodes.',
      'Not safe to power up without an antenna — transmitting without the proper 868/915 MHz LoRa antenna can fry the radio amplifier.',
      'Not compatible with ham APRS (AIOCGate) — Meshtastic uses LoRa spread spectrum, not 1200-baud FM AX.25.',
    ],
    howItWorks: [
      {
        title: 'Screw on the LoRa antenna FIRST',
        detail:
          'Never connect USB power to a Heltec, T-Beam, or T-Deck before verifying the right regional antenna is attached.',
      },
      {
        title: 'Flash the exact board build',
        detail:
          'Check "Erase Flash" only for fresh installs. Leave it unchecked during upgrades to preserve your node keys and channels.',
      },
      {
        title: 'Set your region & pair your phone',
        detail:
          'Open the Meshtastic app, pair over Bluetooth, and select your legal region (US, EU_868, etc.) before sending messages.',
      },
    ],
    bestFor: [
      'Hikers, campers, festival groups, and backcountry teams traveling outside cell coverage.',
      'Emergency preparedness kits and community rooftop/solar relay builders.',
      'Anyone who wants encrypted license-free text messaging over radio.',
    ],
    skipIf: [
      'You only own a regular Wi-Fi-only ESP32 DevKit with no LoRa radio chip.',
      'You expect voice calls, images, web browsing, or guaranteed cross-country delivery.',
      'You want to connect directly into the amateur radio APRS-IS network (use AIOCGate instead).',
    ],
    needsExtraHardware:
      'Requires a LoRa-equipped ESP32 board (Heltec WiFi LoRa 32 V3, LilyGO T-Deck, or T-Beam) plus a properly tuned 868/915 MHz antenna attached before boot.',
    alternatives: [
      {
        repoId: 'aiocgate',
        reason: 'Are you a licensed ham wanting to bridge an FM radio into the global APRS-IS network?',
      },
    ],
    legalOrSafetyNote:
      'Always configure your exact legal regional LoRa band (e.g., US 915 MHz, EU 868 MHz) and keep the antenna attached to avoid damaging the SX1262 transmit amplifier.',
  },

  marauder: {
    plainSummary:
      'The classic ESP32 Wi-Fi and Bluetooth auditing firmware by justcallmekoko. Built to run standalone on small ESP32 boards or as the serial command backend for a Flipper Zero Wi-Fi Devboard, it inspects Wi-Fi management frames, tracks nearby beacons/probes, logs wardriving GPS hits, monitors BLE spam, and saves standard PCAP files to MicroSD for Wireshark.',
    oneLineNot:
      'Not a beginner-friendly polished consumer app or password cracker — it is a focused CLI/packet-audit tool for authorized testing.',
    isList: [
      'A 2.4 GHz Wi-Fi and BLE packet sniffer that writes standard .pcap files to a MicroSD card for analysis in Wireshark.',
      'The go-to firmware for Flipper Zero Wi-Fi Devboards (ESP32-S2) controlled over serial/UART.',
      'A field auditing tool for beacon analysis, probe request inspection, BLE spam monitoring, and GPS wardriving.',
      'Scriptable over plain serial CLI commands at 115200 baud from a PC, phone, or Flipper Zero.',
    ],
    isNotList: [
      'Not a Sub-GHz (315/433/915 MHz), infrared (IR), or NFC/RFID tool — it only touches Wi-Fi and Bluetooth (no BLE on ESP32-S2).',
      'Not dual-band 5 GHz Wi-Fi on classic ESP32/S2/S3 chips — hardware limits capture to 2.4 GHz.',
      'Not an instant Wi-Fi password breaker — capturing frames or handshakes does not decrypt WPA2/WPA3 on the ESP32.',
      'Not a passive counter-surveillance siren like SignalSweep — it expects you to drive commands or read serial/screen output.',
      'Not for attacking networks you do not own — active frame tests are strictly for authorized security research.',
    ],
    howItWorks: [
      {
        title: 'Match the chip and flash offset',
        detail:
          'Flipper Devboard (ESP32-S2) and WROOM builds commonly flash at 0x10000 for app updates or 0x0 for merged images.',
      },
      {
        title: 'Note S2 hardware limits',
        detail:
          'The standard Flipper Wi-Fi Devboard uses ESP32-S2, which has Wi-Fi only and NO Bluetooth radio.',
      },
      {
        title: 'Attach MicroSD & control via serial or Flipper',
        detail:
          'Save .pcap captures onto FAT32 MicroSD so you can inspect real 802.11 frames later in Wireshark.',
      },
    ],
    bestFor: [
      'Flipper Zero owners flashing their official Wi-Fi Devboard (ESP32-S2).',
      'Network engineers and students studying raw 802.11 frames and Wireshark PCAPs.',
      'Wardriving rigs pairing an ESP32-S3 with MicroSD and GPS.',
    ],
    skipIf: [
      'You want IR remotes, Sub-GHz RF replay, NFC tools, and a richer standalone menu UI (flash Bruce instead).',
      'You only need a quiet pocket alert for drones and trackers (flash SignalSweep instead).',
      'You need 5 GHz Wi-Fi auditing (requires a dedicated Linux monitor-mode USB Wi-Fi adapter).',
    ],
    needsExtraHardware:
      'Runs over serial CLI on a bare board, but you need a MicroSD card slot to save PCAP files (plus optional GPS for wardriving). Control via USB serial or a Flipper Zero.',
    alternatives: [
      {
        repoId: 'bruce',
        reason: 'Want IR, NFC, Sub-GHz CC1101, BadUSB, and full standalone menus in one firmware?',
      },
      {
        repoId: 'signalsweep',
        reason: 'Prefer a headless, strictly passive Remote ID drone & AirTag alert scanner?',
      },
    ],
    legalOrSafetyNote:
      'Only audit Wi-Fi networks and Bluetooth devices you own or have written authorization to test. Active deauthentication and spoofing frames violate telecom laws in most countries.',
  },

  ruview: {
    plainSummary:
      'Experimental Wi-Fi sensing firmware that turns standard ESP32-S3/C6 boards into camera-free presence, breathing, and rough human pose ("DensePose") sensors. Instead of recording video, the boards extract Wi-Fi Channel State Information (CSI) — tiny ripples in how radio waves bounce off a moving body — and stream those raw numbers over UDP to your host computer.',
    oneLineNot:
      'Not a camera, not standalone, and not magic X-ray vision — the ESP32 only streams raw Wi-Fi numbers; a host PC does the AI inference.',
    isList: [
      'A low-level Wi-Fi CSI packet collector that captures raw subcarrier amplitude and phase fluctuations over 2.4 GHz.',
      'A privacy-friendly, camera-free room sensing pipeline when paired with the RuView host software.',
      'A multi-node transmitter/receiver setup (1–3 ESP32-S3/C6 nodes placed around a room) streaming UDP telemetry.',
      'An open-source research platform for presence detection, breathing-rate estimation, and experimental pose tracking.',
    ],
    isNotList: [
      'Not standalone — flashing the ESP32 alone does NOT show a skeleton or web UI on your phone; you MUST run the host RuView software on a PC/server.',
      'Not a security camera or "see-through-walls movie radar" — CSI estimates coarse motion/pose and needs calibration per room.',
      'Not a simple single-file flash on v2 builds — uses a 4-segment split IDF layout (0x0, 0x8000, 0xf000, 0x20000).',
      'Not interchangeable between S3 and C6 — never mix ESP32-S3 and ESP32-C6 partition/app binaries.',
      'Not a general-purpose Wi-Fi router, repeater, or RF hacker.',
    ],
    howItWorks: [
      {
        title: 'Flash the 4 split IDF segments carefully',
        detail:
          'Load bootloader (0x0), partition table (0x8000), ota_data_initial (0xf000), and esp32-csi-node (0x20000) matching your exact chip (S3 or C6).',
      },
      {
        title: 'Provision Wi-Fi, host IP & node ID',
        detail:
          'Configure the node over serial USB so it joins your 2.4 GHz Wi-Fi and streams UDP CSI packets to your computer.',
      },
      {
        title: 'Place nodes & run the RuView host pipeline',
        detail:
          'Position nodes upright at least 1.5 m from the router, run the host inference server on your PC, and calibrate the empty room.',
      },
    ],
    bestFor: [
      'Researchers and makers exploring camera-free presence, fall, or breathing-rate sensing.',
      'Developers experimenting with RF multipath physics and ML pipelines on commodity ESP32-S3 hardware.',
    ],
    skipIf: [
      'You expect a plug-and-play consumer gadget with no PC server setup.',
      'You want reliable, high-accuracy person detection out of the box (a mmWave sensor or camera is far more accurate).',
      'You only have a single classic ESP32 (use S3 or C6).',
    ],
    needsExtraHardware:
      'Requires 1–3 ESP32-S3 (recommended) or ESP32-C6 boards powered over USB, a nearby 2.4 GHz Wi-Fi access point, and a host computer running the RuView receiver/inference stack. External U.FL antennas improve SNR.',
    alternatives: [
      {
        repoId: 'space-observatory',
        reason: 'Prefer a single-node receive-only RF experiment focused on satellites and cellular signals?',
      },
      {
        repoId: 'signalsweep',
        reason: 'Want to detect nearby drones and Bluetooth trackers instead of room motion?',
      },
    ],
  },

  custom: {
    plainSummary:
      'A blank universal Web Serial flasher for your own compiled ESP32 firmware. Drop in one merged .bin file (usually at 0x0) or multiple split ESP-IDF segments (bootloader, partition table, OTA data, app), pick your baud rate, optionally erase flash, and write straight from Chrome or Edge without installing Python or esptool.',
    oneLineNot:
      'Not a firmware library or compiler — it does NOT build source code or supply firmware files for you.',
    isList: [
      'A browser-based esptool replacement supporting ESP32, S2, S3, C3, C5, C6, H2, and P4 over Web Serial.',
      'A multi-segment uploader where you can set custom 4 KB-aligned hex offsets (0x0, 0x1000, 0x8000, 0x10000, 0x20000).',
      'A safe chip detector, full SPI flash eraser, and live serial flash progress console.',
      'A handy reference for odd programming workflows like AI-Thinker ESP32-CAM v1 with an external FTDI adapter.',
    ],
    isNotList: [
      'Not a code compiler or Arduino/PlatformIO IDE — you must already have compiled .bin files ready on disk.',
      'Not able to tell you if a random .bin matches your board pinout — flashing wrong offsets or wrong chip binaries will boot-loop until reflashed.',
      'Not usable in Safari or Firefox without Web Serial support — requires desktop Chrome, Edge, or Brave over HTTPS.',
      'Not a JTAG step-by-step debugger for inspecting variables or breakpoints.',
    ],
    howItWorks: [
      {
        title: 'Connect your ESP32 (or FTDI adapter)',
        detail:
          'Use a real data-capable USB cable. For boards without onboard USB (like ESP32-CAM v1), wire TX→U0R, RX→U0T, 5V, GND, and bridge IO0 to GND.',
      },
      {
        title: 'Add your .bin segment(s) & verify offsets',
        detail:
          'Merged factory images almost always start at 0x0. Split ESP-IDF builds typically use 0x1000 (0x0 on S3/C6), 0x8000, and 0x10000.',
      },
      {
        title: 'Flash, verify MD5 & reset',
        detail:
          'Run Erase Flash if switching firmware families, write the image, and remove any IO0–GND jumper before hitting RST.',
      },
    ],
    bestFor: [
      'Developers flashing local PlatformIO, Arduino IDE, or ESP-IDF builds in a clean browser UI.',
      'Makers flashing community projects not yet listed in the ESPDeck catalog (like WLED, ESPHome, or Tasmota).',
      'Recovering or wiping bricked boards with a full chip erase.',
    ],
    skipIf: [
      'You are looking for ready-to-flash curated firmware — browse the Network catalog instead.',
      'You want to compile C++/MicroPython code from GitHub source.',
    ],
    needsExtraHardware:
      'Any ESP32-family dev board with a USB data cable. Bare modules without a USB bridge (like ESP32-CAM v1) need an external FTDI USB-to-Serial programmer.',
    alternatives: [
      {
        repoId: 'bruce',
        reason: 'Looking for a popular pre-built multi-tool firmware ready to flash right now?',
      },
      {
        repoId: 'meshtastic',
        reason: 'Looking for a ready-made off-grid LoRa mesh firmware with one-click release loading?',
      },
    ],
  },
};
