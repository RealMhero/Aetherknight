import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ChevronsUp,
  Compass,
  Eye,
  Moon,
  RotateCcw,
  Shield,
  Sparkles,
  Sun,
  Swords,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import type { AtmosphereMode, CameraPreset, HudSnapshot } from '../game/GameEngine';
import type { WeaponMode } from '../game/character';

interface GameHUDProps {
  hud: HudSnapshot;
  cameraPreset: CameraPreset;
  atmosphere: AtmosphereMode;
  armorEquipped: boolean;
  muted: boolean;
  onJoystickMove: (x: number, y: number) => void;
  onPunch: () => void;
  onJump: () => void;
  onSlide: () => void;
  onToggleTransform: () => void;
  onCameraPresetChange: (preset: CameraPreset) => void;
  onAtmosphereChange: (mode: AtmosphereMode) => void;
  onToggleArmor: () => void;
  onWeaponModeChange: (mode: WeaponMode) => void;
  onToggleMute: () => void;
  onResetPosition: () => void;
  onRespawn: () => void;
}

const BowIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M5 19C5 11.2 10.2 5 18 5" />
    <path d="M5 19L18 5" opacity="0.65" />
    <path d="M4 20L19 5" />
    <path d="M15 5H19V9" />
    <path d="M3.5 17.5L6.5 20.5" />
  </svg>
);

const KnightCrestIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 32 36" fill="none" className={className} aria-hidden="true">
    <path
      d="M16 2L29 6.5V16.5C29 24.5 23.4 30.8 16 34C8.6 30.8 3 24.5 3 16.5V6.5L16 2Z"
      fill="url(#crestFill)"
      stroke="#E6B86A"
      strokeWidth="2"
    />
    <path d="M16 7V28M9 14H23" stroke="#FDE68A" strokeWidth="2.2" strokeLinecap="round" />
    <defs>
      <linearGradient id="crestFill" x1="16" y1="2" x2="16" y2="34" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#991B1B" />
        <stop offset="100%" stopColor="#450A0A" />
      </linearGradient>
    </defs>
  </svg>
);

