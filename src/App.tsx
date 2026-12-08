import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHUD } from './components/GameHUD';
import {
  type AtmosphereMode,
  type CameraPreset,
  FantasyGameEngine,
  type HudSnapshot,
} from './game/GameEngine';
import type { WeaponMode } from './game/character';

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<FantasyGameEngine | null>(null);

  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('standard');
  const [atmosphere, setAtmosphere] = useState<AtmosphereMode>('day');
  const [armorEquipped, setArmorEquipped] = useState(true);
  const [muted, setMuted] = useState(false);
  const [hud, setHud] = useState<HudSnapshot>({
    locomotion: 'idle',
    speedMps: 0,
    manaHits: 0,
    monstersSlain: 0,
    playerHp: 100,
    playerMaxHp: 100,
    hurtFlash: 0,
    comboStep: 0,
    weaponMode: 'sword',
    isAirborne: false,
    isSliding: false,
    isPlunging: false,
    isTransformed: false,
    isTransforming: false,
    isDead: false,
    canRespawn: false,
    coords: { x: 0, z: 12 },
  });

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const engine = new FantasyGameEngine(mount, (snap) => {
      setHud(snap);
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleJoystickMove = useCallback((x: number, y: number) => {
    engineRef.current?.setJoystickInput(x, y);
  }, []);

  const handlePunch = useCallback(() => {
    engineRef.current?.triggerAttack();
  }, []);

  const handleJump = useCallback(() => {
    engineRef.current?.triggerJump();
  }, []);

  const handleSlide = useCallback(() => {
    engineRef.current?.triggerSlide();
  }, []);

  const handleToggleTransform = useCallback(() => {
    engineRef.current?.triggerTransform();
  }, []);

  const handleCameraPresetChange = useCallback((preset: CameraPreset) => {
    setCameraPreset(preset);
    engineRef.current?.setCameraPreset(preset);
  }, []);

  const handleAtmosphereChange = useCallback((mode: AtmosphereMode) => {
    setAtmosphere(mode);
    engineRef.current?.setAtmosphere(mode);
  }, []);

  const handleToggleArmor = useCallback(() => {
    setArmorEquipped((prev) => {
      const next = !prev;
      engineRef.current?.setArmorEquipped(next);
      return next;
    });
  }, []);

  const handleWeaponModeChange = useCallback((mode: WeaponMode) => {
    engineRef.current?.setWeaponMode(mode);
    setHud((prev) => ({ ...prev, weaponMode: mode }));
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (engineRef.current) {
        engineRef.current.sound.muted = next;
      }
      return next;
    });
  }, []);

  const handleRespawn = useCallback(() => {
    engineRef.current?.respawnPlayer();
  }, []);

  const handleResetPosition = useCallback(() => {
    setCameraPreset('standard');
    engineRef.current?.resetCharacterPosition();
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#0d1714]">
      <div
        ref={canvasMountRef}
        className="h-full w-full cursor-grab active:cursor-grabbing"
        aria-label="พื้นที่ฉากเกม 3 มิติ ป่าเวทมนตร์และปราสาทลอยฟ้า"
      />
      <GameHUD
        hud={hud}
        cameraPreset={cameraPreset}
        atmosphere={atmosphere}
        armorEquipped={armorEquipped}
        muted={muted}
        onJoystickMove={handleJoystickMove}
        onPunch={handlePunch}
        onJump={handleJump}
        onSlide={handleSlide}
        onToggleTransform={handleToggleTransform}
        onRespawn={handleRespawn}
        onCameraPresetChange={handleCameraPresetChange}
        onAtmosphereChange={handleAtmosphereChange}
        onToggleArmor={handleToggleArmor}
        onWeaponModeChange={handleWeaponModeChange}
        onToggleMute={handleToggleMute}
        onResetPosition={handleResetPosition}
      />
    </main>
  );
}
