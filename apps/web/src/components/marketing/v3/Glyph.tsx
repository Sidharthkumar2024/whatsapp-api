// One small mark for a channel or a "works with" name (landing v3): a brand
// mark or a plain icon.

import type { LucideIcon } from "lucide-react";
import { BrandIcon, type BrandName } from "./brandIcons";

export type GlyphSpec =
  | { brand: BrandName }
  | { Icon: LucideIcon; color?: string };

export function Glyph({ spec, className = "" }: { spec: GlyphSpec; className?: string }) {
  if ("brand" in spec) return <BrandIcon name={spec.brand} className={className} />;
  const { Icon, color } = spec;
  return <Icon aria-hidden="true" className={className} style={color ? { color } : undefined} />;
}
