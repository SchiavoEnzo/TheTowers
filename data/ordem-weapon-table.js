// Transcrição da Tabela 3.3: Armas, nas duas páginas da imagem fornecida.
// As barras de dano, abreviações de tipo e travessões são mantidos como impressos.
const rows = (group, handling, entries) => entries.map(
  ([slug, name, category, damage, critical, range, type, spaces, ammunition]) =>
    ({ slug, name, group, handling, category, damage, critical, range, type, spaces,
      ...(ammunition ? { ammunition } : {}) }),
)

export const ordemWeaponTable = [
  ...rows('Armas Simples', 'Corpo a Corpo – Leves', [
    ['coronhada', 'Coronhada', '—', '1d4/1d6', 'x2', '—', 'I', '—'],
    ['faca', 'Faca', '0', '1d4', '19', 'Curto', 'C', '1'],
    ['martelo', 'Martelo', '0', '1d6', 'x2', '—', 'I', '1'],
    ['punhal', 'Punhal', '0', '1d4', 'x3', '—', 'P', '1'],
  ]),
  ...rows('Armas Simples', 'Corpo a Corpo – Uma Mão', [
    ['bastao', 'Bastão', '0', '1d6/1d8', 'x2', '—', 'I', '1'],
    ['machete', 'Machete', '0', '1d6', '19', '—', 'C', '1'],
    ['lanca', 'Lança', '0', '1d6', 'x2', 'Curto', 'P', '1'],
  ]),
  ...rows('Armas Simples', 'Corpo a Corpo – Duas Mãos', [
    ['cajado', 'Cajado', '0', '1d6/1d6', 'x2', '—', 'I', '2'],
  ]),
  ...rows('Armas Simples', 'Armas de Disparo – Duas Mãos', [
    ['arco', 'Arco', '0', '1d6', 'x3', 'Médio', 'P', '2', 'Flechas'],
    ['besta', 'Besta', '0', '1d8', '19', 'Médio', 'P', '2', 'Flechas'],
  ]),
  ...rows('Armas Simples', 'Armas de Fogo – Leves', [
    ['pistola', 'Pistola', 'I', '1d12', '18', 'Curto', 'B', '1', 'Balas curtas'],
    ['revolver', 'Revólver', 'I', '2d6', '19/x3', 'Curto', 'B', '1', 'Balas curtas'],
  ]),
  ...rows('Armas Simples', 'Armas de Fogo – Duas Mãos', [
    ['fuzil-de-caca', 'Fuzil de caça', 'I', '2d8', '19/x3', 'Médio', 'B', '2', 'Balas longas'],
  ]),
  ...rows('Armas Táticas', 'Corpo a Corpo – Leves', [
    ['machadinha', 'Machadinha', '0', '1d6', 'x3', 'Curto', 'C', '1'],
    ['nunchaku', 'Nunchaku', '0', '1d8', 'x2', '—', 'I', '1'],
  ]),
  ...rows('Armas Táticas', 'Corpo a Corpo – Uma Mão', [
    ['corrente', 'Corrente', '0', '1d8', 'x2', '—', 'I', '1'],
    ['espada', 'Espada', 'I', '1d8/1d10', '19', '—', 'C', '1'],
    ['florete', 'Florete', 'I', '1d6', '18', '—', 'C', '1'],
    ['machado', 'Machado', 'I', '1d8', 'x3', '—', 'C', '1'],
    ['maca', 'Maça', 'I', '2d4', 'x2', '—', 'I', '1'],
  ]),
  ...rows('Armas Táticas', 'Corpo a Corpo – Duas Mãos', [
    ['acha', 'Acha', 'I', '1d12', 'x3', '—', 'C', '2'],
    ['gadanho', 'Gadanho', 'I', '2d4', 'x4', '—', 'C', '2'],
    ['katana', 'Katana', 'I', '1d10', '19', '—', 'C', '2'],
    ['marreta', 'Marreta', 'I', '3d4', 'x2', '—', 'I', '2'],
    ['montante', 'Montante', 'I', '2d6', '19', '—', 'C', '2'],
    ['motosserra', 'Motosserra', 'I', '3d6', 'x2', '—', 'C', '2'],
  ]),
  ...rows('Armas Táticas', 'Armas de Disparo – Duas Mãos', [
    ['arco-composto', 'Arco composto', 'I', '1d10', 'x3', 'Médio', 'P', '2', 'Flechas'],
    ['balestra', 'Balestra', 'I', '1d12', '19', 'Médio', 'P', '2', 'Flechas'],
  ]),
  ...rows('Armas Táticas', 'Armas de Fogo – Uma Mão', [
    ['submetralhadora', 'Submetralhadora', 'I', '2d6', '19/x3', 'Curto', 'B', '1', 'Balas curtas'],
  ]),
  ...rows('Armas Táticas', 'Armas de Fogo – Duas Mãos', [
    ['espingarda', 'Espingarda', 'I', '4d6', 'x3', 'Curto', 'B', '2', 'Cartuchos'],
    ['fuzil-de-assalto', 'Fuzil de assalto', 'II', '2d10', '19/x3', 'Médio', 'B', '2', 'Balas longas'],
    ['fuzil-de-precisao', 'Fuzil de precisão', 'III', '2d10', '19/x3', 'Longo', 'B', '2', 'Balas longas'],
  ]),
  ...rows('Armas Pesadas', 'À Distância – Duas Mãos', [
    ['bazuca', 'Bazuca', 'III', '10d8', 'x2', 'Médio', 'I', '2', 'Foguete'],
    ['lanca-chamas', 'Lança-chamas', 'III', '6d6', 'x2', 'Curto', 'Fogo', '2', 'Combustível'],
    ['metralhadora', 'Metralhadora', 'II', '2d12', '19/x3', 'Médio', 'B', '2', 'Balas longas'],
  ]),
]

export const ordemAmmunitionTable = [
  ['flechas', 'Flechas', '0'], ['balas-curtas', 'Balas curtas', '0'],
  ['balas-longas', 'Balas longas', 'I'], ['cartuchos', 'Cartuchos', 'I'],
  ['foguete', 'Foguete', 'I'], ['combustivel', 'Combustível', 'I'],
].map(([slug, name, category]) => ({ slug, name, category, group: 'Munições', handling: '—',
  damage: '—', critical: '—', range: '—', type: '—', spaces: '1' }))
