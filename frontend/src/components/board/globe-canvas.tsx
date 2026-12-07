import createGlobe, { type COBEOptions } from 'cobe';
import { useEffect, useRef } from 'react';

import { facing, focusOf, type GlobeRoute } from '@/model/globe.ts';

// The Globe's drawing (globe.tsx loads this only when it draws): cobe on a
// canvas, turning to face the tracked flights, then drifting slowly. cobe's
// colours are 0–1 RGB: the Board's (design/tokens/).

type Rgb = [number, number, number];

const rgb = (hex: number): Rgb => [
  ((hex >> 16) & 0xff) / 255,
  ((hex >> 8) & 0xff) / 255,
  (hex & 0xff) / 255,
];

type Look = Pick<
  COBEOptions,
  'dark' | 'diffuse' | 'mapBrightness' | 'mapBaseBrightness' | 'baseColor' | 'glowColor'
> & { ink: Rgb; sky: Rgb };

/** The Earth and its glow, and the ink and sky the routes are drawn in, per theme. */
const LOOKS: Record<'dark' | 'light', Look> = {
  dark: {
    dark: 1,
    diffuse: 1.4,
    mapBrightness: 5,
    mapBaseBrightness: 0.02,
    baseColor: rgb(0x2a4f7c),
    glowColor: rgb(0x123a66),
    ink: rgb(0xf2f4f7),
    sky: rgb(0x6fb7ff),
  },
  light: {
    dark: 0,
    diffuse: 1.6,
    mapBrightness: 9,
    mapBaseBrightness: 0.05,
    baseColor: rgb(0xdbe8f5),
    glowColor: rgb(0xe3ebf3),
    ink: rgb(0x14171c),
    sky: rgb(0x2b78cc),
  },
};

/** How much of the way left it turns each frame, and how fast it drifts once there. */
const EASE = 0.035;
const DRIFT = 0.0006;
/** It starts this far (radians) short of the flights, and turns to them. */
const WIND_UP = 0.8;

function optionsFor(routes: GlobeRoute[], dark: boolean, pixels: number): COBEOptions {
  const { ink, sky, ...look } = LOOKS[dark ? 'dark' : 'light'];
  const ratio = Math.min(2, globalThis.devicePixelRatio || 1);
  const { phi, theta } = facing(focusOf(routes));
  return {
    ...look,
    width: pixels * ratio,
    height: pixels * ratio,
    devicePixelRatio: ratio,
    phi: phi - WIND_UP,
    theta,
    mapSamples: 16_000,
    markerColor: sky,
    markerElevation: 0.01,
    arcColor: sky,
    arcWidth: 0.6,
    arcHeight: 0.25,
    arcs: routes.map((route) => ({
      from: route.from,
      to: route.to,
      color: route.flying ? sky : ink,
    })),
    markers: routes.flatMap((route) => [
      { location: route.from, size: 0.025, color: ink },
      { location: route.to, size: 0.025, color: ink },
      ...(route.at === undefined ? [] : [{ location: route.at, size: 0.06, color: sky }]),
    ]),
  };
}

/** Draws the globe on a canvas, turning to the flights and then drifting; answers how to stop. */
function draw(element: HTMLCanvasElement, routes: GlobeRoute[], dark: boolean): () => void {
  const options = optionsFor(routes, dark, Math.max(1, element.offsetWidth));
  const target = options.phi + WIND_UP;
  let phi = options.phi;
  let arrived = false;
  const globe = createGlobe(element, options);
  let frame = 0;
  const turn = () => {
    arrived ||= target - phi < 0.002;
    phi += arrived ? DRIFT : (target - phi) * EASE;
    globe.update({ phi });
    frame = requestAnimationFrame(turn);
  };
  frame = requestAnimationFrame(turn);
  element.style.opacity = '1';
  return () => {
    cancelAnimationFrame(frame);
    globe.destroy();
  };
}

const nothing = () => {};

export default function GlobeCanvas({ routes, dark }: { routes: GlobeRoute[]; dark: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  // Drawn again when the routes change: pass the same array while they don't.
  useEffect(() => {
    const element = canvas.current;
    return element === null ? nothing : draw(element, routes, dark);
  }, [routes, dark]);

  return (
    <canvas
      ref={canvas}
      className="size-full opacity-0 transition-opacity duration-1000 [contain:layout_paint_size]"
    />
  );
}
