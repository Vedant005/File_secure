const WORDLIST = [
  "amber", "anchor", "atlas", "aurora", "beacon", "birch", "breeze", "canyon",
  "cedar", "cipher", "cliff", "cobalt", "comet", "copper", "coral", "cosmos",
  "crater", "crest", "crimson", "delta", "drift", "dune", "echo", "ember",
  "falcon", "fern", "fjord", "flint", "forest", "frost", "galaxy", "glacier",
  "granite", "grove", "harbor", "haven", "hazel", "horizon", "ivory", "jade",
  "jasper", "lantern", "larch", "laurel", "ledger", "lotus", "lunar", "maple",
  "meadow", "mercury", "mesa", "meteor", "mist", "moss", "nebula", "nectar",
  "nimbus", "north", "oasis", "obsidian", "onyx", "opal", "orbit", "orchid",
  "osprey", "pebble", "phoenix", "pine", "planet", "prism", "pulse", "quartz",
  "raven", "reef", "ridge", "ripple", "river", "robin", "saffron", "sage",
  "saturn", "shadow", "shield", "sierra", "signal", "silver", "solstice", "spark",
  "spruce", "star", "stone", "storm", "summit", "terra", "thistle", "timber",
  "topaz", "torch", "trail", "tundra", "umber", "valley", "vector", "velvet",
  "verge", "vertex", "violet", "voyage", "willow", "winter", "zephyr", "zenith",
];

export function generateRandomPassword(length = 24): string {
  const charset = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%^&*-_+=";
  const rand = crypto.getRandomValues(new Uint32Array(length));
  let out = "";
  for (let i = 0; i < length; i++) {
    out += charset[rand[i] % charset.length];
  }
  return out;
}

export function generatePassphrase(words = 5): string {
  const rand = crypto.getRandomValues(new Uint32Array(words));
  const picked: string[] = [];
  for (let i = 0; i < words; i++) {
    picked.push(WORDLIST[rand[i] % WORDLIST.length]);
  }
  const num = crypto.getRandomValues(new Uint16Array(1))[0] % 90 + 10;
  return `${picked.join("-")}-${num}`;
}

export interface StrengthEstimate {
  score: number;
  entropy: number;
  label: string;
  colorClass: string;
}

export function estimateStrength(pw: string): StrengthEstimate {
  if (!pw) {
    return { score: 0, entropy: 0, label: "Empty", colorClass: "bg-slate-600" };
  }
  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26;
  if (/[A-Z]/.test(pw)) pool += 26;
  if (/[0-9]/.test(pw)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(pw)) pool += 32;
  const entropy = Math.round(pw.length * Math.log2(Math.max(pool, 1)));

  if (entropy < 45) return { score: 25, entropy, label: `Weak (${entropy} bits)`, colorClass: "bg-red-500" };
  if (entropy < 70) return { score: 55, entropy, label: `Fair (${entropy} bits)`, colorClass: "bg-amber-500" };
  if (entropy < 95) return { score: 80, entropy, label: `Strong (${entropy} bits)`, colorClass: "bg-emerald-500" };
  return { score: 100, entropy, label: `Very Strong (${entropy} bits)`, colorClass: "bg-blue-500" };
}
