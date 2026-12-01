export const chestTiers = [
  // CS2 publica cinco rarezas. Se divide su tier azul común en gris y azul,
  // conservando el 79,92 % combinado y las probabilidades de las cuatro rarezas superiores.
  { id: 'gray', name: 'Común', chance: 59.94, rewards: ['Descuento 10 % · 1 torneo', 'Descuento 10 % · 2 torneos', 'Descuento 25 % · 1 torneo', 'Descuento 25 % · 2 torneos', 'Descuento 25 % · 3 torneos'] },
  { id: 'blue', name: 'Poco común', chance: 19.98, rewards: ['Descuento 50 % · 1 torneo', 'Descuento 50 % · 2 torneos', 'Descuento 75 % · 1 torneo', 'Descuento 75 % · 2 torneos', 'Entrada gratis'] },
  { id: 'violet', name: 'Raro', chance: 15.98, rewards: ['Escudo anti pérdida de PP · 1 uso', 'Escudo anti pérdida de PP · 2 usos', 'Escudo anti pérdida de PP · 3 usos', 'Escudo anti pérdida de PP · 5 usos'] },
  { id: 'pink', name: 'Muy raro', chance: 3.2, rewards: ['Doble PP por victoria', 'Marco de perfil', 'Fondo de perfil', 'Título de perfil'] },
  { id: 'red', name: 'Legendario', chance: 0.64, rewards: ['Tarjeta Steam · US$5'] },
  { id: 'gold', name: 'Épico', chance: 0.26, rewards: ['Premio sorpresa'] },
];

export const formatChestChance = (chance:number) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: 4 }).format(chance);

export function drawChestReward() {
  const values = new Uint32Array(2);
  globalThis.crypto.getRandomValues(values);
  let roll = (((values[0] >>> 5) * 67_108_864 + (values[1] >>> 6)) / 9_007_199_254_740_992) * 100;
  let tier = chestTiers[0];
  for (const candidate of chestTiers) {
    roll -= candidate.chance;
    if (roll < 0) { tier = candidate; break; }
  }
  const value = globalThis.crypto.getRandomValues(new Uint32Array(1))[0] / 4_294_967_296;
  return { ...tier, label: tier.rewards[Math.floor(value * tier.rewards.length)] };
}
