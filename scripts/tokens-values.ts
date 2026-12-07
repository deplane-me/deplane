// A design token's value, read from design/tokens/ (W3C Design Tokens
// 2025.10's shapes, checked here) and written as CSS or Swift. scripts/tokens.ts
// puts them in files.
import type { TransformedToken } from 'style-dictionary/types';
import { z } from 'zod';

/** Where a token keeps what DTCG has no field for: its light value, whether the Mac has it. */
const EXTENSION = 'app.deplane';

const Hex = z.string().regex(/^#[0-9a-f]{6}$/u);
const byte = (hex: string, index: number): number =>
  Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
const Color = z
  .object({
    colorSpace: z.literal('srgb'),
    components: z.tuple([z.number(), z.number(), z.number()]),
    alpha: z.number().min(0).max(1).optional(),
    hex: Hex,
  })
  .refine(
    ({ components, hex }) =>
      components.every((component, index) => Math.abs(component - byte(hex, index) / 255) < 0.0001),
    { message: "a colour's components and its hex disagree" },
  );
type ColorValue = z.infer<typeof Color>;
export const Dimension = z.object({ value: z.number(), unit: z.enum(['px', 'rem']) });
type DimensionValue = z.infer<typeof Dimension>;
const Shadow = z.array(
  z.object({
    color: Color,
    offsetX: Dimension,
    offsetY: Dimension,
    blur: Dimension,
    spread: Dimension,
    inset: z.boolean().optional(),
  }),
);
type ShadowValue = z.infer<typeof Shadow>;
export const Typography = z.object({
  fontFamily: z.array(z.string()),
  fontSize: Dimension,
  fontWeight: z.number(),
  letterSpacing: Dimension,
  lineHeight: z.number(),
});
const Duration = z.object({ value: z.number(), unit: z.enum(['ms', 's']) });
const CubicBezier = z.tuple([z.number(), z.number(), z.number(), z.number()]);
const Extension = z.object({ light: z.unknown().optional(), mac: z.boolean().optional() });
const Extensions = z.record(z.string(), z.unknown()).optional();

export const extensionOf = (token: TransformedToken): z.infer<typeof Extension> =>
  Extension.parse(Extensions.parse(token.original.$extensions)?.[EXTENSION] ?? {});

/** `color.on-fill` → `on-fill`. */
export const nameOf = (token: TransformedToken): string => token.path.slice(1).join('-');

export const dimension = ({ value, unit }: DimensionValue): string => `${String(value)}${unit}`;

const color = ({ alpha, hex }: ColorValue): string => {
  if (alpha === undefined || alpha === 1) {
    return hex;
  }
  const [red, green, blue] = [0, 1, 2].map((index) => String(byte(hex, index)));
  return `rgb(${red} ${green} ${blue} / ${String(alpha)})`;
};

const shadow = (layers: ShadowValue): string =>
  layers
    .map((layer) =>
      [
        layer.inset === true ? 'inset' : '',
        dimension(layer.offsetX),
        dimension(layer.offsetY),
        dimension(layer.blur),
        dimension(layer.spread),
        color(layer.color),
      ]
        .filter((part) => part !== '')
        .join(' '),
    )
    .join(', ');

const fontFamily = (names: string[]): string =>
  names.map((name) => (/^[\w-]+$/u.test(name) ? name : `"${name}"`)).join(', ');

/** A token's value as CSS, the light theme's or the dark (the default's). */
export const css = (token: TransformedToken, theme: 'dark' | 'light'): string => {
  const raw: unknown =
    theme === 'light' ? (extensionOf(token).light ?? token.$value) : token.$value;
  switch (token.$type ?? '') {
    case 'color': {
      return color(Color.parse(raw));
    }
    case 'shadow': {
      return shadow(Shadow.parse(raw));
    }
    case 'dimension': {
      return dimension(Dimension.parse(raw));
    }
    case 'fontFamily': {
      return fontFamily(z.array(z.string()).parse(raw));
    }
    case 'duration': {
      const { value, unit } = Duration.parse(raw);
      return `${String(value)}${unit}`;
    }
    case 'cubicBezier': {
      return `cubic-bezier(${CubicBezier.parse(raw).join(', ')})`;
    }
    default: {
      throw new Error(`${token.path.join('.')}: no CSS for a ${String(token.$type)} token`);
    }
  }
};

/** An opaque colour as Swift's `0x0A0C0F`, as Theme.swift writes them. */
export const swiftHex = (value: unknown): string => {
  const parsed = Color.parse(value);
  if (parsed.alpha !== undefined && parsed.alpha !== 1) {
    throw new Error(`${parsed.hex}: Swift takes opaque colours only`);
  }
  return `0x${parsed.hex.slice(1).toUpperCase()}`;
};
