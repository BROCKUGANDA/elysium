'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { DoubleSide, type Group, type Points } from 'three';
import { Glyph } from './glyphs/Glyph';

const COLUMNS = Array.from({ length: 16 }, (_, i) => {
  const angle = (i / 16) * Math.PI * 2;
  return { x: Math.cos(angle) * 3.15, z: Math.sin(angle) * 3.15, rot: -angle };
});

function ArenaModel() {
  const arena = useRef<Group>(null);
  const crest = useRef<Group>(null);
  const particles = useRef<Points>(null);

  useFrame((state, delta) => {
    if (arena.current) arena.current.rotation.y += delta * 0.07;
    if (crest.current) {
      crest.current.rotation.y -= delta * 0.35;
      crest.current.rotation.x = Math.sin(state.clock.elapsedTime * 0.35) * 0.12;
      crest.current.position.y = 0.35 + Math.sin(state.clock.elapsedTime * 0.8) * 0.06;
    }
    if (particles.current) particles.current.rotation.y += delta * 0.02;
  });

  const positions = useMemo(() => {
    const arr = new Float32Array(520 * 3);
    for (let i = 0; i < 520; i += 1) {
      const r = 1.8 + ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) * 1.7;
      const theta = i * 2.399963;
      const y = ((Math.sin(i * 78.233) * 43758.5453) % 1 + 1) * 1.6;
      arr[i * 3] = Math.cos(theta) * r;
      arr[i * 3 + 1] = y;
      arr[i * 3 + 2] = Math.sin(theta) * r;
    }
    return arr;
  }, []);

  return (
    <group ref={arena} rotation={[0.06, 0, 0]} position={[0, -0.25, 0]}>
      <ambientLight intensity={0.35} color="#8fa3b8" />
      <pointLight position={[0, 2.4, 0]} intensity={22} color="#d7ad61" distance={12} decay={2} />
      <pointLight position={[3.5, 1.2, 3]} intensity={9} color="#b7c1cb" distance={10} decay={2} />
      <pointLight position={[-3.5, 0.4, -2.5]} intensity={7} color="#45c69a" distance={9} decay={2} />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.62, 0]}>
        <ringGeometry args={[2.0, 3.45, 72]} />
        <meshStandardMaterial color="#14181d" metalness={0.7} roughness={0.42} side={DoubleSide} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.6, 0]}>
        <ringGeometry args={[2.32, 2.4, 72]} />
        <meshStandardMaterial color="#d7ad61" metalness={0.9} roughness={0.25} emissive="#5d4319" emissiveIntensity={0.55} side={DoubleSide} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.59, 0]}>
        <ringGeometry args={[2.88, 2.92, 72]} />
        <meshStandardMaterial color="#b7c1cb" metalness={0.85} roughness={0.3} emissive="#2a3138" emissiveIntensity={0.5} side={DoubleSide} />
      </mesh>
      {COLUMNS.map((col, i) => (
        <group key={i} position={[col.x, 0.05, col.z]} rotation={[0, col.rot, 0]}>
          <mesh position={[0, 0.42, 0]}>
            <boxGeometry args={[0.22, 1.15, 0.22]} />
            <meshStandardMaterial color="#252c33" metalness={0.65} roughness={0.45} />
          </mesh>
          <mesh position={[0, 1.04, 0]}>
            <boxGeometry args={[0.3, 0.09, 0.3]} />
            <meshStandardMaterial color="#d7ad61" metalness={0.9} roughness={0.3} emissive="#4a3512" emissiveIntensity={0.4} />
          </mesh>
        </group>
      ))}

      <group ref={crest} position={[0, 0.35, 0]}>
        <mesh>
          <octahedronGeometry args={[0.72, 0]} />
          <meshStandardMaterial color="#d7ad61" metalness={0.95} roughness={0.2} emissive="#6a4a17" emissiveIntensity={0.6} flatShading />
        </mesh>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[1.18, 0.032, 14, 90]} />
          <meshStandardMaterial color="#e7c27f" metalness={0.95} roughness={0.2} emissive="#5a4015" emissiveIntensity={0.45} />
        </mesh>
        <mesh rotation={[0, Math.PI / 2, 0.35]}>
          <torusGeometry args={[1.52, 0.02, 12, 90]} />
          <meshStandardMaterial color="#b7c1cb" metalness={0.9} roughness={0.25} emissive="#252b32" emissiveIntensity={0.4} />
        </mesh>
        <mesh rotation={[0.4, 0, Math.PI / 2]}>
          <torusGeometry args={[1.36, 0.018, 10, 90]} />
          <meshStandardMaterial color="#d7ad61" metalness={0.9} roughness={0.25} />
        </mesh>
      </group>

        <points ref={particles}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        </bufferGeometry>
        <pointsMaterial size={0.028} color="#d7ad61" transparent opacity={0.55} sizeAttenuation depthWrite={false} />
      </points>
    </group>
  );
}

