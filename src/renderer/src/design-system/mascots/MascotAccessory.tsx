import type { ComponentType } from 'react';
import type { MascotAccessory as AccessoryId, MascotHue } from '@/domain';
import { Cap, Beanie, Crown, TopHat, Tuft } from './accessories/Hats';
import { Glasses, Headphones, Monocle, Sunglasses } from './accessories/Eyewear';
import { Cigar, Earring, Moustache } from './accessories/FaceWear';
import type { AccessoryProps } from './accessories/materials';
import { BowTie, Scarf } from './accessories/NeckWear';
import { mascotHueDegrees } from './color';

const drawings: Record<Exclude<AccessoryId, 'none'>, ComponentType<AccessoryProps>> = {
  cap: Cap,
  beanie: Beanie,
  tophat: TopHat,
  crown: Crown,
  tuft: Tuft,
  headphones: Headphones,
  glasses: Glasses,
  sunglasses: Sunglasses,
  monocle: Monocle,
  moustache: Moustache,
  cigar: Cigar,
  earring: Earring,
  bowtie: BowTie,
  scarf: Scarf,
};

/** Fabric for hats, ties and scarves: a contrasting hue that still feels chosen, not random. */
const fabricFor: Record<MascotHue, number> = {
  coral: 245,
  tangerine: 250,
  honey: 275,
  moss: 25,
  mint: 300,
  lagoon: 30,
  sky: 55,
  iris: 85,
  orchid: 200,
  cocoa: 25,
  fog: 25,
};

export interface MascotAccessoryProps extends Omit<AccessoryProps, 'fabric'> {
  accessory: AccessoryId;
  hue: MascotHue;
}

/** Draws the one accessory a mascot wears, anchored to its silhouette. */
export function MascotAccessory({ accessory, hue, ...props }: MascotAccessoryProps) {
  if (accessory === 'none') return null;
  const Drawing = drawings[accessory];
  if (!Drawing) return null;
  return (
    <g className="km-accessory" data-accessory={accessory}>
      <Drawing {...props} fabric={fabricFor[hue] ?? mascotHueDegrees(hue) + 150} />
    </g>
  );
}

/** Accessories drawn over the eyes; they follow the face boost on small mascots. */
export const eyewear: ReadonlySet<AccessoryId> = new Set(['glasses', 'sunglasses', 'monocle']);
