// SPDX-License-Identifier: Apache-2.0
// Real Three.js 3D ESP32 board & virtual modules view for ESPHub.
// LEDs, wire pulses, and OLED readouts are driven by live state emitted from
// the running espressif/esp-emulator WASM core.

import {useEffect, useRef, useState} from 'react';
import * as THREE from 'three';
import type {EspChipTarget} from '../utils/espEmuBridge';

export interface Esp32Board3DProps {
  chip: EspChipTarget;
  status: 'idle' | 'running' | 'stopped' | 'faulted';
  /** Live GPIO output levels read from the running WASM emulator (pin -> high/low) */
  gpioOutputs: Record<number, boolean>;
  /** Incremented whenever real UART bytes arrive from the firmware */
  uartPulseTick: number;
  /** Incremented whenever a real HTTP/TCP exchange completes on a bound port */
  httpPulseTick: number;
  /** Currently bound guest port (e.g. 80) */
  activePort: number | null;
  /** Real emulated time in microseconds from emu.emulated_us() */
  emulatedUs: number;
  /** Callback when the user presses a virtual input pin (e.g. GPIO0 BOOT) */
  onDriveGpioInput?: (pin: number, high: boolean) => void;
}

interface WirePacket {
  mesh: THREE.Mesh;
  curve: THREE.QuadraticBezierCurve3;
  t: number;
  active: boolean;
  channel: 'uart' | 'http' | 'gpio';
}

