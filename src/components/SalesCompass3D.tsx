import React, { useRef, useMemo, useState, useEffect } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Environment, MeshTransmissionMaterial, Text, Html } from '@react-three/drei';
import * as THREE from 'three';
import { LucideWind, LucideMapPin } from 'lucide-react';

const LOCATIONS = [
  { name: 'Demo', lat: 0, lon: 0 },
  { name: 'Wellington', lat: -41.2866, lon: 174.7756 },
  { name: 'Punta Arenas', lat: -53.1638, lon: -70.9171 },
  { name: 'St. John\'s', lat: 47.5615, lon: -52.7126 },
  { name: 'Rio Gallegos', lat: -51.6226, lon: -69.2181 },
  { name: 'Cape Town', lat: -33.9249, lon: 18.4241 },
  { name: 'Perth', lat: -31.9505, lon: 115.8605 },
  { name: 'Reykjavik', lat: 64.1466, lon: -21.9426 },
  { name: 'Chicago', lat: 41.8781, lon: -87.6298 },
];

const cylinderGeo = new THREE.CylinderGeometry(0.12, 0.12, 1, 16);
const glowCylinderGeo = new THREE.CylinderGeometry(0.135, 0.135, 1, 16);

const PillarTooltip = ({ hoveredPillar }: { hoveredPillar: { x: number, z: number, value: number } | null }) => {
  if (!hoveredPillar) return null;
  return (
    <Html position={[hoveredPillar.x, 2.5, hoveredPillar.z]} center style={{ pointerEvents: 'none' }}>
      <div className="px-3 py-1.5 bg-zinc-900/90 backdrop-blur border border-white/20 rounded-lg shadow-xl flex flex-col items-center min-w-[80px]">
        <div className="text-[10px] text-zinc-400 uppercase tracking-wider font-medium">Volume</div>
        <div className="text-sm font-bold text-white tabular-nums">
          ${(hoveredPillar.value * 1.5).toFixed(1)}M
        </div>
      </div>
    </Html>
  );
};