export const GameHUD: React.FC<GameHUDProps> = ({
  hud,
  cameraPreset,
  atmosphere,
  armorEquipped,
  muted,
  onJoystickMove,
  onPunch,
  onJump,
  onSlide,
  onToggleTransform,
  onCameraPresetChange,
  onAtmosphereChange,
  onToggleArmor,
  onWeaponModeChange,
  onToggleMute,
  onResetPosition,
  onRespawn,
}) => {
  const [dockOpen, setDockOpen] = useState(true);
  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const [joystickActive, setJoystickActive] = useState(false);
  const [attackPressed, setAttackPressed] = useState(false);
  const [jumpPressed, setJumpPressed] = useState(false);
  const [slidePressed, setSlidePressed] = useState(false);
  const [transformPressed, setTransformPressed] = useState(false);
  const [trailHpPct, setTrailHpPct] = useState(100);

  const joystickRef = useRef<HTMLDivElement | null>(null);
  const activePointerId = useRef<number | null>(null);
  const maxRadius = 46;

  const hpPct = Math.max(0, Math.min(100, (hud.playerHp / Math.max(1, hud.playerMaxHp)) * 100));

  useEffect(() => {
    const t = window.setTimeout(() => setTrailHpPct(hpPct), 240);
    return () => window.clearTimeout(t);
  }, [hpPct]);

  const updateStickFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const el = joystickRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;

      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxRadius) {
        dx = (dx / dist) * maxRadius;
        dy = (dy / dist) * maxRadius;
      }

      setKnobOffset({ x: dx, y: dy });
      onJoystickMove(dx / maxRadius, dy / maxRadius);
    },
    [onJoystickMove],
  );

  const handleJoystickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointerId.current = e.pointerId;
    setJoystickActive(true);
    updateStickFromPointer(e.clientX, e.clientY);
  };

  const handleJoystickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== activePointerId.current) return;
    e.stopPropagation();
    updateStickFromPointer(e.clientX, e.clientY);
  };

  const handleJoystickUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== activePointerId.current) return;
    e.stopPropagation();
    activePointerId.current = null;
    setJoystickActive(false);
    setKnobOffset({ x: 0, y: 0 });
    onJoystickMove(0, 0);
  };

  const handleAttackDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setAttackPressed(true);
    onPunch();
  };

  const handleAttackUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setAttackPressed(false);
  };

  const handleJumpDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setJumpPressed(true);
    onJump();
  };

  const handleJumpUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setJumpPressed(false);
  };

  const handleSlideDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setSlidePressed(true);
    onSlide();
  };

  const handleSlideUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setSlidePressed(false);
  };

  const handleTransformDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setTransformPressed(true);
    onToggleTransform();
  };

  const handleTransformUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setTransformPressed(false);
  };

  const isBow = hud.weaponMode === 'bow';

  const stateLabel = hud.isDead
    ? 'สิ้นพลัง · Fallen'
    : hud.isTransforming
      ? 'กำลังแปลงร่าง · Transforming'
    : hud.isPlunging
      ? isBow
        ? 'ยิงธนูลงพื้น · Air Volley'
        : 'ม้วนตัวแทงพื้น · Plunge'
      : hud.isSliding
        ? 'ดีดตัวสไลด์ · Slide'
        : hud.isAirborne
          ? 'กลางอากาศ · Airborne'
          : hud.isTransformed
            ? hud.locomotion === 'run'
              ? 'อัศวินเทพ · ทะยานเวหา'
              : hud.locomotion === 'walk'
                ? 'อัศวินเทพ · ลอยตัว'
                : 'ร่างอัศวินเทพ · Seraphic'
            : hud.locomotion === 'run'
              ? 'กำลังวิ่ง · Run'
              : hud.locomotion === 'walk'
                ? 'กำลังเดิน · Walk'
                : 'พร้อมรบ · Ready';

  const isCriticalHp = hpPct <= 28;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-3.5 sm:p-5">
      {/* Subtle Crimson Damage Vignette */}
      {(hud.hurtFlash > 0.02 || hud.isDead) && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 transition-opacity duration-300"
          style={{
            opacity: hud.isDead ? 0.62 : hud.hurtFlash * 0.45,
            boxShadow: 'inset 0 0 110px 32px rgba(153, 27, 27, 0.92)',
          }}
        />
      )}

      {/* Fallen Knight Respawn Prompt Overlay */}
      {hud.isDead && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="respawn-heading"
          className="pointer-events-auto fixed inset-0 z-20 flex items-center justify-center bg-black/45 p-4"
        >
          <div
            className={`knight-panel relative w-full max-w-md rounded-xl px-7 py-6 text-center transition-all duration-300 ${
              hud.canRespawn ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0 pointer-events-none'
            }`}
          >
            <span aria-hidden="true" className="absolute left-2.5 top-2.5 h-2 w-2 rotate-45 bg-amber-300/80" />
            <span aria-hidden="true" className="absolute right-2.5 top-2.5 h-2 w-2 rotate-45 bg-amber-300/80" />
            <span aria-hidden="true" className="absolute bottom-2.5 left-2.5 h-2 w-2 rotate-45 bg-amber-300/80" />
            <span aria-hidden="true" className="absolute bottom-2.5 right-2.5 h-2 w-2 rotate-45 bg-amber-300/80" />

            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center">
              <KnightCrestIcon className="h-12 w-10 drop-shadow" />
            </div>
            <h2
              id="respawn-heading"
              className="font-display text-xl font-bold tracking-wide text-amber-200 sm:text-2xl"
            >
              อัศวินสิ้นพลัง · Fallen in Battle
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-stone-300">
              นักรบแห่งอาณาจักรลอยฟ้าทรุดตัวคุกเข่าลงกลางสมรภูมิ กดเกิดใหม่เพื่อคืนชีพ ณ ศาลเจ้าศักดิ์สิทธิ์
            </p>
            <button
              type="button"
              onClick={onRespawn}
              className="knight-btn mt-5 inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-amber-200/80 bg-gradient-to-b from-amber-300 via-amber-400 to-amber-600 px-6 py-2.5 text-sm font-bold text-stone-950 shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>เกิดใหม่ (Respawn)</span>
            </button>
          </div>
        </div>
      )}

      {/* Top-Left Knightly Heraldic HP Plate & Realm Summary */}
      <div className="flex items-start justify-between gap-4">
        <div className="knight-panel pointer-events-auto relative rounded-lg px-4 py-3">
          {/* Corner Brass Rivets */}
          <span aria-hidden="true" className="absolute left-1.5 top-1.5 h-1.5 w-1.5 rotate-45 bg-amber-300/75" />
          <span aria-hidden="true" className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rotate-45 bg-amber-300/75" />
          <span aria-hidden="true" className="absolute bottom-1.5 left-1.5 h-1.5 w-1.5 rotate-45 bg-amber-300/75" />
          <span aria-hidden="true" className="absolute bottom-1.5 right-1.5 h-1.5 w-1.5 rotate-45 bg-amber-300/75" />

          <div className="flex items-center gap-3">
            <KnightCrestIcon className="h-9 w-8 shrink-0 drop-shadow" />
            <div className="min-w-0">
              <div className="flex items-baseline justify-between gap-4">
                <h1 className="font-display text-sm font-bold tracking-wide text-amber-200 sm:text-base">
                  Aetheria · อัศวินแห่งอาณาจักรลอยฟ้า
                </h1>
                <span
                  className={`text-xs font-bold tabular-nums ${
                    isCriticalHp ? 'text-rose-400' : 'text-amber-100'
                  }`}
                >
                  {hud.playerHp} / {hud.playerMaxHp} HP
                </span>
              </div>

              {/* Forged Double-Bevel Knightly Blood Bar + Delayed Amber Damage Trail */}
              <div className="relative mt-1.5 h-3.5 w-52 overflow-hidden rounded border border-amber-500/60 bg-stone-950 shadow-inner sm:w-64">
                {/* Delayed gold damage trail */}
                <div
                  className="absolute inset-y-0 left-0 w-full origin-left bg-amber-400/80 transition-transform duration-500 ease-out"
                  style={{ transform: `scaleX(${trailHpPct / 100})` }}
                />
                {/* Primary crimson vitality bar */}
                <div
                  className="relative h-full w-full origin-left transition-transform duration-150 ease-out"
                  style={{
                    transform: `scaleX(${hpPct / 100})`,
                    background: isCriticalHp
                      ? 'linear-gradient(180deg, #f87171 0%, #dc2626 52%, #7f1d1d 100%)'
                      : 'linear-gradient(180deg, #ef4444 0%, #b91c1c 55%, #6b1111 100%)',
                  }}
                >
                  <div className="h-[35%] w-full bg-white/25" />
                </div>
                {/* Engraved 25% / 50% / 75% bronze notch ticks */}
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex justify-evenly">
                  <span className="h-full w-px bg-amber-200/30" />
                  <span className="h-full w-px bg-amber-200/40" />
                  <span className="h-full w-px bg-amber-200/30" />
                </div>
              </div>
            </div>
          </div>

          {/* Unboxed Clean Realm Metrics */}
          <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 border-t border-amber-500/20 pt-1.5 text-xs text-stone-300 tabular-nums">
            <span className="font-medium text-amber-200">{stateLabel}</span>
            <span aria-hidden="true" className="text-amber-500/50">·</span>
            <span>{hud.speedMps.toFixed(1)} m/s</span>
            <span aria-hidden="true" className="text-amber-500/50">·</span>
            <span>
              พิกัด ({hud.coords.x}, {hud.coords.z})
            </span>
            <span aria-hidden="true" className="text-amber-500/50">·</span>
            <span className="text-rose-300">ปราบมอนสเตอร์ {hud.monstersSlain}</span>
            <span aria-hidden="true" className="text-amber-500/50">·</span>
            <span className="text-cyan-300">คริสตัล {hud.manaHits}</span>
          </div>
        </div>
      </div>

      {/* Bottom Layer: Astrolabe Joystick (Left) + Forged Command Bar (Center) + Weapon Switch & Attack Seal (Right) */}
      <div className="relative flex w-full items-end justify-between gap-3">
        {/* Bottom-Left: Brass Astrolabe Analog Joystick */}
        <div className="pointer-events-auto flex flex-col items-center gap-1.5">
          <div
            ref={joystickRef}
            onPointerDown={handleJoystickDown}
            onPointerMove={handleJoystickMove}
            onPointerUp={handleJoystickUp}
            onPointerCancel={handleJoystickUp}
            role="slider"
            aria-label="จอยสติ๊กควบคุมการเดินและวิ่ง"
            aria-valuetext={stateLabel}
            className="knight-panel relative flex h-32 w-32 touch-none items-center justify-center rounded-full sm:h-36 sm:w-36"
          >
            {/* Brass Astrolabe Outer & Inner Rings */}
            <div className="pointer-events-none absolute inset-2.5 rounded-full border border-dashed border-amber-400/45" />
            <div className="pointer-events-none absolute inset-8 rounded-full border border-amber-200/20" />

            <div className="pointer-events-none absolute top-2 text-[10px] font-bold text-amber-300/65">
              ▲
            </div>
            <div className="pointer-events-none absolute bottom-2 text-[10px] font-bold text-amber-300/65">
              ▼
            </div>
            <div className="pointer-events-none absolute left-2.5 text-[10px] font-bold text-amber-300/65">
              ◀
            </div>
            <div className="pointer-events-none absolute right-2.5 text-[10px] font-bold text-amber-300/65">
              ▶
            </div>

            {/* Hammered Bronze Compass Medallion Thumb Knob */}
            <div
              className="pointer-events-none flex h-14 w-14 items-center justify-center rounded-full border-2 border-amber-200/90 shadow-lg transition-transform duration-75"
              style={{
                background: joystickActive
                  ? 'radial-gradient(circle at 35% 30%, #fde68a 0%, #d97706 75%, #78350f 100%)'
                  : 'radial-gradient(circle at 35% 30%, #f5e6c8 0%, #b48a4e 72%, #5c4020 100%)',
                transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
              }}
            >
              <Compass className="h-5 w-5 text-stone-950" />
            </div>
          </div>
          <span className="knight-panel rounded px-2.5 py-0.5 text-[11px] font-medium text-amber-100/90">
            เดิน / วิ่ง (WASD · ลากจอหมุนกล้อง)
          </span>
        </div>

        {/* Bottom-Center: Collapsible Forged Command Bar */}
        <div className="pointer-events-auto hidden flex-col items-center md:flex">
          <button
            type="button"
            onClick={() => setDockOpen((v) => !v)}
            className="knight-panel knight-btn mb-1 flex items-center gap-1.5 rounded-t-md border-b-0 px-3.5 py-1 text-xs font-medium text-amber-200 hover:text-amber-100"
          >
            {dockOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
            <span>{dockOpen ? 'ซ่อนแผงควบคุม' : 'แสดงแผงควบคุม'}</span>
          </button>

          {dockOpen && (
            <div className="knight-panel flex items-center gap-2 rounded-lg px-3 py-2">
              {/* Camera Distance Presets */}
              <div className="flex items-center gap-1 rounded border border-amber-500/25 bg-black/45 p-1">
                <Eye className="ml-1.5 mr-1 h-3.5 w-3.5 text-amber-300/75" />
                {(
                  [
                    { id: 'close', label: 'ใกล้' },
                    { id: 'standard', label: 'มาตรฐาน' },
                    { id: 'scenic', label: 'ชมปราสาท' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onCameraPresetChange(item.id)}
                    className={`knight-btn whitespace-nowrap rounded px-2.5 py-1 text-xs font-semibold ${
                      cameraPreset === item.id
                        ? 'bg-gradient-to-b from-amber-300 to-amber-500 text-stone-950 shadow'
                        : 'text-stone-300 hover:text-amber-100'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="h-5 w-px bg-amber-500/25" />

              {/* Atmosphere Toggle */}
              <div className="flex items-center gap-1 rounded border border-amber-500/25 bg-black/45 p-1">
                <button
                  type="button"
                  onClick={() => onAtmosphereChange('day')}
                  className={`knight-btn flex items-center gap-1 whitespace-nowrap rounded px-2.5 py-1 text-xs font-semibold ${
                    atmosphere === 'day'
                      ? 'bg-gradient-to-b from-emerald-300 to-emerald-500 text-stone-950 shadow'
                      : 'text-stone-300 hover:text-amber-100'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                  <span>กลางวัน</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAtmosphereChange('twilight')}
                  className={`knight-btn flex items-center gap-1 whitespace-nowrap rounded px-2.5 py-1 text-xs font-semibold ${
                    atmosphere === 'twilight'
                      ? 'bg-gradient-to-b from-cyan-300 to-sky-500 text-stone-950 shadow'
                      : 'text-stone-300 hover:text-amber-100'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" />
                  <span>พลบค่ำเวทมนตร์</span>
                </button>
              </div>

              <div className="h-5 w-px bg-amber-500/25" />

              <button
                type="button"
                onClick={onToggleArmor}
                className={`knight-btn flex h-8 items-center gap-1.5 whitespace-nowrap rounded border px-2.5 text-xs font-semibold ${
                  armorEquipped
                    ? 'border-amber-300/60 bg-gradient-to-b from-stone-200 to-stone-400 text-stone-950'
                    : 'border-amber-500/30 bg-black/40 text-stone-200 hover:border-amber-400/60'
                }`}
              >
                <Shield className="h-3.5 w-3.5" />
                <span>{armorEquipped ? 'สวมชุดเกราะ' : 'ชุดลำลอง'}</span>
              </button>

              <button
                type="button"
                onClick={onToggleMute}
                aria-label={muted ? 'เปิดเสียง' : 'ปิดเสียง'}
                className="knight-btn flex h-8 w-8 items-center justify-center rounded border border-amber-500/25 bg-black/35 text-amber-200 hover:border-amber-400/60"
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={onResetPosition}
                aria-label="กลับจุดเริ่มต้น"
                className="knight-btn flex h-8 items-center gap-1 whitespace-nowrap rounded border border-amber-500/25 bg-black/35 px-2.5 text-xs font-semibold text-amber-200 hover:border-amber-400/60"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>รีเซ็ต</span>
              </button>
            </div>
          )}
        </div>

        {/* Bottom-Right: Weapon Switch Plaque + Forged Combat Seal Medallion */}
        <div className="pointer-events-auto flex flex-col items-end gap-2">
          {/* Quick Mobile Gear/Camera Row */}
          <div className="flex items-center gap-1.5 md:hidden">
            <button
              type="button"
              onClick={() =>
                onCameraPresetChange(
                  cameraPreset === 'standard'
                    ? 'scenic'
                    : cameraPreset === 'scenic'
                      ? 'close'
                      : 'standard',
                )
              }
              className="knight-panel knight-btn rounded px-2.5 py-1.5 text-xs font-semibold text-amber-100"
            >
              มุมกล้อง
            </button>
            <button
              type="button"
              onClick={onToggleArmor}
              className="knight-panel knight-btn rounded px-2.5 py-1.5 text-xs font-semibold text-amber-100"
            >
              {armorEquipped ? 'ถอดเกราะ' : 'สวมเกราะ'}
            </button>
            <button
              type="button"
              onClick={() => onAtmosphereChange(atmosphere === 'day' ? 'twilight' : 'day')}
              className="knight-panel knight-btn rounded px-2.5 py-1.5 text-xs font-semibold text-amber-100"
            >
              {atmosphere === 'day' ? 'พลบค่ำ' : 'กลางวัน'}
            </button>
          </div>

          {/* Seraphic Transformation Button + Weapon Switch Plaque */}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onPointerDown={handleTransformDown}
              onPointerUp={handleTransformUp}
              onPointerLeave={handleTransformUp}
              onPointerCancel={handleTransformUp}
              aria-pressed={hud.isTransformed}
              aria-label={hud.isTransformed ? 'คืนร่างอัศวินปกติ' : 'แปลงร่างอัศวินเทพมีปีก'}
              className={`knight-panel knight-btn flex items-center gap-1.5 whitespace-nowrap rounded-lg border-2 px-3 py-1.5 text-xs font-bold transition-transform duration-75 ${
                hud.isTransformed || hud.isTransforming
                  ? 'border-sky-300 bg-gradient-to-b from-sky-200 via-cyan-300 to-amber-300 text-stone-950 shadow-[0_0_16px_rgba(125,211,252,0.55)]'
                  : 'border-amber-400/75 text-amber-100 hover:border-sky-300 hover:text-sky-100'
              }`}
              style={{
                transform: transformPressed ? 'scale(0.93)' : 'scale(1)',
              }}
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {hud.isTransforming
                  ? 'กำลังแปลงร่าง'
                  : hud.isTransformed
                    ? 'คืนร่าง (R)'
                    : 'แปลงร่าง (R)'}
              </span>
            </button>

            <div
              role="group"
              aria-label="สลับอาวุธ"
              className="knight-panel flex items-center gap-1 rounded-lg p-1"
            >
              <button
                type="button"
                onClick={() => onWeaponModeChange('sword')}
                className={`knight-btn flex items-center gap-1.5 whitespace-nowrap rounded px-3 py-1.5 text-xs font-bold ${
                  !isBow
                    ? 'bg-gradient-to-b from-amber-300 via-amber-400 to-amber-600 text-stone-950 shadow-sm'
                    : 'text-stone-300 hover:text-amber-100'
                }`}
              >
                <Swords className="h-3.5 w-3.5" />
                <span>ดาบโล่</span>
              </button>
              <button
                type="button"
                onClick={() => onWeaponModeChange('bow')}
                className={`knight-btn flex items-center gap-1.5 whitespace-nowrap rounded px-3 py-1.5 text-xs font-bold ${
                  isBow
                    ? hud.isTransformed
                      ? 'bg-gradient-to-b from-sky-200 via-cyan-300 to-amber-300 text-stone-950 shadow-sm'
                      : 'bg-gradient-to-b from-teal-300 via-cyan-400 to-teal-600 text-stone-950 shadow-sm'
                    : 'text-stone-300 hover:text-cyan-200'
                }`}
              >
                <BowIcon className="h-3.5 w-3.5" />
                <span>{hud.isTransformed ? 'ธนูเทพเจ้า' : 'ธนูเวท'}</span>
              </button>
            </div>
          </div>

          {/* Action Cluster: Forward Slide + Jump + Primary Forged Attack Seal */}
          <div className="flex items-end gap-2.5 sm:gap-3">
            {/* Secondary Agility Seals: Slide (top-left) & Jump (adjacent left for simultaneous Jump+Slash) */}
            <div className="flex items-end gap-2">
              <button
                type="button"
                onPointerDown={handleSlideDown}
                onPointerUp={handleSlideUp}
                onPointerLeave={handleSlideUp}
                onPointerCancel={handleSlideUp}
                aria-label="สไลด์ตัวไปข้างหน้า"
                className={`knight-panel knight-btn relative flex h-14 w-14 touch-none flex-col items-center justify-center rounded-full border-2 sm:h-16 sm:w-16 ${
                  hud.isSliding
                    ? 'border-emerald-300 shadow-[0_0_16px_rgba(52,211,153,0.45)]'
                    : 'border-amber-400/60 hover:border-amber-300'
                }`}
                style={{
                  transform: slidePressed ? 'scale(0.91)' : 'scale(1)',
                }}
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-1 rounded-full border border-amber-200/20"
                />
                <Wind className="h-5 w-5 text-amber-100 drop-shadow" aria-hidden="true" />
                <span className="font-display mt-0.5 text-[10px] font-bold tracking-wide text-amber-50">
                  สไลด์
                </span>
              </button>

              <button
                type="button"
                onPointerDown={handleJumpDown}
                onPointerUp={handleJumpUp}
                onPointerLeave={handleJumpUp}
                onPointerCancel={handleJumpUp}
                aria-label="กระโดด"
                className={`knight-panel knight-btn relative flex h-16 w-16 touch-none flex-col items-center justify-center rounded-full border-2 sm:h-[72px] sm:w-[72px] ${
                  hud.isAirborne || hud.isPlunging
                    ? 'border-cyan-300 shadow-[0_0_18px_rgba(103,232,249,0.5)]'
                    : 'border-amber-300/75 hover:border-amber-200'
                }`}
                style={{
                  transform: jumpPressed ? 'scale(0.91)' : 'scale(1)',
                }}
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-1 rounded-full border border-amber-200/25"
                />
                <ChevronsUp className="h-6 w-6 text-amber-100 drop-shadow" aria-hidden="true" />
                <span className="font-display text-[11px] font-bold tracking-wide text-amber-50">
                  กระโดด
                </span>
              </button>
            </div>

            {/* Primary Forged Combat Seal Medallion */}
            <div className="relative flex flex-col items-center">
              <button
                type="button"
                onPointerDown={handleAttackDown}
                onPointerUp={handleAttackUp}
                onPointerLeave={handleAttackUp}
                onPointerCancel={handleAttackUp}
                aria-label={isBow ? 'ยิงธนูเวท' : armorEquipped ? 'โจมตีด้วยดาบและโล่' : 'โจมตีด้วยการต่อย'}
                className={`knight-btn relative flex h-24 w-24 touch-none flex-col items-center justify-center rounded-full sm:h-28 sm:w-28 ${
                  isBow ? 'knight-medallion-bow' : 'knight-medallion'
                } ${hud.isPlunging ? 'ring-2 ring-cyan-300/90' : ''}`}
                style={{
                  transform: attackPressed ? 'scale(0.91)' : 'scale(1)',
                }}
              >
                {/* Inner Engraved Ring */}
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-1.5 rounded-full border ${
                    isBow ? 'border-teal-300/35' : 'border-amber-200/35'
                  }`}
                />

                {isBow ? (
                  <BowIcon className="h-9 w-9 text-teal-100 drop-shadow" />
                ) : armorEquipped ? (
                  <Swords className="h-8 w-8 text-amber-100 drop-shadow" aria-hidden="true" />
                ) : (
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="h-8 w-8 text-amber-100"
                    aria-hidden="true"
                  >
                    <path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2" />
                    <path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v6" />
                    <path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8" />
                    <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
                  </svg>
                )}

                <span className="font-display mt-0.5 text-xs font-bold tracking-wide text-amber-50">
                  {hud.isAirborne
                    ? isBow
                      ? 'ยิงลงพื้น!'
                      : 'ม้วนแทง!'
                    : isBow
                      ? 'ยิงธนู'
                      : armorEquipped
                        ? 'ฟันโจมตี'
                        : 'ต่อย'}
                </span>

                {/* 3 Engraved Combo Step Diamond Pips for Sword Mode */}
                {!isBow && (
                  <span aria-hidden="true" className="mt-1 flex items-center gap-1.5">
                    {[1, 2, 3].map((step) => (
                      <span
                        key={step}
                        className={`h-1.5 w-1.5 rotate-45 transition-colors duration-150 ${
                          hud.comboStep === step
                            ? 'bg-amber-300 shadow-[0_0_6px_rgba(252,211,77,0.9)]'
                            : 'bg-amber-200/25'
                        }`}
                      />
                    ))}
                  </span>
                )}
              </button>
            </div>
          </div>

          <span className="knight-panel rounded px-2.5 py-0.5 text-[11px] font-medium text-amber-100/90">
            {isBow
              ? 'แปลงร่าง (R) · กระโดด (Space) · สไลด์ (C) · ยิง (J) · Space+J ยิงลงพื้น 3 นัด'
              : 'แปลงร่าง (R) · กระโดด (Space) · สไลด์ (C) · ฟัน (J) · Space+J ม้วนตัวแทงพื้น'}
          </span>
        </div>
      </div>
    </div>
  );
};