export function Esp32Board3D({
  chip,
  status,
  gpioOutputs,
  uartPulseTick,
  httpPulseTick,
  activePort,
  emulatedUs,
  onDriveGpioInput,
}: Esp32Board3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [autoRotate, setAutoRotate] = useState(true);
  const autoRotateRef = useRef(true);
  const stateRef = useRef({chip, status, gpioOutputs, activePort, emulatedUs});
  const prevGpioRef = useRef<Record<number, boolean>>({});
  const packetsRef = useRef<WirePacket[]>([]);
  const oledRef = useRef<{ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture} | null>(null);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  useEffect(() => {
    const prevGpio = prevGpioRef.current;
    const changed = Object.keys(gpioOutputs).some((key) => {
      const pin = Number(key);
      return Boolean(gpioOutputs[pin]) !== Boolean(prevGpio[pin]);
    });
    if (changed) {
      packetsRef.current.forEach((packet) => {
        if (packet.channel === 'gpio') {
          packet.active = true;
          packet.t = 0;
        }
      });
    }
    prevGpioRef.current = gpioOutputs;

    stateRef.current = {chip, status, gpioOutputs, activePort, emulatedUs};
    // Redraw OLED canvas strictly from live WASM telemetry
    const oled = oledRef.current;
    if (oled) {
      const {ctx, tex} = oled;
      ctx.fillStyle = '#020a0d';
      ctx.fillRect(0, 0, 256, 128);
      ctx.strokeStyle = status === 'running' ? '#28e5f5' : '#1f6a74';
      ctx.lineWidth = 3;
      ctx.strokeRect(3, 3, 250, 122);
      ctx.fillStyle = '#8df4ff';
      ctx.font = 'bold 18px monospace';
      ctx.fillText(chip.toUpperCase() + ' [WASM]', 14, 28);
      ctx.fillStyle =
        status === 'running' ? '#6fd08c' : status === 'faulted' ? '#ff6a67' : '#7adbe6';
      ctx.font = '14px monospace';
      ctx.fillText(`STATE: ${status.toUpperCase()}`, 14, 54);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(`PORT: ${activePort ? ':' + activePort : 'NONE'}`, 14, 78);
      ctx.fillStyle = '#7adbe6';
      ctx.fillText(`EMU: ${(emulatedUs / 1_000_000).toFixed(2)}s`, 14, 104);
      tex.needsUpdate = true;
    }
  }, [chip, status, gpioOutputs, activePort, emulatedUs]);

  // Pulse real UART wire when real UART bytes arrive
  useEffect(() => {
    if (uartPulseTick === 0) return;
    packetsRef.current.forEach((packet) => {
      if (packet.channel === 'uart') {
        packet.active = true;
        packet.t = 0;
      }
    });
  }, [uartPulseTick]);

  // Pulse real HTTP/Wi-Fi wire when real net_tcp_connect traffic completes
  useEffect(() => {
    if (httpPulseTick === 0) return;
    packetsRef.current.forEach((packet) => {
      if (packet.channel === 'http') {
        packet.active = true;
        packet.t = 0;
      }
    });
  }, [httpPulseTick]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 520;
    const height = container.clientHeight || 224;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x020a0d);

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    camera.position.set(0, 6.1, 11.8);
    camera.lookAt(0, 0, 0);

    const renderer = new THREE.WebGLRenderer({antialias: true});
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    scene.add(new THREE.AmbientLight(0x94a3b8, 0.9));
    const keyLight = new THREE.DirectionalLight(0xe0f2fe, 1.15);
    keyLight.position.set(5, 8, 6);
    scene.add(keyLight);

    const grid = new THREE.GridHelper(18, 24, 0x147a87, 0x08222a);
    grid.position.y = -0.55;
    scene.add(grid);

    const boardGroup = new THREE.Group();
    scene.add(boardGroup);

    // Main ESP32 PCB
    const pcb = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 0.14, 4.1),
      new THREE.MeshStandardMaterial({color: 0x06181e, roughness: 0.45, metalness: 0.2}),
    );
    boardGroup.add(pcb);

    const shieldMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.25,
      metalness: 0.85,
    });
    const shield = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.24, 1.55), shieldMat);
    shield.position.set(0, 0.18, -0.55);
    boardGroup.add(shield);

    const usb = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.22, 0.55), shieldMat);
    usb.position.set(0, 0.15, 1.9);
    boardGroup.add(usb);

    // GPIO2 LED (driven by real gpioOutputs[2])
    const led2Mat = new THREE.MeshStandardMaterial({
      color: 0x28e5f5,
      emissive: 0x28e5f5,
      emissiveIntensity: 0.05,
    });
    const led2Mesh = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 14), led2Mat);
    led2Mesh.position.set(0.65, 0.14, 1.25);
    boardGroup.add(led2Mesh);

    // Virtual OLED Module (Left)
    const oledBoard = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.12, 1.45),
      new THREE.MeshStandardMaterial({color: 0x0c3b4a, roughness: 0.5}),
    );
    oledBoard.position.set(-3.3, 0.15, -0.4);
    oledBoard.rotation.y = 0.22;
    boardGroup.add(oledBoard);

    const oledCanvas = document.createElement('canvas');
    oledCanvas.width = 256;
    oledCanvas.height = 128;
    const oledCtx = oledCanvas.getContext('2d');
    if (oledCtx) {
      const oledTex = new THREE.CanvasTexture(oledCanvas);
      oledRef.current = {ctx: oledCtx, tex: oledTex};
      const oledScreen = new THREE.Mesh(
        new THREE.PlaneGeometry(1.85, 0.95),
        new THREE.MeshBasicMaterial({map: oledTex}),
      );
      oledScreen.rotation.x = -Math.PI / 2;
      oledScreen.position.set(0, 0.075, 0);
      oledBoard.add(oledScreen);
    }

    // Virtual Relay / GPIO4 Actuator Module (Bottom-Right)
    const relayBoard = new THREE.Mesh(
      new THREE.BoxGeometry(1.55, 0.12, 1.25),
      new THREE.MeshStandardMaterial({color: 0x08222a, roughness: 0.5}),
    );
    relayBoard.position.set(3.1, 0.05, 0.95);
    relayBoard.rotation.y = -0.14;
    boardGroup.add(relayBoard);

    const relayLedMat = new THREE.MeshStandardMaterial({
      color: 0x4ade80,
      emissive: 0x4ade80,
      emissiveIntensity: 0.05,
    });
    const relayLedMesh = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 12), relayLedMat);
    relayLedMesh.position.set(-0.45, 0.15, 0.3);
    relayBoard.add(relayLedMesh);

    // Virtual Sensor / RF Module (Top-Right)
    const sensorBoard = new THREE.Mesh(
      new THREE.BoxGeometry(1.45, 0.12, 1.45),
      new THREE.MeshStandardMaterial({color: 0x064e3b, roughness: 0.45}),
    );
    sensorBoard.position.set(3.15, 0.1, -1.05);
    sensorBoard.rotation.y = -0.18;
    boardGroup.add(sensorBoard);

    // Jumper wires + live signal packets
    const wireSpecs: Array<{
      start: THREE.Vector3;
      mid: THREE.Vector3;
      end: THREE.Vector3;
      color: number;
      channel: 'uart' | 'http' | 'gpio';
    }> = [
      {
        start: new THREE.Vector3(-1.12, 0.24, -0.4),
        mid: new THREE.Vector3(-1.95, 1.05, -0.45),
        end: new THREE.Vector3(-2.4, 0.22, -0.4),
        color: 0x28e5f5,
        channel: 'uart',
      },
      {
        start: new THREE.Vector3(1.12, 0.24, -0.85),
        mid: new THREE.Vector3(1.95, 1.1, -1.0),
        end: new THREE.Vector3(2.45, 0.2, -1.05),
        color: 0x22d3ee,
        channel: 'http',
      },
      {
        start: new THREE.Vector3(1.12, 0.24, 0.75),
        mid: new THREE.Vector3(1.95, 0.95, 0.9),
        end: new THREE.Vector3(2.35, 0.18, 0.95),
        color: 0x4ade80,
        channel: 'gpio',
      },
    ];

    packetsRef.current = wireSpecs.map((ws) => {
      const curve = new THREE.QuadraticBezierCurve3(ws.start, ws.mid, ws.end);
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 20, 0.032, 8, false),
        new THREE.MeshStandardMaterial({color: ws.color, roughness: 0.4}),
      );
      boardGroup.add(tube);

      const pkt = new THREE.Mesh(
        new THREE.SphereGeometry(0.085, 10, 10),
        new THREE.MeshBasicMaterial({color: 0xffffff}),
      );
      pkt.visible = false;
      boardGroup.add(pkt);
      return {mesh: pkt, curve, t: 0, active: false, channel: ws.channel};
    });

    // Drag orbit controls
    let yaw = 0.42;
    let pitch = 0.35;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      yaw += (e.clientX - lastX) * 0.009;
      pitch = Math.max(-0.2, Math.min(1.0, pitch + (e.clientY - lastY) * 0.007));
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onUp = () => {
      dragging = false;
    };

    renderer.domElement.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);

    const onResize = () => {
      const nw = container.clientWidth || 520;
      const nh = container.clientHeight || 224;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };
    window.addEventListener('resize', onResize);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      if (autoRotateRef.current && !dragging) yaw += 0.0035;
      boardGroup.rotation.y = yaw;
      boardGroup.rotation.x = pitch * 0.35;

      const s = stateRef.current;
      const isRunning = s.status === 'running';
      led2Mat.emissiveIntensity = isRunning && s.gpioOutputs[2] ? 1.8 : 0.05;
      relayLedMat.emissiveIntensity = isRunning && s.gpioOutputs[4] ? 1.8 : 0.05;

      packetsRef.current.forEach((packet) => {
        if (packet.active) {
          packet.mesh.visible = true;
          packet.t += 0.038;
          if (packet.t >= 1) {
            packet.active = false;
            packet.mesh.visible = false;
          } else {
            packet.mesh.position.copy(packet.curve.getPoint(packet.t));
          }
        }
      });

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      renderer.domElement.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('resize', onResize);
      oledRef.current = null;
      packetsRef.current = [];
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="relative h-64 overflow-hidden border-b border-[#28e5f5]/25 bg-[#020a0d] select-none">
      <div ref={mountRef} className="h-full w-full cursor-grab active:cursor-grabbing" />
      <div className="pointer-events-none absolute top-2 left-2.5 flex items-center gap-1.5">
        <span className="border border-[#4ade80]/35 bg-[#020a0d]/90 px-2 py-0.5 font-mono text-[10px] text-[#86efac]">
          LIVE WASM 3D · {chip.toUpperCase()}
        </span>
      </div>
      <div className="absolute top-2 right-2.5 flex items-center gap-1.5">
        {onDriveGpioInput && (
          <button
            type="button"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture?.(e.pointerId);
              onDriveGpioInput(0, false);
            }}
            onPointerUp={() => onDriveGpioInput(0, true)}
            onPointerCancel={() => onDriveGpioInput(0, true)}
            onPointerLeave={() => onDriveGpioInput(0, true)}
            className="cursor-pointer rounded-sm border border-amber-400/50 bg-amber-500/20 px-2 py-1 font-mono text-[10px] text-amber-200 hover:bg-amber-500/30"
            title="Drive real GPIO0 (BOOT) pin LOW while held"
          >
            Hold GPIO0
          </button>
        )}
        <button
          type="button"
          onClick={() => setAutoRotate((value) => !value)}
          className="cursor-pointer rounded-sm border border-[#28e5f5]/30 bg-[#020a0d]/90 px-2 py-1 font-mono text-[10px] text-[#8bc9d1] hover:border-[#28e5f5]/60 hover:text-[#e8fcff]"
        >
          Orbit: {autoRotate ? 'ON' : 'OFF'}
        </button>
      </div>
      <div className="pointer-events-none absolute bottom-1.5 left-2.5 font-mono text-[10px] text-[#4f8a94]">
        Real firmware outputs · Virtual peripheral inputs
      </div>
    </div>
  );
}