const Pillars = ({ windDirection, windSpeed }: { 
  windDirection: number, 
  windSpeed: number
}) => {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const glowMeshRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const color = new THREE.Color();
  const glowColor = new THREE.Color();
  
  // Store current heights for smooth animation
  const currentHeights = useRef<Float32Array | null>(null);

  const pillarsData = useMemo(() => {
    const data = [];
    const maxRadius = 3.6;
    const spacing = 0.35; 
    
    for (let x = -maxRadius; x <= maxRadius; x += spacing) {
      for (let z = -maxRadius; z <= maxRadius; z += spacing * 0.866) {
        const xOffset = (Math.round(z / (spacing * 0.866)) % 2 === 0) ? 0 : spacing / 2;
        const finalX = x + xOffset;
        
        const r = Math.sqrt(finalX*finalX + z*z);
        if (r < maxRadius) {
          const angle = Math.atan2(z, finalX);
          
          const noise1 = Math.sin(finalX * 0.8 + z * 0.5);
          const noise2 = Math.cos(finalX * 2.0 - z * 1.5);
          const noise3 = Math.sin(r * 1.5);
          
          let h = (noise1 + noise2 * 0.5 + noise3 * 0.3);
          h = (h + 2) / 4;
          
          if (r < 0.5) h *= r * 2;
          
          const baseHeight = Math.max(0.1, h * 1.8); 
          
          data.push({ x: finalX, z, baseHeight, angle, r, id: data.length });
        }
      }
    }
    return data;
  }, []);

  // Initialize currentHeights once pillarsData is ready
  useMemo(() => {
    currentHeights.current = new Float32Array(pillarsData.length).fill(0.1);
  }, [pillarsData]);

  useFrame((state, delta) => {
    if (!meshRef.current || !currentHeights.current) return;
    
    const time = state.clock.elapsedTime;
    // Normalize windRad to [-PI, PI] to prevent broken diff when windDirection is un-normalized
    const windRadRaw = (windDirection - 90) * (Math.PI / 180);
    const windRad = windRadRaw - Math.round(windRadRaw / (Math.PI * 2)) * (Math.PI * 2);

    pillarsData.forEach((pillar, i) => {
      // Properly normalized angular difference (handles any winding)
      let diff = pillar.angle - windRad;
      diff = diff - Math.round(diff / (Math.PI * 2)) * (Math.PI * 2); // wrap to [-PI, PI]
      diff = Math.abs(diff);

      // "Active" sector
      const isAffected = diff < 0.8; 
      
      // Intensity based on alignment
      const alignment = Math.max(0, 1 - diff / 0.8);
      const speedFactor = Math.min(windSpeed / 50, 1.5); 
      const energy = isAffected ? alignment * speedFactor : 0;
      
      // Resting state
      const restingHeight = Math.max(0.15, pillar.baseHeight * 0.3);
      
      // Target Height Calculation
      const turbulence = Math.sin(pillar.x * 2 + time * 5) * 0.1 * energy;
      const targetHeight = Math.max(0.1, restingHeight + (pillar.baseHeight * energy) + turbulence);

      // Smooth Animation: Lerp current height towards target height
      // Use a factor relative to delta for frame-rate independence
      // 0.1 at 60fps is roughly 6 * delta
      const lerpFactor = 4.0 * delta; 
      currentHeights.current![i] += (targetHeight - currentHeights.current![i]) * lerpFactor;
      
      const height = currentHeights.current![i];

      // Main pillar stays cool silver — green comes from glow layer only
      const normalizedHeight = (height - restingHeight) / (pillar.baseHeight * 1.5 || 1);
      const brightness = 0.55 + Math.min(0.25, normalizedHeight * 0.25);
      color.setRGB(brightness, brightness * 1.02, brightness * 1.06);

      dummy.position.set(pillar.x, height / 2 + 0.02, pillar.z);
      dummy.scale.set(1, height, 1);
      dummy.updateMatrix();
      meshRef.current!.setMatrixAt(i, dummy.matrix);
      meshRef.current!.setColorAt(i, color);

      // Glow layer — sits on the active (raised) portion only
      if (glowMeshRef.current) {
        const glowHeight = Math.max(0, height - restingHeight * 1.1);
        if (glowHeight > 0.015) {
          dummy.position.set(pillar.x, restingHeight * 1.1 + glowHeight / 2 + 0.02, pillar.z);
          dummy.scale.set(1, glowHeight, 1);
          dummy.updateMatrix();
          glowMeshRef.current.setMatrixAt(i, dummy.matrix);
          const glowIntensity = Math.min(1, glowHeight / 0.6);
          glowColor.lerpColors(
            new THREE.Color('#059669'),
            new THREE.Color('#4ade80'),
            glowIntensity
          );
          glowMeshRef.current.setColorAt(i, glowColor);
        } else {
          // Hide by collapsing scale to zero far below
          dummy.position.set(0, -50, 0);
          dummy.scale.set(0.001, 0.001, 0.001);
          dummy.updateMatrix();
          glowMeshRef.current.setMatrixAt(i, dummy.matrix);
        }
      }
    });

    meshRef.current.instanceMatrix.needsUpdate = true;
    if (meshRef.current.instanceColor) meshRef.current.instanceColor.needsUpdate = true;
    if (glowMeshRef.current) {
      glowMeshRef.current.instanceMatrix.needsUpdate = true;
      if (glowMeshRef.current.instanceColor) glowMeshRef.current.instanceColor.needsUpdate = true;
    }
  });

  return (
    <>
      {/* Base metallic silver pillar */}
      <instancedMesh 
        ref={meshRef} 
        args={[cylinderGeo, undefined, pillarsData.length]} 
        castShadow 
        receiveShadow
      >
        <meshPhysicalMaterial 
          vertexColors
          roughness={0.45} 
          metalness={0.35}
          clearcoat={0.8}
          clearcoatRoughness={0.2}
          envMapIntensity={2.0}
        />
      </instancedMesh>

      {/* Emissive green bloom overlay on active (raised) portion */}
      <instancedMesh
        ref={glowMeshRef}
        args={[glowCylinderGeo, undefined, pillarsData.length]}
      >
        <meshBasicMaterial
          vertexColors
          toneMapped={false}
          transparent
          opacity={0.82}
        />
      </instancedMesh>
    </>
  );
};

