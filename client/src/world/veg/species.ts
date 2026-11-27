/**
 * What each tree is and how it is coloured through the year.
 *
 * A tree record carries kind, height, crown radius, a seed and (for inventory trees) a botanical name. From those we
 * pick a form variant and a genus profile: bark, summer green, Ithaca fall colour, spring bloom, and how long the
 * leaves cling (oaks and beeches keep russet leaves into winter; maples and ash are bare by mid November).
 * Colours here are sRGB hex as they should read in daylight; they are converted to linear for the shader.
 */
import * as THREE from "three";
import { TreeKind } from "../types";
import { VARIANT_INDEX, VARIANTS } from "./variants";

export interface Profile {
  /** Candidate mature forms (variant names). */
  form: string[];
  bark: number;
  barkType: 0 | 1 | 2;
  summer: number;
  /** Fall palette; two entries are mixed per tree. */
  fall: number[];
  /** Fraction of leaves already down at peak colour (0..1). */
  fallDrop: number;
  /** Leaves still clinging in late fall / winter (marcescence). */
  cling: number;
  spring: number;
  /** Spring blossom colours (ornamentals). */
  bloom?: number[];
  evergreen?: boolean;
  /** Deciduous conifer (larch, dawn redwood, bald cypress). */
  decidConifer?: boolean;
}

const G = {
  fallYellow: [0xdcb836, 0xe3c545, 0xcfa630],
  fallOrange: [0xd98a2b, 0xdc9a35, 0xc86a26],
  fallRed: [0xb53a22, 0xc24a26, 0x9c2b24],
  fallRusset: [0x8d4d24, 0x9a5c2c, 0x7c3d22],
  fallMixed: [0xd9a42f, 0xcf7a2a, 0xb9442a, 0xdcb836],
};

const DEF: Profile = {
  form: ["oak", "maple", "tall", "elm", "locust"], bark: 0x5f574d, barkType: 0, summer: 0x47652a,
  fall: [0xdcb836, 0xd98a2b, 0x8d4d24, 0xc86a26, 0xb9442a, 0x9a7a2c], fallDrop: 0.25, cling: 0.02, spring: 0xaec25c,
};
const P = (o: Partial<Profile>): Profile => ({ ...DEF, ...o });

const CONIFER: Profile = P({ form: ["spruce", "pine", "hemlock"], bark: 0x54483e, summer: 0x33512e, fall: [0x2c4628], fallDrop: 0, cling: 1, spring: 0x35522c, evergreen: true });

