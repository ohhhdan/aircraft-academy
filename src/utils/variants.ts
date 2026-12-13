import variantsJson from '../content/variants.json';

export interface Variant {
  name: string;
  image: string;
  tell: string;
}

export interface VariantGroup {
  id: string;
  title: string;
  aircraftIds: string[];
  variants: Variant[];
}

export const variantGroups = variantsJson as VariantGroup[];

export function getVariantGroup(aircraftId: string): VariantGroup | undefined {
  return variantGroups.find((g) => g.aircraftIds.includes(aircraftId));
}