const Needle = ({ windDirection }: { windDirection: number }) => {
  const groupRef = useRef<THREE.Group>(null);
  
  useFrame((state, delta) => {
    if (groupRef.current) {
      // 0° = North (-Z). 
      // In ThreeJS rotation Y: 0 is usually +Z or -Z depending on model.
      // Our needle model points along X axis initially? 
      // Let's check geometry: Cylinder is rotated [0, 0, PI/2] -> lies on X axis.
      // So Rotation Y=0 points to +X (East).
      // We want 0° (North) to point to -Z.
      // So we need to rotate +90 deg (PI/2) to make it point North?
      // Wait, +X rotated +90 deg around Y (CCW) becomes -Z. Yes.
      // So Offset is +PI/2.
      // Rotation = - (WindDirection * PI/180) + PI/2.
      // Why negative? Compass degrees are CW (N->E->S->W). ThreeJS rotation is CCW.
      
      const targetRot = -(windDirection * Math.PI / 180) + Math.PI / 2;
      
      // Smooth lerp
      let current = groupRef.current.rotation.y;
      let diff = targetRot - current;
      
      // Shortest path interpolation
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      
      groupRef.current.rotation.y += diff * 2.0 * delta;
    }
  });

  const material = <meshStandardMaterial color="#fbbf24" roughness={0.1} metalness={1} />; 

  return (
    <group ref={groupRef} position={[0, 2.5, 0]}>
      {/* Main Rod */}
      <mesh castShadow receiveShadow rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.015, 0.015, 7.8, 16]} />
        {material}
      </mesh>
      
      {/* North Pointer (Now Gold to match) */}
      <mesh castShadow receiveShadow position={[3.9, 0, 0]} rotation={[0, 0, -Math.PI/2]} scale={[0.4, 0.12, 0.12]}>
        <coneGeometry args={[1, 2, 4]} />
        {material}
      </mesh>
      
      {/* South Tail */}
      <mesh castShadow receiveShadow position={[-3.9, 0, 0]} scale={[0.4, 0.12, 0.12]}>
        <octahedronGeometry args={[1, 0]} />
        {material}
      </mesh>
      
      {/* Center Pivot Hub */}
      <mesh castShadow receiveShadow position={[0, 0, 0]}>
        <cylinderGeometry args={[0.08, 0.08, 0.12, 32]} />
        {material}
      </mesh>
      
      {/* Central Shaft connecting to base */}
      <mesh castShadow receiveShadow position={[0, -1.25, 0]}>
        <cylinderGeometry args={[0.04, 0.04, 2.5, 32]} />
        {material}
      </mesh>
    </group>
  );
};

const InteractionPlane = () => (
  <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 2.5, 0]} visible={false}>
    <planeGeometry args={[20, 20]} />
  </mesh>
);

const Labels = () => {
  return (
    <group rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]}>
      <mesh>
        <ringGeometry args={[3.7, 3.72, 128]} />
        <meshBasicMaterial color="#ffffff" opacity={0.15} transparent />
      </mesh>
      
      {/* Cardinal Directions on the ring */}
      <Text position={[0, 3.9, 0]} fontSize={0.2} color="rgba(255,255,255,0.6)" font="https://fonts.gstatic.com/s/inter/v12/UcCO3FwrK3iLTeHuS_fvQtMwCp50KnMw2boKoduKmMEVuLyfAZ9hjp-Ek-_EeA.woff">N</Text>
      <Text position={[0, -3.9, 0]} fontSize={0.2} color="rgba(255,255,255,0.6)" font="https://fonts.gstatic.com/s/inter/v12/UcCO3FwrK3iLTeHuS_fvQtMwCp50KnMw2boKoduKmMEVuLyfAZ9hjp-Ek-_EeA.woff">S</Text>
      <Text position={[3.9, 0, 0]} fontSize={0.2} color="rgba(255,255,255,0.6)" rotation={[0, 0, -Math.PI/2]} font="https://fonts.gstatic.com/s/inter/v12/UcCO3FwrK3iLTeHuS_fvQtMwCp50KnMw2boKoduKmMEVuLyfAZ9hjp-Ek-_EeA.woff">E</Text>
      <Text position={[-3.9, 0, 0]} fontSize={0.2} color="rgba(255,255,255,0.6)" rotation={[0, 0, Math.PI/2]} font="https://fonts.gstatic.com/s/inter/v12/UcCO3FwrK3iLTeHuS_fvQtMwCp50KnMw2boKoduKmMEVuLyfAZ9hjp-Ek-_EeA.woff">W</Text>
    </group>
  );
};