export const GENUS: Record<string, Profile> = {
  Quercus: P({ form: ["oak", "oak", "tall"], bark: 0x56504a, summer: 0x3d5a26, fall: [...G.fallRusset, 0xa8552a, 0x8f3524], fallDrop: 0.08, cling: 0.3, spring: 0xb9b85c }),
  Acer: P({ form: ["maple"], bark: 0x6b665e, summer: 0x456a2b, fall: [...G.fallOrange, ...G.fallRed, 0xdcb836], fallDrop: 0.2, cling: 0.01, spring: 0xb5b352 }),
  Ulmus: P({ form: ["elm"], bark: 0x5c544b, summer: 0x44632a, fall: G.fallYellow, fallDrop: 0.3, cling: 0.01 }),
  Zelkova: P({ form: ["elm"], bark: 0x77706a, barkType: 1, summer: 0x47652b, fall: [0xc8742a, 0xb9502a, 0xd9a42f], fallDrop: 0.2, cling: 0.02 }),
  Gleditsia: P({ form: ["locust"], bark: 0x4d453e, summer: 0x5b7a34, fall: [0xe0c53c, 0xd9b834], fallDrop: 0.45, cling: 0 }),
  Robinia: P({ form: ["locust"], bark: 0x4b443c, summer: 0x567430, fall: [0xcfb23a, 0xb9a23a], fallDrop: 0.4, cling: 0 }),
  Gymnocladus: P({ form: ["locust"], bark: 0x554d45, summer: 0x4d6c2e, fall: G.fallYellow, fallDrop: 0.45, cling: 0 }),
  Styphnolobium: P({ form: ["locust", "maple"], bark: 0x5a524a, summer: 0x4f7030, fall: G.fallYellow, fallDrop: 0.3, cling: 0 }),
  Platanus: P({ form: ["tall"], bark: 0x7c7a64, barkType: 2, summer: 0x4c6b2e, fall: [0xb89045, 0xa57a35, 0xc8a84a], fallDrop: 0.25, cling: 0.05 }),
  Liriodendron: P({ form: ["tall"], bark: 0x625a50, summer: 0x4a6e2c, fall: G.fallYellow, fallDrop: 0.25, cling: 0 }),
  Tilia: P({ form: ["maple", "tall"], bark: 0x5d564d, summer: 0x426227, fall: [0xd6ba3a, 0xc9b23c], fallDrop: 0.3, cling: 0.01 }),
  Fraxinus: P({ form: ["maple", "tall"], bark: 0x625c54, summer: 0x47672b, fall: [0xd9b634, 0x8a4658, 0xb96a3a], fallDrop: 0.45, cling: 0 }),
  Juglans: P({ form: ["locust", "oak"], bark: 0x4c443c, summer: 0x4d6c2d, fall: G.fallYellow, fallDrop: 0.55, cling: 0 }),
  Carya: P({ form: ["tall", "oak"], bark: 0x625b53, summer: 0x47672a, fall: [0xd9a830, 0xc9902c], fallDrop: 0.25, cling: 0.03 }),
  Celtis: P({ form: ["elm", "oak"], bark: 0x69635b, summer: 0x4a6a2c, fall: G.fallYellow, fallDrop: 0.35, cling: 0 }),
  Fagus: P({ form: ["oak", "maple"], bark: 0x8b8a84, barkType: 1, summer: 0x41612a, fall: [0xb5782e, 0xc99a34, 0xa5642a], fallDrop: 0.1, cling: 0.4 }),
  Carpinus: P({ form: ["maple"], bark: 0x77736c, barkType: 1, summer: 0x44642a, fall: [0xd9a830, 0xc8782a], fallDrop: 0.15, cling: 0.25 }),
  Ostrya: P({ form: ["maple"], bark: 0x6a6258, summer: 0x47672b, fall: G.fallYellow, fallDrop: 0.2, cling: 0.2 }),
  Betula: P({ form: ["birch"], bark: 0xe2ded3, barkType: 1, summer: 0x55742f, fall: [0xe3c83c, 0xdcb836], fallDrop: 0.35, cling: 0 }),
  Populus: P({ form: ["birch", "tall"], bark: 0xb9b7a6, barkType: 1, summer: 0x52722f, fall: [0xe3c83c, 0xdcb836], fallDrop: 0.35, cling: 0 }),
  Salix: P({ form: ["elm"], bark: 0x5c5448, summer: 0x5e7c38, fall: [0xcfc04a, 0xb9b048], fallDrop: 0.2, cling: 0.05, spring: 0xc2cf58 }),
  Ginkgo: P({ form: ["maple", "birch"], bark: 0x6c665c, summer: 0x4f7230, fall: [0xe8cb30, 0xe3c228], fallDrop: 0.2, cling: 0 }),
  Liquidambar: P({ form: ["maple"], bark: 0x5f5850, summer: 0x44682b, fall: [0x9a2a33, 0xc2452a, 0xd98a2b, 0x6e2a4a], fallDrop: 0.15, cling: 0.03 }),
  Nyssa: P({ form: ["maple"], bark: 0x554e47, summer: 0x40622a, fall: [0xb5301f, 0xc24426], fallDrop: 0.25, cling: 0 }),
  Aesculus: P({ form: ["maple", "oak"], bark: 0x69625a, summer: 0x44662a, fall: [0xc8862a, 0xb96a2a], fallDrop: 0.5, cling: 0 }),
  Catalpa: P({ form: ["oak", "locust"], bark: 0x675f55, summer: 0x52742f, fall: [0xb9a83a], fallDrop: 0.5, cling: 0 }),
  Cercidiphyllum: P({ form: ["maple"], bark: 0x6a6259, summer: 0x4c6e30, fall: [0xe0b83c, 0xd9903a], fallDrop: 0.3, cling: 0 }),
  Koelreuteria: P({ form: ["locust", "maple"], bark: 0x5e564d, summer: 0x4c6e2e, fall: [0xd9b03a, 0xc98a2c], fallDrop: 0.3, cling: 0.02 }),
  Ailanthus: P({ form: ["locust", "tall"], bark: 0x77716a, barkType: 1, summer: 0x4b6c2d, fall: [0xcfb83a], fallDrop: 0.5, cling: 0 }),
  Morus: P({ form: ["oak"], bark: 0x6b5a45, summer: 0x4b6e2c, fall: G.fallYellow, fallDrop: 0.4, cling: 0 }),
  Cladrastis: P({ form: ["maple"], bark: 0x86847c, barkType: 1, summer: 0x4c6e2e, fall: G.fallYellow, fallDrop: 0.3, cling: 0 }),
  Sassafras: P({ form: ["maple"], bark: 0x5f5247, summer: 0x4a6c2c, fall: [0xd9862a, 0xc2452a, 0xdcb836], fallDrop: 0.25, cling: 0 }),
  // conifers
  Picea: P({ ...CONIFER, form: ["spruce"], bark: 0x5a4c42, summer: 0x2f4c2d }),
  Abies: P({ ...CONIFER, form: ["hemlock", "spruce"], bark: 0x6a655c, summer: 0x32522f }),
  Tsuga: P({ ...CONIFER, form: ["hemlock"], bark: 0x55473d, summer: 0x37552e }),
  Pseudotsuga: P({ ...CONIFER, form: ["hemlock", "spruce"], bark: 0x55483f, summer: 0x35532f }),
  Pinus: P({ ...CONIFER, form: ["pine", "blackpine"], bark: 0x4f4740, barkType: 0, summer: 0x3d5c35 }),
  Cedrus: P({ ...CONIFER, form: ["pine"], bark: 0x5c5046, summer: 0x3d5648 }),
  Thuja: P({ ...CONIFER, form: ["arborvitae"], bark: 0x6c5646, summer: 0x3b592c }),
  Chamaecyparis: P({ ...CONIFER, form: ["arborvitae", "hemlock"], bark: 0x6a5547, summer: 0x35542e }),
  Juniperus: P({ ...CONIFER, form: ["arborvitae"], bark: 0x6c5a4a, summer: 0x3a5538 }),
  Cryptomeria: P({ ...CONIFER, form: ["spruce"], bark: 0x6c5040, summer: 0x35552c }),
  Taxus: P({ ...CONIFER, form: ["evergreenshrub", "arborvitae"], bark: 0x5c4338, summer: 0x243c22 }),
  Ilex: P({ ...CONIFER, form: ["evergreenshrub", "arborvitae"], bark: 0x6a665e, summer: 0x2a4526 }),
  Larix: P({ form: ["spruce", "hemlock"], bark: 0x5c4a3e, summer: 0x4c6e34, fall: [0xd6a531, 0xcf9a2c], fallDrop: 0.15, cling: 0, spring: 0x8fb84c, decidConifer: true }),
  Metasequoia: P({ form: ["spruce"], bark: 0x7a513a, summer: 0x4a6e32, fall: [0xb9662c, 0xa8552a], fallDrop: 0.15, cling: 0, spring: 0x8fb84c, decidConifer: true }),
  Taxodium: P({ form: ["spruce", "hemlock"], bark: 0x6c5646, summer: 0x4c7034, fall: [0xb0602a, 0x9a5226], fallDrop: 0.15, cling: 0, spring: 0x8fb84c, decidConifer: true }),
  // ornamentals
  Malus: P({ form: ["crabapple"], bark: 0x5a5049, summer: 0x41612a, fall: [0xcf9a30, 0xc8742a], fallDrop: 0.35, cling: 0.03, bloom: [0xf0bfd0, 0xe592b1, 0xf7eef0, 0xcd5c88, 0xf3d3dc] }),
  Prunus: P({ form: ["cherry"], bark: 0x593a33, barkType: 1, summer: 0x41622a, fall: [0xd98a2b, 0xc2502a, 0xdcb836], fallDrop: 0.3, cling: 0, bloom: [0xf6d3de, 0xfaeef1, 0xeeb6c8] }),
  Pyrus: P({ form: ["cherry", "young"], bark: 0x5c554d, summer: 0x3f6029, fall: [0xa8322a, 0xc85a2a, 0x7a2a3a], fallDrop: 0.1, cling: 0.1, bloom: [0xf8f6f0, 0xf4f1e8] }),
  Crataegus: P({ form: ["crabapple"], bark: 0x69625a, summer: 0x41612a, fall: [0xc8742a, 0xb9502a], fallDrop: 0.3, cling: 0, bloom: [0xf7f4ec, 0xf2eee4] }),
  Cornus: P({ form: ["dogwood"], bark: 0x5f574f, summer: 0x44642b, fall: [0x7d2a2e, 0x9a3a2e, 0x8a2a3a], fallDrop: 0.2, cling: 0.02, bloom: [0xf5f1e6, 0xf3ecdc, 0xeeb9c4] }),
  Cercis: P({ form: ["dogwood"], bark: 0x4f4640, summer: 0x47672b, fall: [0xd9c040, 0xcfb23a], fallDrop: 0.35, cling: 0, bloom: [0xc56aa8, 0xb85a9c, 0xd07cb4] }),
  Amelanchier: P({ form: ["clump"], bark: 0x77736d, barkType: 1, summer: 0x45662c, fall: [0xc8562a, 0xd9862a, 0xb9402a], fallDrop: 0.3, cling: 0, bloom: [0xf7f5ee, 0xf3f0e6] }),
  Magnolia: P({ form: ["clump", "cherry"], bark: 0x86837b, barkType: 1, summer: 0x44662b, fall: [0xb99a3a, 0xa5803a], fallDrop: 0.35, cling: 0, bloom: [0xf1cdd8, 0xf8ebee, 0xe9aec4] }),
  Syringa: P({ form: ["clump"], bark: 0x69625a, summer: 0x42632b, fall: [0x8a8a3a, 0xa59a3a], fallDrop: 0.3, cling: 0, bloom: [0xb9a2d6, 0xcbb8e2, 0xf3eef5] }),
  Hamamelis: P({ form: ["clump", "dogwood"], bark: 0x6a635b, summer: 0x47672c, fall: [0xdcb836, 0xd9a030], fallDrop: 0.3, cling: 0.1, bloom: [0xe6c93a] }),
  Cotinus: P({ form: ["clump", "crabapple"], bark: 0x5c544c, summer: 0x4a5a34, fall: [0xc2452a, 0xd9762a, 0x8a2a3a], fallDrop: 0.2, cling: 0 }),
  Stewartia: P({ form: ["cherry"], bark: 0x9a7a62, barkType: 2, summer: 0x44662b, fall: [0xc2452a, 0xd9762a], fallDrop: 0.2, cling: 0, bloom: [0xf8f6f0] }),
  Sorbus: P({ form: ["cherry"], bark: 0x6a655e, barkType: 1, summer: 0x47672c, fall: [0xd9762a, 0xc2452a], fallDrop: 0.3, cling: 0, bloom: [0xf5f2ea] }),
  Viburnum: P({ form: ["shrub", "clump"], bark: 0x5f574f, summer: 0x41612b, fall: [0x8a2a3a, 0xb9402a], fallDrop: 0.3, cling: 0, bloom: [0xf6f4ee] }),
  Halesia: P({ form: ["cherry"], bark: 0x5f574f, summer: 0x47672c, fall: G.fallYellow, fallDrop: 0.4, cling: 0, bloom: [0xf8f6f2] }),
  Styrax: P({ form: ["cherry"], bark: 0x5f574f, summer: 0x44662b, fall: G.fallYellow, fallDrop: 0.4, cling: 0, bloom: [0xf8f6f2] }),
  Chionanthus: P({ form: ["clump"], bark: 0x69625a, summer: 0x44662b, fall: G.fallYellow, fallDrop: 0.4, cling: 0, bloom: [0xf8f6f2] }),
  Parrotia: P({ form: ["cherry"], bark: 0x86806f, barkType: 2, summer: 0x44662b, fall: [0xd98a2b, 0xb53a22, 0xdcb836], fallDrop: 0.15, cling: 0.2 }),
  Euonymus: P({ form: ["shrub"], bark: 0x5f574f, summer: 0x41612b, fall: [0xc2304a, 0xb5283a], fallDrop: 0.2, cling: 0 }),
  Corylus: P({ form: ["shrub", "clump"], bark: 0x6a635b, summer: 0x47672c, fall: G.fallYellow, fallDrop: 0.3, cling: 0.05 }),
  Aralia: P({ form: ["clump"], bark: 0x6a635b, summer: 0x47672c, fall: G.fallYellow, fallDrop: 0.5, cling: 0 }),
  Phellodendron: P({ form: ["oak", "locust"], bark: 0x6a6258, summer: 0x47672c, fall: G.fallYellow, fallDrop: 0.45, cling: 0 }),
};

