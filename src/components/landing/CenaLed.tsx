"use client";

import "@/lib/silenciar-avisos";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

/** Estado compartilhado entre o DOM (mouse, rótulos) e a cena, sem re-renderizar o React a cada frame. */
export type Compartilhado = {
  mouse: { x: number; y: number; ativo: boolean };
  curvatura: number; // 0 = postura correta, 1 = curvado
  aoMudarEstado?: (curvado: boolean, curvatura: number) => void;
};

const VERDE = new THREE.Color("#22ff88");
const AMARELO = new THREE.Color("#ffd21f");
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** PRNG determinístico (mulberry32): mesmas partículas a cada render, sem Math.random no render. */
function aleatorio(semente: number) {
  return () => {
    semente |= 0; semente = (semente + 0x6d2b79f5) | 0;
    let t = Math.imul(semente ^ (semente >>> 15), 1 | semente);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Esqueleto da figura em função da curvatura s (0..1). */
function esqueleto(s: number) {
  const espinha = [
    v(0, -1.45, 0),
    v(0, -0.85, -0.06 - 0.08 * s),
    v(0, -0.15, -0.1 - 0.32 * s),
    v(0, 0.42, -0.04 - 0.12 * s + 0.0),
    v(0, 0.74 - 0.1 * s, 0.02 + 0.38 * s),
    v(0, 1.02 - 0.2 * s, 0.06 + 0.62 * s),
  ];
  const ombroY = 0.56 - 0.08 * s, ombroZ = 0.02 + 0.28 * s;
  const ombroE = v(-0.78, ombroY, ombroZ), ombroD = v(0.78, ombroY, ombroZ);
  const pescocoBase = espinha[3].clone().lerp(espinha[4], 0.55);
  const cabeca = v(0, 1.36 - 0.28 * s, 0.08 + 0.72 * s);
  const quadE = v(-0.46, -1.45, 0.02), quadD = v(0.46, -1.45, 0.02);
  const bracos = [-1, 1].map(lado => [
    lado < 0 ? ombroE : ombroD,
    v(0.92 * lado, -0.28 - 0.05 * s, 0.12 + 0.22 * s),
    v(0.62 * lado, -0.98, 0.62 + 0.12 * s),
  ]);
  const pernas = [-1, 1].map(lado => [
    lado < 0 ? quadE : quadD,
    v(0.5 * lado, -1.55, 1.05),
    v(0.48 * lado, -2.55, 1.15),
  ]);
  // "Costelas": anéis em volta do tronco, acompanhando a espinha
  const curvaEsp = new THREE.CatmullRomCurve3(espinha.slice(0, 4));
  const costelas = [0.2, 0.42, 0.64, 0.86].map((t, i) => {
    const c = curvaEsp.getPoint(t);
    const rx = 0.5 + 0.12 * Math.sin(Math.PI * t) + (i === 3 ? 0.08 : 0), rz = 0.3;
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 40; k++) {
      const a = (k / 40) * Math.PI * 2;
      pts.push(v(c.x + Math.cos(a) * rx, c.y, c.z + 0.18 + Math.sin(a) * rz));
    }
    return pts;
  });
  return { espinha, pescocoBase, cabeca, ombroE, ombroD, quadE, quadD, bracos, pernas, costelas };
}

type Curva = { curva: THREE.Curve<THREE.Vector3>; peso: number; fechada?: boolean };

function curvasDaFigura(s: number): Curva[] {
  const e = esqueleto(s);
  const cr = (pts: THREE.Vector3[], fechada = false) => new THREE.CatmullRomCurve3(pts, fechada, "centripetal");
  return [
    { curva: cr([...e.espinha.slice(0, 4), e.pescocoBase, e.cabeca.clone().add(v(0, -0.34, -0.04))]), peso: 1.4 },
    { curva: cr([e.ombroE, v(0, e.ombroE.y + 0.06, e.ombroE.z - 0.02), e.ombroD]), peso: 1.1 },
    { curva: cr([e.quadE, v(0, -1.38, -0.02), e.quadD]), peso: 1 },
    ...e.bracos.map(b => ({ curva: cr(b), peso: 0.8 })),
    ...e.pernas.map(p => ({ curva: cr(p), peso: 0.7 })),
    ...e.costelas.map(c => ({ curva: cr(c, true), peso: 0.45, fechada: true })),
  ];
}

const PASSO_LED = 0.07;

function FiguraLed({ estado: compRef }: { estado: React.RefObject<Compartilhado> }) {
  const grupo = useRef<THREE.Group>(null!);
  const cabecaRef = useRef<THREE.Group>(null!);
  const haloRef = useRef<THREE.Mesh>(null!);
  const leds = useRef<THREE.InstancedMesh>(null!);
  const tubos = useRef<THREE.Group>(null!);
  const estado = useRef({ s: 0, sTubos: -1, rotY: 0, rotX: 0, curvado: false });
  const MAX_LEDS = 900;

  const materialTubo = useMemo(() => new THREE.MeshBasicMaterial({ color: VERDE.clone().multiplyScalar(0.6), toneMapped: false, transparent: true, opacity: 0.55 }), []);
  const materialAnel = useMemo(() => new THREE.MeshBasicMaterial({ color: VERDE.clone().multiplyScalar(2.2), toneMapped: false }), []);
  const temp = useMemo(() => ({ m: new THREE.Matrix4(), c: new THREE.Color(), p: new THREE.Vector3() }), []);

  useEffect(() => () => { materialTubo.dispose(); materialAnel.dispose(); }, [materialTubo, materialAnel]);

  useFrame((st, dt) => {
    const t = st.clock.elapsedTime;
    const es = estado.current;
    const comp = compRef.current;
    const { mouse } = comp;

    // curvatura: cursor na metade de baixo = curvado; sem mouse (toque), anima sozinho
    const alvo = mouse.ativo ? THREE.MathUtils.clamp((-mouse.y - 0.05) / 0.75, 0, 1) : (Math.sin(t * 0.45) * 0.5 + 0.5) * 0.85;
    es.s = THREE.MathUtils.damp(es.s, alvo, 3.2, dt);
    comp.curvatura = es.s;
    const curvado = es.s > 0.45;
    if (curvado !== es.curvado) { es.curvado = curvado; comp.aoMudarEstado?.(curvado, es.s); }

    // gira o corpo e (mais) a cabeça na direção do cursor
    const mx = mouse.ativo ? mouse.x : Math.sin(t * 0.3) * 0.5;
    const my = mouse.ativo ? mouse.y : 0;
    es.rotY = THREE.MathUtils.damp(es.rotY, mx * 0.75, 4, dt);
    es.rotX = THREE.MathUtils.damp(es.rotX, -my * 0.12, 4, dt);
    grupo.current.rotation.set(es.rotX, es.rotY, 0);
    // telas largas: figura à direita, longe do título; telas estreitas: centralizada atrás do texto
    const aspecto = st.size.width / Math.max(1, st.size.height);
    const alvoX = aspecto > 1.15 ? Math.min(2.1, (aspecto - 1) * 2.6) : 0;
    grupo.current.position.x = THREE.MathUtils.damp(grupo.current.position.x, alvoX, 3, dt);
    grupo.current.position.y = -0.1 + Math.sin(t * 1.1) * 0.03;

    const cor = temp.c.copy(VERDE).lerp(AMARELO, THREE.MathUtils.smoothstep(es.s, 0.2, 0.7));

    // reconstrói os tubos só quando a curvatura muda de verdade
    if (Math.abs(es.s - es.sTubos) > 0.008) {
      es.sTubos = es.s;
      const curvas = curvasDaFigura(es.s);
      tubos.current.children.forEach(m => (m as THREE.Mesh).geometry.dispose());
      tubos.current.clear();
      for (const c of curvas) {
        const geo = new THREE.TubeGeometry(c.curva, c.fechada ? 60 : 48, 0.011 * c.peso, 6, !!c.fechada);
        tubos.current.add(new THREE.Mesh(geo, materialTubo));
      }
      // LEDs distribuídos pelo comprimento de cada curva
      let i = 0, acumulado = 0;
      for (const c of curvas) {
        const n = Math.max(2, Math.floor(c.curva.getLength() / PASSO_LED));
        for (let k = 0; k < n && i < MAX_LEDS; k++, i++) {
          c.curva.getPointAt(k / n, temp.p);
          const escala = 0.022 * c.peso;
          temp.m.makeScale(escala, escala, escala).setPosition(temp.p);
          leds.current.setMatrixAt(i, temp.m);
          leds.current.userData.fase ??= new Float32Array(MAX_LEDS);
          (leds.current.userData.fase as Float32Array)[i] = acumulado + k * PASSO_LED;
        }
        acumulado += c.curva.getLength();
      }
      leds.current.count = i;
      leds.current.instanceMatrix.needsUpdate = true;
      const e = esqueleto(es.s);
      cabecaRef.current.position.copy(e.cabeca);
    }
    materialTubo.color.copy(cor).multiplyScalar(0.55);
    materialAnel.color.copy(cor).multiplyScalar(2.4);

    // brilho em onda correndo pela fita
    const fase = leds.current.userData.fase as Float32Array | undefined;
    if (fase) {
      const velocidade = 2.4 + es.s * 2;
      for (let i = 0; i < leds.current.count; i++) {
        const onda = 0.5 + 0.5 * Math.sin(fase[i] * 9 - t * velocidade * 2.2);
        const b = 0.55 + 3.2 * onda * onda * onda;
        temp.c.copy(VERDE).lerp(AMARELO, THREE.MathUtils.smoothstep(es.s, 0.2, 0.7)).multiplyScalar(b);
        leds.current.setColorAt(i, temp.c);
      }
      if (leds.current.instanceColor) leds.current.instanceColor.needsUpdate = true;
    }

    // a cabeça olha mais para o cursor que o corpo; o halo gira
    cabecaRef.current.rotation.set(-my * 0.15 + es.s * 0.5, mx * 0.35, 0);
    haloRef.current.rotation.z = t * 0.6;
  });

  return (
    <group ref={grupo} position={[0, -0.1, 0]} scale={0.86}>
      <group ref={tubos} />
      <instancedMesh ref={leds} args={[undefined, undefined, MAX_LEDS]} frustumCulled={false}>
        <sphereGeometry args={[1, 10, 10]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <group ref={cabecaRef}>
        {/* contorno da cabeça e "olhos" */}
        <mesh material={materialAnel}>
          <torusGeometry args={[0.36, 0.014, 8, 72]} />
        </mesh>
        <mesh material={materialAnel} position={[0, 0.05, 0.3]} rotation={[0, 0, Math.PI / 2]}>
          <capsuleGeometry args={[0.012, 0.36, 4, 8]} />
        </mesh>
        <mesh ref={haloRef} material={materialAnel} position={[0, 0.58, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.3, 0.01, 6, 64, Math.PI * 1.6]} />
        </mesh>
      </group>
    </group>
  );
}

function Particulas() {
  const ref = useRef<THREE.Points>(null!);
  const geo = useMemo(() => {
    const n = 1400, pos = new Float32Array(n * 3), rnd = aleatorio(20261214);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (rnd() - 0.5) * 26;
      pos[i * 3 + 1] = (rnd() - 0.5) * 14;
      pos[i * 3 + 2] = -rnd() * 18 + 2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    return g;
  }, []);
  useEffect(() => () => geo.dispose(), [geo]);
  useFrame((_, dt) => { ref.current.rotation.y += dt * 0.012; });
  return (
    <points ref={ref} geometry={geo}>
      <pointsMaterial size={0.035} color="#5cffb0" transparent opacity={0.55} sizeAttenuation depthWrite={false} />
    </points>
  );
}

function Piso() {
  const grade = useMemo(() => {
    const g = new THREE.GridHelper(40, 60, "#22ff88", "#0f3a26");
    (g.material as THREE.Material).transparent = true;
    (g.material as THREE.Material).opacity = 0.35;
    return g;
  }, []);
  const ref = useRef<THREE.GridHelper>(null!);
  useFrame((_, dt) => { ref.current.position.z = (ref.current.position.z + dt * 0.35) % (40 / 60); });
  return <primitive ref={ref} object={grade} position={[0, -2.6, 0]} />;
}

function Camera({ estado }: { estado: React.RefObject<Compartilhado> }) {
  useFrame(({ camera }, dt) => {
    const { x, y, ativo } = estado.current.mouse;
    camera.position.x = THREE.MathUtils.damp(camera.position.x, ativo ? x * 0.45 : 0, 2.5, dt);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, 0.3 + (ativo ? y * 0.25 : 0), 2.5, dt);
    camera.lookAt(0, 0, 0);
  });
  return null;
}

function Brilho() {
  const { gl, scene, camera, size } = useThree();
  const composer = useMemo(() => {
    const c = new EffectComposer(gl);
    c.addPass(new RenderPass(scene, camera));
    c.addPass(new UnrealBloomPass(new THREE.Vector2(size.width, size.height), 0.95, 0.5, 0.1));
    c.addPass(new OutputPass());
    return c;
  }, [gl, scene, camera]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { composer.setSize(size.width, size.height); }, [composer, size]);
  useEffect(() => () => composer.dispose(), [composer]);
  useFrame(() => composer.render(), 1);
  return null;
}

export default function CenaLed({ estado, ativa }: { estado: React.RefObject<Compartilhado>; ativa: boolean }) {
  return (
    <Canvas
      frameloop={ativa ? "always" : "never"}
      dpr={[1, 1.75]}
      camera={{ position: [0, 0.3, 6.2], fov: 38, near: 0.1, far: 60 }}
      gl={{ antialias: false, powerPreference: "high-performance", alpha: false }}
      onCreated={({ scene }) => {
        scene.background = new THREE.Color("#05070a");
        scene.fog = new THREE.Fog("#05070a", 7, 20);
      }}
      aria-hidden
    >
      <Camera estado={estado} />
      <Particulas />
      <Piso />
      <FiguraLed estado={estado} />
      <Brilho />
    </Canvas>
  );
}