function ArenaFallback() {
  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
      <div className="arena-floor absolute inset-0 opacity-70" />
      <svg viewBox="0 0 420 420" className="relative h-[86%] w-[86%]" role="img" aria-label="Elysium arena crest">
        <defs>
          <radialGradient id="glow" cx="50%" cy="48%" r="50%">
            <stop offset="0%" stopColor="#d7ad61" stopOpacity="0.35" />
            <stop offset="70%" stopColor="#d7ad61" stopOpacity="0.04" />
            <stop offset="100%" stopColor="#d7ad61" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="210" cy="210" r="190" fill="url(#glow)" />
        <circle cx="210" cy="210" r="174" fill="none" stroke="#b7c1cb" strokeOpacity="0.16" strokeWidth="1" />
        <circle cx="210" cy="210" r="142" fill="none" stroke="#d7ad61" strokeOpacity="0.5" strokeWidth="1.5" />
        <circle cx="210" cy="210" r="122" fill="none" stroke="#b7c1cb" strokeOpacity="0.22" strokeWidth="1" strokeDasharray="2 9" />
        {Array.from({ length: 20 }, (_, i) => {
          const a = (i / 20) * Math.PI * 2;
          const x = 210 + Math.cos(a) * 158;
          const y = 210 + Math.sin(a) * 158;
          return <rect key={i} x={x - 5} y={y - 22} width="10" height="44" rx="2" fill="#20262d" stroke="#d7ad61" strokeOpacity="0.25" transform={`rotate(${(i / 20) * 360 + 90} ${x} ${y})`} />;
        })}
        <g transform="translate(210 210)">
          <polygon points="0,-74 58,0 0,74 -58,0" fill="none" stroke="#d7ad61" strokeWidth="1.6" />
          <polygon points="0,-46 34,0 0,46 -34,0" fill="#d7ad61" fillOpacity="0.14" stroke="#e7c27f" strokeWidth="1.2" />
          <path d="M0 -96V96M-96 0H96" stroke="#b7c1cb" strokeOpacity="0.25" strokeWidth="1" />
          <circle r="92" fill="none" stroke="#d7ad61" strokeOpacity="0.45" strokeWidth="1.5" />
          <circle r="108" fill="none" stroke="#b7c1cb" strokeOpacity="0.18" strokeWidth="1" strokeDasharray="3 8" />
        </g>
        <text x="210" y="405" textAnchor="middle" fill="#929aa3" fontSize="10" letterSpacing="6">
          ENTER THE ARENA
        </text>
      </svg>
    </div>
  );
}

export default function ArenaScene() {
  const [mode, setMode] = useState<'loading' | '3d' | 'fallback'>('loading');

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const small = window.innerWidth < 768;
    const saveData = typeof navigator !== 'undefined' && 'connection' in navigator && Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
    let webgl = false;
    try {
      const canvas = document.createElement('canvas');
      webgl = Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
    } catch {
      webgl = false;
    }
    setMode(webgl && !reduce && !small && !saveData ? '3d' : 'fallback');
  }, []);

  if (mode !== '3d') return <ArenaFallback />;

  return (
    <div className="h-full w-full" aria-label="Interactive Elysium arena visualization">
      <Canvas camera={{ position: [0, 1.3, 6.5], fov: 42 }} dpr={[1, 1.75]} gl={{ antialias: true, alpha: true }} style={{ background: 'transparent' }}>
        <ArenaModel />
        <OrbitControls enablePan={false} enableZoom={false} autoRotate autoRotateSpeed={0.55} minPolarAngle={Math.PI / 3.1} maxPolarAngle={Math.PI / 2.05} />
      </Canvas>
    </div>
  );
}

export function CrestMark({ size = 34 }: { size?: number }) {
  return <Glyph name="crest" size={size} className="text-gold" />;
}