/** Generic profiles when the species is unknown (LiDAR-detected woods, off-campus). */
const UNKNOWN_DECID: Profile[] = [
  P({ form: ["tall", "oak"], ...pick(GENUS.Quercus, ["bark", "summer", "fall", "fallDrop", "spring"]), cling: 0.22 }),
  P({ form: ["maple", "tall"], ...pick(GENUS.Acer, ["bark", "summer", "fall", "fallDrop", "spring", "cling"]) }),
  P({ form: ["tall", "elm"], fall: G.fallYellow, fallDrop: 0.35, cling: 0.01 }),
  P({ form: ["tall", "maple", "locust"], fall: G.fallMixed, fallDrop: 0.3, cling: 0.02 }),
  P({ form: ["tall", "oak"], bark: 0x8b8a84, barkType: 1, summer: 0x41612a, fall: GENUS.Fagus.fall, fallDrop: 0.1, cling: 0.35 }),
];
const UNKNOWN_ORN: Profile[] = [GENUS.Malus, GENUS.Prunus, GENUS.Cornus, GENUS.Amelanchier, GENUS.Cercis, GENUS.Magnolia];
const UNKNOWN_CONIFER: Profile[] = [GENUS.Picea, GENUS.Pinus, GENUS.Tsuga, GENUS.Pinus, GENUS.Picea];
const UNKNOWN_SHRUB: Profile[] = [
  P({ form: ["shrub"], bark: 0x5c5148, summer: 0x44632b, fall: [0xc8742a, 0xb9402a, 0xdcb836, 0x8a2a3a], fallDrop: 0.3, cling: 0.03, bloom: [0xe6c93a, 0xf6f4ee, 0xe9aec4] }),
  P({ ...CONIFER, form: ["evergreenshrub"], bark: 0x5c4338, summer: 0x27402a }),
];