const Compass = ({ windDirection, windSpeed }: { windDirection: number, windSpeed: number }) => {
  return (
    <group>
      {/* Glass Disc */}
      <mesh receiveShadow castShadow position={[0, 0, 0]}>
        <cylinderGeometry args={[4, 4, 0.15, 64]} />
        <meshPhysicalMaterial 
          color="#000000"
          roughness={0.05}
          metalness={0.8}
          clearcoat={1}
          clearcoatRoughness={0.05}
          envMapIntensity={2.5}
        />
      </mesh>
      
      {/* Central Hub Base for Needle */}
      <mesh receiveShadow castShadow position={[0, 0.1, 0]}>
        <cylinderGeometry args={[0.15, 0.2, 0.2, 32]} />
        <meshStandardMaterial color="#fbbf24" roughness={0.2} metalness={1} />
      </mesh>
      
      {/* Outer Ring */}
      <mesh position={[0, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <torusGeometry args={[4, 0.02, 64, 100]} />
        <meshStandardMaterial color="#333" roughness={0.2} metalness={0.8} />
      </mesh>

      <Labels />
      <Pillars windDirection={windDirection} windSpeed={windSpeed} />
      <Needle windDirection={windDirection} />
    </group>
  );
};

export default function WindCompass3D() {
  const [selectedLocation, setSelectedLocation] = useState(LOCATIONS[0]);
  const [weather, setWeather] = useState({
    windSpeed: 15,
    windDirection: 0,
    temperature: 20,
    isDay: 1
  });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let demoInterval: NodeJS.Timeout;

    if (selectedLocation.name === 'Demo') {
      setLoading(false);
      
      // State for smooth animation
      let currentDir = 0;
      let targetDir = Math.random() * 360;
      let currentSpeed = 20;
      let targetSpeed = 20;
      let lastDirChange = 0;
      let lastSpeedChange = 0;
      
      const updateDemo = () => {
        const now = Date.now();
        
        // Update Direction Target randomly every 2-5 seconds
        if (now - lastDirChange > 2000 + Math.random() * 3000) {
          targetDir = Math.random() * 360;
          lastDirChange = now;
        }
        
        // Update Speed Target randomly every 1-4 seconds
        if (now - lastSpeedChange > 1000 + Math.random() * 3000) {
          // Random speed between 20 and 40 km/h so pillars stay well below the needle
          targetSpeed = 20 + Math.random() * 20;
          lastSpeedChange = now;
        }
        
        // Smoothly interpolate Direction
        let diff = targetDir - currentDir;
        // Shortest path rotation logic
        while (diff > 180) diff -= 360;
        while (diff < -180) diff += 360;
        
        // Easing factor for direction (smooth turns)
        currentDir += diff * 0.02;
        
        // Smoothly interpolate Speed (gusts)
        currentSpeed += (targetSpeed - currentSpeed) * 0.03;
        
        // Add subtle high-frequency noise (jitter)
        const jitter = Math.sin(now * 0.005) * 2;
        
        // Temperature varies slowly based on time
        const time = now * 0.0001;
        const newTemp = 18 + 5 * Math.sin(time);

        setWeather({
          windSpeed: Math.max(0, Number((currentSpeed + jitter).toFixed(1))),
          windDirection: Math.round(((currentDir % 360) + 360) % 360),
          temperature: Number(newTemp.toFixed(1)),
          isDay: 1
        });
      };
      
      demoInterval = setInterval(updateDemo, 30); 
    } else {
      const fetchWeather = async () => {
        setLoading(true);
        try {
          const res = await fetch(
            `https://api.open-meteo.com/v1/forecast?latitude=${selectedLocation.lat}&longitude=${selectedLocation.lon}&current_weather=true`
          );
          const data = await res.json();
          if (data.current_weather) {
            setWeather({
              windSpeed: data.current_weather.windspeed,
              windDirection: data.current_weather.winddirection,
              temperature: data.current_weather.temperature,
              isDay: data.current_weather.is_day
            });
          }
        } catch (error) {
          console.error("Failed to fetch weather", error);
        } finally {
          setLoading(false);
        }
      };

      fetchWeather();
      const interval = setInterval(fetchWeather, 60000); // Update every minute
      return () => clearInterval(interval);
    }

    return () => {
      if (demoInterval) clearInterval(demoInterval);
    };
  }, [selectedLocation]);

  return (
    <div className="w-full h-screen bg-[#09090b] text-white relative overflow-hidden font-sans selection:bg-emerald-500/30">
      {/* Header */}
      <div className="absolute top-0 left-0 w-full p-8 z-10 flex justify-between items-start pointer-events-none">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <div className="w-8 h-8 rounded-lg bg-amber-400/10 border border-amber-400/20 flex items-center justify-center text-amber-400">
              <LucideWind size={18} />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-white">WIND <span className="text-amber-400">COMPASS</span></h1>
          </div>
          <p className="text-zinc-500 text-xs uppercase tracking-[0.2em] font-medium ml-11">
            Global Meteorology Unit
          </p>
        </div>

        <div className="pointer-events-auto">
          <div className="relative">
            <select 
              className="appearance-none bg-zinc-900/80 border border-zinc-800 text-white text-sm rounded-lg px-4 py-2 pr-10 focus:outline-none focus:border-emerald-500/50 transition-colors cursor-pointer min-w-[160px]"
              value={selectedLocation.name}
              onChange={(e) => {
                const loc = LOCATIONS.find(l => l.name === e.target.value);
                if (loc) setSelectedLocation(loc);
              }}
            >
              {LOCATIONS.map(loc => (
                <option key={loc.name} value={loc.name}>{loc.name}</option>
              ))}
            </select>
            <LucideMapPin className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" size={14} />
          </div>
        </div>
      </div>

      {/* 3D Scene */}
      <div className="absolute inset-0 z-0">
        <Canvas shadows camera={{ position: [0, 6, 8], fov: 35 }} gl={{ toneMappingExposure: 2.2 }}>
          <color attach="background" args={['#1c1c22']} />
          <fog attach="fog" args={['#1c1c22', 18, 40]} />
          
          {/* Base fill — no harsh shadows */}
          <ambientLight intensity={6.0} color="#ffffff" />
          <hemisphereLight args={['#e8f4ff', '#909090', 4.0]} />

          {/* Key light from camera side */}
          <directionalLight position={[3, 9, 7]} intensity={8} color="#ffffff" castShadow shadow-mapSize-width={2048} shadow-mapSize-height={2048} />
          {/* Back fill */}
          <directionalLight position={[-4, 7, -6]} intensity={6} color="#ddeeff" />

          {/* Four lateral lights at pillar height to illuminate cylinder sides */}
          <directionalLight position={[7, 2, 0]}  intensity={6} color="#ffffff" />
          <directionalLight position={[-7, 2, 0]} intensity={6} color="#ffffff" />
          <directionalLight position={[0, 2, 7]}  intensity={6} color="#ffffff" />
          <directionalLight position={[0, 2, -7]} intensity={5} color="#eef4ff" />

          {/* Close overhead point for disc reflections */}
          <pointLight position={[0, 6, 0]} intensity={15} color="#ffffff" distance={14} decay={2} />
          {/* Rim accent lights encircling the disc */}
          <pointLight position={[ 5, 2.5,  0]} intensity={10} color="#ffffff" distance={10} decay={2} />
          <pointLight position={[-5, 2.5,  0]} intensity={10} color="#ffffff" distance={10} decay={2} />
          <pointLight position={[ 0, 2.5,  5]} intensity={10} color="#ffffff" distance={10} decay={2} />
          <pointLight position={[ 0, 2.5, -5]} intensity={10} color="#ffffff" distance={10} decay={2} />
          
          <Compass windDirection={weather.windDirection} windSpeed={weather.windSpeed} />
          
          <InteractionPlane />
          <OrbitControls 
            enablePan={true} 
            enableDamping={true}
            dampingFactor={0.05}
            minPolarAngle={Math.PI / 6} 
            maxPolarAngle={Math.PI / 2.2}
            maxDistance={15}
            minDistance={5}
          />
          <Environment preset="warehouse" />
        </Canvas>
      </div>

      {/* Bottom Metrics Panel */}
      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-10 pointer-events-none">
        <div className="flex items-center gap-6">
          {/* Wind Speed */}
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-light text-white tabular-nums">{weather.windSpeed}</span>
            <span className="text-xs text-zinc-500 uppercase tracking-widest">km/h</span>
          </div>

          <div className="w-px h-4 bg-zinc-700" />

          {/* Direction */}
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-light text-white tabular-nums">{weather.windDirection}°</span>
            <span className="text-xs text-zinc-500 uppercase tracking-widest">{getCardinalDirection(weather.windDirection)}</span>
          </div>

          <div className="w-px h-4 bg-zinc-700" />

          {/* Temperature */}
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-light text-white tabular-nums">{weather.temperature}°</span>
            <span className="text-xs text-zinc-500 uppercase tracking-widest">C</span>
          </div>
        </div>
      </div>
      
      {/* Loading Indicator */}
      {loading && (
        <div className="absolute top-8 right-48 text-xs text-emerald-500 font-mono animate-pulse">
          SYNCING...
        </div>
      )}
    </div>
  );
}

function getCardinalDirection(angle: number) {
  const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return directions[Math.round(angle / 45) % 8];
}