function pick<T, K extends keyof T>(o: T, keys: K[]): Pick<T, K> {
  const r = {} as Pick<T, K>;
  for (const k of keys) r[k] = o[k];
  return r;
}

const EVERGREEN_FORMS = new Set(VARIANTS.filter((v) => v.evergreen).map((v) => v.name));

export interface Classified {
  variant: number;
  profile: Profile;
}

function frac(x: number): number { return x - Math.floor(x); }
/** Independent pseudo-random channels from one seed. */
export function seedCh(seed: number, ch: number): number {
  return frac(Math.sin(seed * 127.1 + ch * 311.7 + 1.3) * 43758.5453);
}

export function classify(kind: number, height: number, radius: number, species: string | null, seed: number, out: Classified): void {
  const r0 = seedCh(seed, 1), r1 = seedCh(seed, 2);
  const genus = species ? species.trim().split(/\s+/)[0] : "";
  let prof: Profile | undefined = genus ? GENUS[genus] : undefined;
  if (!prof) {
    if (kind === TreeKind.Conifer) prof = UNKNOWN_CONIFER[Math.floor(r0 * UNKNOWN_CONIFER.length)];
    else if (kind === TreeKind.Ornamental) prof = UNKNOWN_ORN[Math.floor(r0 * UNKNOWN_ORN.length)];
    else if (kind === TreeKind.Shrub) prof = UNKNOWN_SHRUB[r0 < 0.7 ? 0 : 1];
    else if (kind === TreeKind.Columnar) prof = r0 < 0.5 ? GENUS.Thuja : P({ form: ["fastigiate"], fall: G.fallYellow, cling: 0.15 });
    else prof = UNKNOWN_DECID[Math.floor(r0 * UNKNOWN_DECID.length)];
  }
  const everg = !!prof.evergreen || !!prof.decidConifer;
  let name: string;
  if (kind === TreeKind.Shrub) {
    name = prof.evergreen ? "evergreenshrub" : "shrub";
  } else if (kind === TreeKind.Columnar) {
    name = prof.evergreen ? "arborvitae" : prof.decidConifer ? "spruce" : "fastigiate";
  } else if (kind === TreeKind.Conifer || everg) {
    const c = prof.form.filter((f) => EVERGREEN_FORMS.has(f) && f !== "evergreenshrub");
    name = c.length ? c[Math.floor(r1 * c.length)] : "spruce";
    if (name === "arborvitae" && height > 11) name = "hemlock";
    if (name === "pine" && height < 9) name = "blackpine";
  } else if (kind === TreeKind.Ornamental) {
    const c = prof.form.filter((f) => ["crabapple", "cherry", "dogwood", "clump"].includes(f));
    name = c.length ? c[Math.floor(r1 * c.length)] : ["crabapple", "cherry", "dogwood", "clump"][Math.floor(r1 * 4)];
    if (height > 9.5) name = radius / height > 0.36 ? "youngwide" : "young";
  } else {
    const c = prof.form.filter((f) => !EVERGREEN_FORMS.has(f) && !["crabapple", "cherry", "dogwood", "clump", "shrub"].includes(f));
    name = c.length ? c[Math.floor(r1 * c.length)] : "maple";
    const slim = radius / Math.max(height, 1);
    if (height < 9) {
      name = name === "birch" ? "birch" : slim > 0.4 || name === "oak" || name === "locust" ? "youngwide" : "young";
      if (height < 4.2 && prof.bloom) name = "crabapple";
    } else if (!species) {
      // forest-grown trees: tall boles and narrow crowns unless the measured crown says otherwise
      if (slim < 0.26) name = r1 < 0.8 ? "tall" : "birch";
      else if (slim > 0.42 && name === "tall") name = r1 < 0.5 ? "oak" : "maple";
    } else if (slim < 0.2 && height > 14 && name !== "birch") name = "tall";
  }
  out.variant = VARIANT_INDEX[name] ?? 0;
  out.profile = prof;
}

const _c = new THREE.Color();
const _c2 = new THREE.Color();
const _hsl = { h: 0, s: 0, l: 0 };

function setHex(hex: number, dh: number, ds: number, dl: number, out: Float32Array, o: number): void {
  _c.setHex(hex, THREE.SRGBColorSpace);
  if (dh || ds || dl) {
    _c.getHSL(_hsl, THREE.SRGBColorSpace);
    _c.setHSL(frac(_hsl.h + dh + 1), Math.min(1, Math.max(0, _hsl.s * (1 + ds))), Math.min(1, Math.max(0, _hsl.l * (1 + dl))), THREE.SRGBColorSpace);
  }
  out[o] = _c.r; out[o + 1] = _c.g; out[o + 2] = _c.b;
}

export interface SeasonLook {
  /** linear rgb ×2 + density + mix */
  leafA: Float32Array;
  leafB: Float32Array;
  density: number;
  mix: number;
  bark: Float32Array;
}

const BROWN = [0x6e4a26, 0x7a4f2a, 0x65401f, 0x86602f];
const TAN = [0x8a6a42, 0x94744a, 0x7c5c38];

/** Per-tree colours for a season. Writes linear RGB. */
export function seasonLook(prof: Profile, variantEvergreen: boolean, season: number, seed: number, out: SeasonLook): void {
  const a = seedCh(seed, 3), b = seedCh(seed, 4), c = seedCh(seed, 5), d = seedCh(seed, 6), e = seedCh(seed, 7);
  const jh = (a - 0.5) * 0.03, js = (b - 0.5) * 0.24, jl = (c - 0.5) * 0.26;
  setHex(prof.bark, 0, (b - 0.5) * 0.2, (d - 0.5) * 0.24, out.bark, 0);
  out.mix = 0;
  if (prof.evergreen || (variantEvergreen && !prof.decidConifer)) {
    const hex = prof.evergreen ? prof.summer : CONIFER.summer;
    setHex(hex, jh, js, jl + (season === 1 ? 0.06 : season === 0 ? -0.06 : 0), out.leafA, 0);
    setHex(hex, jh + 0.012, js + 0.1, jl + 0.16, out.leafB, 0);
    out.mix = season === 1 ? 0.35 : 0.15; // spring candles / new growth
    out.density = 1;
    return;
  }
  switch (season) {
    case 2: {
      setHex(prof.summer, jh, js, jl, out.leafA, 0);
      setHex(prof.summer, jh + 0.015, js + 0.05, jl + 0.14, out.leafB, 0);
      out.mix = 0.3;
      out.density = 1;
      break;
    }
    case 1: {
      if (prof.bloom) {
        const n = prof.bloom.length;
        setHex(prof.bloom[Math.floor(d * n) % n], 0, (b - 0.5) * 0.15, (c - 0.5) * 0.06, out.leafA, 0);
        setHex(prof.bloom[Math.floor(e * n) % n], 0, 0, 0.03, out.leafB, 0);
        out.mix = 0.35;
        out.density = 0.8 + 0.2 * a;
      } else {
        setHex(prof.spring, jh, js + 0.1, jl * 0.6 - 0.24, out.leafA, 0);
        setHex(prof.spring, jh - 0.03, js + 0.2, jl * 0.6 - 0.1, out.leafB, 0);
        out.mix = 0.4;
        // oaks, locusts and walnuts leaf out late
        out.density = 0.45 + 0.4 * d - (prof.cling > 0.2 ? 0.2 : 0);
      }
      break;
    }
    case 3: {
      const n = prof.fall.length;
      const i0 = Math.floor(d * n) % n;
      const i1 = (i0 + 1 + Math.floor(e * (n - 1))) % n;
      setHex(prof.fall[i0], jh, js * 0.6, jl * 0.6, out.leafA, 0);
      setHex(prof.fall[i1], jh, js * 0.6, jl * 0.6, out.leafB, 0);
      // a few trees turn late and keep some green
      if (a > 0.9) setHex(prof.summer, 0.02, -0.1, 0.25, out.leafB, 0);
      out.mix = 0.25 + 0.4 * b;
      out.density = Math.max(0.3, 1 - prof.fallDrop * (0.4 + 1.2 * c));
      break;
    }
    case 4: {
      const n = BROWN.length;
      setHex(BROWN[Math.floor(d * n) % n], 0, js, jl, out.leafA, 0);
      setHex(prof.fall[Math.floor(e * prof.fall.length) % prof.fall.length], 0, -0.35, -0.3, out.leafB, 0);
      out.mix = 0.3;
      out.density = Math.min(0.6, 0.012 + prof.cling * (0.35 + 1.1 * c) + (a > 0.93 ? 0.08 : 0));
      break;
    }
    default: {
      const n = TAN.length;
      setHex(TAN[Math.floor(d * n) % n], 0, js, jl, out.leafA, 0);
      setHex(BROWN[Math.floor(e * BROWN.length) % BROWN.length], 0, 0, 0, out.leafB, 0);
      out.mix = 0.4;
      out.density = prof.cling > 0.15 ? prof.cling * (0.15 + 0.6 * c) : 0;
      break;
    }
  }
  void _c2;
}

/** Highest leaf density any tree of a variant can reach this season — the impostor is baked at this density. */
export function seasonMaxDensity(season: number, evergreen: boolean): number {
  if (evergreen) return 1;
  // late fall / winter: bake near-bare (most trees are), so the impostor crown has the mesh's twig extent; the few
  // marcescent oaks and beeches saturate at this density
  return season === 2 || season === 3 || season === 1 ? 1 : season === 4 ? 0.3 : 0.2;
}

/** How far leaf cards are grown (spring leaves are small). */
export function seasonLeafGrow(season: number): number {
  return season === 1 ? 0.45 : 1;
}
