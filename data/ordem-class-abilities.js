import { digest } from '../utils/crypto.js'
import { homebrews } from '../models/homebrew.model.js'

export const abilitySource = {
  type: 'book', title: 'Ordem Paranormal RPG',
  file: 'iniciativa-t20-ordem-paranormal-rpg-v1-2-vs-1-4.pdf',
  printedRange: [23, 34], pageNumbering: 'printed',
}
const all = ['combatente', 'especialista', 'ocultista']
const entries = []
function ability(name, desc, page, classes, type, rules = {}, continuationPage) {
  const list = Array.isArray(classes) ? classes : [classes]
  const key = [list.join('-'), type, rules.track ?? '', name].join(':')
  entries.push({
    _id: digest(`ordem-class-abilities-v1:${key}`).slice(0, 24), kind: 'homebrews',
    data: homebrews.parse({ name, desc, category: 'ability', extras: {
      rules: { classes: list, type, ...rules },
    } }),
    source: { ...abilitySource, page, ...(continuationPage ? { continuationPage } : {}) },
  })
}
const power = (name, desc, page, classes, rules = {}, continuationPage) =>
  ability(name, desc, page, classes, 'power', { minNex: 15, ...rules }, continuationPage)
const track = (name, desc, page, role, path, nex, rules = {}, continuationPage) =>
  ability(name, desc, page, role, 'track', { track: path, minNex: nex, ...rules }, continuationPage)

// Resumos das regras do PDF fornecido, mantendo custos, restrições e progressão.
ability('Ataque Especial', 'Ao atacar, gaste 2 PE para receber +5 no ataque ou no dano. Em NEX 25%, 55% e 85%, pode gastar respectivamente 3, 4 ou 5 PE para receber +10, +15 ou +20. Distribua cada parcela de +5 entre ataque e dano.',
  24, 'combatente', 'class', { minNex: 5, peCost: '2 a 5 PE, conforme NEX' })
ability('Eclético', 'Ao testar uma perícia, pode gastar 2 PE para receber os benefícios de treinamento nela.',
  28, 'especialista', 'class', { minNex: 5, peCost: '2 PE' })
ability('Perito', 'Escolha duas perícias treinadas, exceto Luta e Pontaria. Ao testar uma delas, gaste 2 PE para somar 1d6. Em NEX 25%, 55% e 85%, pode gastar respectivamente 3, 4 ou 5 PE para somar 1d8, 1d10 ou 1d12.',
  28, 'especialista', 'class', { minNex: 5, choices: 'Duas perícias treinadas, exceto Luta e Pontaria', peCost: '2 a 5 PE, conforme NEX' })
ability('Escolhido pelo Outro Lado', 'Pode conjurar rituais de 1º círculo e começa com três deles. A cada avanço de NEX, aprende mais um ritual de um círculo disponível. Libera 2º círculo em NEX 25%, 3º em 55% e 4º em 85%. Os rituais desta habilidade não consomem o limite de rituais conhecidos.',
  32, 'ocultista', 'class', { minNex: 5 })
ability('Habilidade de Trilha', 'Em NEX 10%, escolha uma trilha da sua classe e receba seu primeiro poder. Receba os poderes seguintes da mesma trilha em NEX 40%, 65% e 99%.',
  24, all, 'progression', { minNex: 10, nexMilestones: [10, 40, 65, 99] })
for (const [role, label, page] of [['combatente', 'Combatente', 24], ['especialista', 'Especialista', 29], ['ocultista', 'Ocultista', 33]]) {
  ability(`Poder de ${label}`, `Escolha um poder de ${role} em NEX 15%, 30%, 45%, 60%, 75% e 90%, respeitando os pré-requisitos da escolha.`,
    page, role, 'progression', { minNex: 15, nexMilestones: [15, 30, 45, 60, 75, 90] })
}
ability('Aumento de Atributo', 'Em NEX 20%, 50%, 80% e 95%, aumente um atributo em +1. Esta habilidade não permite elevar um atributo acima de 5.',
  26, all, 'progression', { minNex: 20, nexMilestones: [20, 50, 80, 95] })
ability('Grau de Treinamento', 'Em NEX 35% e 70%, aumente em um grau o treinamento de perícias escolhidas: de treinado para veterano ou de veterano para expert. A quantidade é 2 + Intelecto para combatente, 5 + Intelecto para especialista e 3 + Intelecto para ocultista.',
  26, all, 'progression', { minNex: 35, nexMilestones: [35, 70], trainingCountByClass: { combatente: 2, especialista: 5, ocultista: 3 } })
ability('Versatilidade', 'Em NEX 50%, escolha um poder da sua classe ou o primeiro poder de uma trilha da sua classe diferente da sua.',
  26, all, 'progression', { minNex: 50 })
ability('Engenhosidade', 'Em NEX 40%, ao usar Eclético, pode gastar mais 2 PE para obter os benefícios de veterano. Em NEX 75%, pode gastar mais 4 PE para obter os benefícios de expert.',
  30, 'especialista', 'class', { minNex: 40, peCost: '+2 PE (veterano) ou +4 PE (expert)' })

power('Artista Marcial', 'Ataques desarmados causam 1d6, podem causar dano letal e contam como armas ágeis. O dano passa a 1d8 em NEX 35% e 1d10 em NEX 70%.', 25, ['combatente', 'especialista'])
power('Transcender', 'Escolha um poder paranormal. Receba esse poder, mas não ganhe a Sanidade deste avanço de NEX. Pode escolher Transcender mais de uma vez.', 26, all, { repeatable: true, choices: 'Um poder paranormal' })
power('Treinamento em Perícia', 'Escolha duas perícias para se tornar treinado nelas. A partir de NEX 35%, pode elevar perícias treinadas a veterano; a partir de NEX 70%, pode elevar perícias veteranas a expert. Pode escolher este poder mais de uma vez.', 26, all, { repeatable: true, choices: 'Duas perícias' })

power('Armamento Pesado', 'Recebe proficiência com armas pesadas.', 25, 'combatente', { prerequisites: 'Força 2' })
power('Ataque de Oportunidade', 'Quando um ser sai voluntariamente de um espaço adjacente ao seu, pode gastar uma reação e 1 PE para atacá-lo corpo a corpo.', 25, 'combatente', { action: 'Reação', peCost: '1 PE' })
power('Combater com Duas Armas', 'Ao agredir empunhando duas armas, sendo ao menos uma leve, pode fazer um ataque com cada uma. Se fizer isso, sofre −1d20 em todos os testes de ataque até seu próximo turno.', 25, 'combatente', { prerequisites: 'Agilidade 3; treinado em Luta ou Pontaria' })
power('Combate Defensivo', 'Ao agredir, pode lutar defensivamente: até seu próximo turno, sofre −1d20 em testes de ataque e recebe +5 em Defesa.', 25, 'combatente', { prerequisites: 'Intelecto 2' })
power('Golpe Demolidor', 'Ao usar a manobra quebrar ou atacar um objeto, pode gastar 1 PE para causar dois dados adicionais do mesmo tipo de dano da arma.', 25, 'combatente', { prerequisites: 'Força 2; treinado em Luta', peCost: '1 PE' })
power('Golpe Pesado', 'O dano de suas armas corpo a corpo aumenta em um dado do mesmo tipo.', 25, 'combatente')
power('Incansável', 'Uma vez por cena, pode gastar 2 PE para fazer uma ação de investigação adicional, usando Força ou Agilidade como atributo-base do teste.', 25, 'combatente', { peCost: '2 PE', frequency: 'Uma vez por cena' })
power('Presteza Atlética', 'Ao facilitar uma investigação, pode gastar 1 PE para usar Força ou Agilidade como atributo-base. Se passar, o próximo aliado que usar sua ajuda recebe também +1d20 no teste.', 25, 'combatente', { peCost: '1 PE' })
power('Proteção Pesada', 'Recebe proficiência com proteções pesadas.', 25, 'combatente', { minNex: 30, prerequisites: 'NEX 30%' })
power('Reflexos Defensivos', 'Recebe +2 em Defesa e em testes de resistência.', 25, 'combatente', { prerequisites: 'Agilidade 2' })
power('Saque Rápido', 'Pode sacar ou guardar itens com ação livre. Se usar a regra opcional de contagem de munição, também pode recarregar uma arma de disparo com ação livre uma vez por rodada.', 25, 'combatente', { prerequisites: 'Treinado em Iniciativa', action: 'Ação livre' })
power('Segurar o Gatilho', 'Após acertar com uma arma de fogo, pode atacar outra vez o mesmo alvo com a mesma arma. O custo de cada ataque extra é 2 PE por ataque já realizado no turno: 2 PE, depois 4 PE e assim por diante. Continua enquanto acertar e respeitar seu limite de PE.', 25, 'combatente', { minNex: 60, prerequisites: 'NEX 60%', peCost: '2 PE por ataque já realizado no turno' }, 26)
power('Sentido Tático', 'Gaste uma ação de movimento e 2 PE para analisar o ambiente. Até o fim da cena, recebe um bônus em Defesa e resistências igual ao seu Intelecto.', 26, 'combatente', { prerequisites: 'Intelecto 2; treinado em Percepção e Tática', action: 'Movimento', peCost: '2 PE' })
power('Tanque de Guerra', 'Ao usar proteção pesada, aumente em +2 a Defesa e a resistência a dano fornecidas por ela.', 26, 'combatente', { prerequisites: 'Proteção Pesada' })
power('Tiro Certeiro', 'Ao usar arma de disparo, some sua Agilidade ao dano e ignore a penalidade por atacar alvos envolvidos em combate corpo a corpo, mesmo sem mirar.', 26, 'combatente', { prerequisites: 'Treinado em Pontaria' })
power('Tiro de Cobertura', 'Gaste uma ação padrão e 1 PE para disparar na direção de um personagem no alcance da arma. Faça Pontaria contra Vontade; se vencer, até seu próximo turno o alvo não pode se mover do lugar e sofre −5 em ataques. O mestre pode conceder +5 à resistência se o local for extremamente perigoso. É um efeito de medo.', 26, 'combatente', { action: 'Padrão', peCost: '1 PE' })

track('A Favorita', 'Escolha um tipo de arma favorito, como katana ou fuzil de assalto. Para você, sua categoria diminui em I.', 26, 'combatente', 'Aniquilador', 10, { choices: 'Uma arma favorita' })
track('Técnica Secreta', 'A categoria da arma favorita é reduzida em II. Ao atacar com ela, pode gastar 2 PE por efeito escolhido: Amplo atinge também um alvo adjacente ao original e dentro do alcance, com o mesmo teste; Destruidor aumenta o multiplicador de crítico em +1.', 26, 'combatente', 'Aniquilador', 40, { peCost: '2 PE por efeito' })
track('Técnica Sublime', 'Acrescenta dois efeitos à Técnica Secreta: Letal aumenta a margem de ameaça em +2, ou em +5 se escolhido duas vezes; Perfurante ignora até 5 pontos de resistência a dano de qualquer tipo.', 26, 'combatente', 'Aniquilador', 65)
track('Máquina de Matar', 'A categoria da arma favorita é reduzida em III. Ela recebe +2 na margem de ameaça e um dado adicional de dano do mesmo tipo.', 26, 'combatente', 'Aniquilador', 99)
track('Inspirar Confiança', 'Gaste uma reação e 2 PE para permitir que um aliado em alcance curto repita um teste que acabou de fazer.', 27, 'combatente', 'Comandante de Campo', 10, { action: 'Reação', peCost: '2 PE' })
track('Estrategista', 'Gaste uma ação padrão e 1 PE por aliado em alcance curto, até um número de aliados igual ao seu Intelecto. Cada um recebe uma ação de movimento adicional no próximo turno.', 27, 'combatente', 'Comandante de Campo', 40, { action: 'Padrão', peCost: '1 PE por aliado' })
track('Brecha na Guarda', 'Uma vez por rodada, quando um aliado causa dano a um inimigo em alcance curto, gaste uma reação e 2 PE para você ou outro aliado em alcance curto atacar esse inimigo. Inspirar Confiança e Estrategista passam a ter alcance médio.', 27, 'combatente', 'Comandante de Campo', 65, { action: 'Reação', peCost: '2 PE', frequency: 'Uma vez por rodada' })
track('Oficial Comandante', 'Gaste uma ação padrão e 5 PE. Cada aliado que você vê em alcance médio recebe uma ação padrão adicional no próximo turno.', 27, 'combatente', 'Comandante de Campo', 99, { action: 'Padrão', peCost: '5 PE' })
track('Técnica Letal', 'Recebe +2 na margem de ameaça de todos os ataques corpo a corpo.', 27, 'combatente', 'Guerreiro', 10)
track('Revidar', 'Após bloquear um ataque, pode gastar uma reação e 2 PE para atacar corpo a corpo o inimigo que o atacou.', 27, 'combatente', 'Guerreiro', 40, { action: 'Reação', peCost: '2 PE' })
track('Força Opressora', 'Após acertar corpo a corpo, pode gastar 1 PE para derrubar ou empurrar o alvo como ação livre. Para empurrar, recebe +5 por cada 10 de dano causado. Se derrubar o alvo, pode gastar mais 1 PE para atacá-lo enquanto caído.', 27, 'combatente', 'Guerreiro', 65, { action: 'Livre', peCost: '1 PE; +1 PE para ataque após derrubar' })
track('Potência Máxima', 'Ao usar Ataque Especial com armas corpo a corpo, dobre todos os bônus numéricos concedidos por essa habilidade.', 27, 'combatente', 'Guerreiro', 99)
track('Iniciativa Aprimorada', 'Recebe +5 em Iniciativa e uma ação de movimento adicional na primeira rodada.', 27, 'combatente', 'Operações Especiais', 10)
track('Ataque Extra', 'Uma vez por rodada, ao atacar, pode gastar 2 PE para fazer um ataque adicional.', 27, 'combatente', 'Operações Especiais', 40, { peCost: '2 PE', frequency: 'Uma vez por rodada' })
track('Surto de Adrenalina', 'Uma vez por rodada, pode gastar 5 PE para fazer uma ação padrão ou de movimento adicional.', 27, 'combatente', 'Operações Especiais', 65, { peCost: '5 PE', frequency: 'Uma vez por rodada' })
track('Sempre Alerta', 'No início de cada cena de combate, recebe uma ação padrão adicional.', 27, 'combatente', 'Operações Especiais', 99)
track('Casca Grossa', 'Recebe +1 PV para cada 5% de NEX. Ao bloquear, soma seu Vigor à resistência a dano recebida.', 27, 'combatente', 'Tropa de Choque', 10)
track('Cai Dentro', 'Quando um oponente em alcance curto ataca um aliado, gaste uma reação e 1 PE. O oponente faz Vontade contra DT Vigor; se falhar, deve atacar você. Você precisa ser um alvo possível dentro do alcance do ataque. Se passar, o oponente fica imune a este poder até o fim da cena.', 27, 'combatente', 'Tropa de Choque', 40, { action: 'Reação', peCost: '1 PE' })
track('Duro de Matar', 'Ao sofrer dano não paranormal, pode gastar uma reação e 2 PE para reduzi-lo à metade. A partir de NEX 85%, também funciona com dano paranormal.', 27, 'combatente', 'Tropa de Choque', 65, { action: 'Reação', peCost: '2 PE' })
track('Inquebrável', 'Enquanto machucado, recebe +5 em Defesa e resistência a dano 5. Enquanto morrendo, pode agir e não fica indefeso, mas continua sujeito às demais regras de morte.', 27, 'combatente', 'Tropa de Choque', 99)

power('Balística Avançada', 'Recebe proficiência com armas táticas de fogo e +2 no dano com armas de fogo.', 29, 'especialista')
power('Conhecimento Aplicado', 'Ao testar uma perícia, exceto Luta ou Pontaria, pode gastar 2 PE para usar Intelecto como atributo-base.', 29, 'especialista', { prerequisites: 'Intelecto 2', peCost: '2 PE' })
power('Hacker', 'Recebe +5 em Tecnologia para invadir sistemas. O tempo necessário para hackear um sistema passa a ser uma ação completa.', 29, 'especialista', { prerequisites: 'Treinado em Tecnologia' })
power('Mãos Rápidas', 'Ao testar Crime, pode gastar 1 PE para fazê-lo como ação livre.', 29, 'especialista', { prerequisites: 'Agilidade 3; treinado em Crime', action: 'Livre', peCost: '1 PE' })
power('Mochila de Utilidades', 'Escolha um item que não seja arma. Para você, sua categoria diminui em I e ele ocupa 1 espaço a menos.', 29, 'especialista', { choices: 'Um item que não seja arma' })
power('Movimento Tático', 'Gaste 1 PE para ignorar, até o fim do turno, a penalidade em deslocamento por terreno difícil e por escalar.', 29, 'especialista', { prerequisites: 'Treinado em Atletismo', peCost: '1 PE' })
power('Na Trilha Certa', 'Ao ter sucesso em procurar pistas, pode gastar 1 PE para receber +1d20 no próximo teste. Sucessos consecutivos permitem custos e bônus cumulativos: 2 PE por +2d20 no próximo teste, e assim por diante.', 29, 'especialista', { peCost: 'Cumulativo: 1 PE por +1d20' })
power('Nerd', 'Uma vez por cena, gaste 2 PE e teste Atualidades (DT 20). Se passar, recebe uma informação útil para a cena, como uma dica de investigação ou uma fraqueza do inimigo.', 29, 'especialista', { peCost: '2 PE', frequency: 'Uma vez por cena' })
power('Ninja Urbano', 'Recebe proficiência com armas táticas corpo a corpo e de disparo, exceto armas de fogo. Recebe +2 no dano com armas corpo a corpo e de disparo.', 29, 'especialista', {}, 30)
power('Pensamento Ágil', 'Uma vez por rodada em cena de investigação, pode gastar 2 PE para realizar uma ação adicional de procurar pistas.', 30, 'especialista', { peCost: '2 PE', frequency: 'Uma vez por rodada de investigação' })
power('Perito em Explosivos', 'Some seu Intelecto à DT para resistir aos seus explosivos. Pode excluir dos efeitos da explosão uma quantidade de alvos igual ao seu Intelecto.', 30, 'especialista')
power('Primeira Impressão', 'Recebe +2d20 no primeiro teste de Diplomacia, Enganação, Intimidação ou Intuição que fizer em uma cena.', 30, 'especialista')

track('Mira de Elite', 'Recebe proficiência com armas de fogo que usam balas longas e soma seu Intelecto ao dano dessas armas.', 30, 'especialista', 'Atirador de Elite', 10)
track('Disparo Letal', 'Ao mirar, pode gastar 1 PE para receber +2 na margem de ameaça do próximo ataque feito até o fim do seu próximo turno.', 30, 'especialista', 'Atirador de Elite', 40, { peCost: '1 PE' })
track('Disparo Impactante', 'Com arma de fogo de calibre grosso, pode gastar 2 PE para usar um ataque à distância em uma manobra de derrubar, desarmar, empurrar ou quebrar.', 30, 'especialista', 'Atirador de Elite', 65, { peCost: '2 PE' })
track('Atirar para Matar', 'Ao conseguir um crítico com arma de fogo, cause dano máximo sem rolar os dados.', 30, 'especialista', 'Atirador de Elite', 99)
track('Ataque Furtivo', 'Uma vez por rodada, ao acertar um alvo desprevenido corpo a corpo ou em alcance curto, ou um alvo flanqueado por você, pode gastar 1 PE para causar +1d6 do tipo de dano da arma. O bônus passa a +2d6 em NEX 40%, +3d6 em 65% e +4d6 em 99%.', 30, 'especialista', 'Infiltrador', 10, { peCost: '1 PE', frequency: 'Uma vez por rodada' })
track('Gatuno', 'Recebe +5 em Atletismo e Crime. Pode se deslocar normalmente enquanto se esconde, sem a penalidade por movimento em Furtividade.', 30, 'especialista', 'Infiltrador', 40)
track('Assassinar', 'Gaste uma ação de movimento e 3 PE para analisar um alvo em alcance curto. Até o fim do próximo turno, o primeiro Ataque Furtivo que causar dano nele tem os dados extras dobrados. Se sofrer dano, o alvo fica inconsciente ou morrendo, à sua escolha; Fortitude contra DT Agilidade evita esse efeito.', 30, 'especialista', 'Infiltrador', 65, { action: 'Movimento', peCost: '3 PE' })
track('Sombra Fugaz', 'Ao testar Furtividade depois de atacar ou realizar uma ação chamativa, pode gastar 3 PE para ignorar a penalidade de −3d20.', 30, 'especialista', 'Infiltrador', 99, { peCost: '3 PE' })
const medic = { prerequisites: 'Treinado em Medicina; possuir kit de medicina' }
track('Paramédico', 'Com uma ação padrão e 2 PE, cure 2d10 PV em você ou em um aliado adjacente. Em NEX 40%, 65% e 99%, pode acrescentar um dado de cura por marco alcançado, pagando +1 PE por dado.', 31, 'especialista', 'Médico de Campo', 10, { ...medic, action: 'Padrão', peCost: '2 PE; +1 PE por dado extra de cura' })
track('Equipe de Trauma', 'Gaste uma ação padrão e 2 PE para remover uma condição negativa de um aliado adjacente, exceto morrendo.', 31, 'especialista', 'Médico de Campo', 40, { ...medic, action: 'Padrão', peCost: '2 PE' })
track('Resgate', 'Uma vez por rodada, se um aliado machucado ou morrendo estiver em alcance curto, pode chegar até ele com ação livre, desde que seu deslocamento permita. Ao curá-lo ou remover uma condição, ambos recebem +5 em Defesa até seu próximo turno. Carregar uma pessoa ocupa metade dos espaços para você.', 31, 'especialista', 'Médico de Campo', 65, medic)
track('Reanimação', 'Uma vez por cena, gaste uma ação completa e 10 PE para reviver alguém que morreu nessa mesma cena. Não funciona em morte por dano massivo.', 31, 'especialista', 'Médico de Campo', 99, { ...medic, action: 'Completa', peCost: '10 PE', frequency: 'Uma vez por cena' })
track('Eloquência', 'Gaste uma ação completa e 1 PE por alvo em alcance curto. Teste Diplomacia, Enganação ou Intimidação contra Vontade. Se vencer, os alvos ficam fascinados enquanto você mantiver concentração com uma ação padrão por rodada. Alvos hostis ou em combate recebem +5 e uma nova resistência a cada rodada de concentração. Quem resistir fica imune por um dia.', 31, 'especialista', 'Negociador', 10, { action: 'Completa; padrão para manter', peCost: '1 PE por alvo' })
track('Discurso Motivador', 'Gaste uma ação padrão e 4 PE para conceder +1d20 em testes de perícia a você e aliados em alcance curto até o fim da cena. A partir de NEX 65%, pode gastar 8 PE para conceder +2d20.', 31, 'especialista', 'Negociador', 40, { action: 'Padrão', peCost: '4 PE; 8 PE a partir de NEX 65%' })
track('Eu Conheço um Cara', 'Uma vez por missão, peça um favor à sua rede de contatos, como trocar o equipamento do grupo, conseguir descanso ou obter resgate. O mestre decide quando o uso é possível e quais favores estão disponíveis.', 31, 'especialista', 'Negociador', 65, { frequency: 'Uma vez por missão' })
track('Truque de Mestre', 'Gaste 5 PE para reproduzir uma habilidade que viu um aliado usar na cena. Ignore seus pré-requisitos, mas pague todos os custos da habilidade, incluindo ações, PE e materiais. Use seus próprios parâmetros de jogo.', 31, 'especialista', 'Negociador', 99, { peCost: '5 PE mais os custos da habilidade imitada' })
track('Inventário Otimizado', 'Some Intelecto à Força para calcular sua capacidade de carga.', 31, 'especialista', 'Técnico', 10)
track('Remendão', 'Gaste uma ação completa e 1 PE para remover a condição quebrado de um equipamento adjacente até o fim da cena. Além disso, reduza em I a categoria de qualquer equipamento geral para você.', 31, 'especialista', 'Técnico', 40, { action: 'Completa', peCost: '1 PE' })
track('Improvisar', 'Escolha um equipamento geral e gaste uma ação completa, 2 PE mais 2 PE por categoria do item. Crie uma versão funcional com materiais próximos, respeitando espaço e categoria. Ela deixa de funcionar ao fim da cena.', 31, 'especialista', 'Técnico', 65, { action: 'Completa', peCost: '2 PE + 2 PE por categoria' })
track('Preparado para Tudo', 'Quando precisar de um item, exceto armas, gaste uma ação de movimento e 3 PE por categoria para encontrar esse item na sua bolsa. Depois disso, ele segue normalmente as regras de inventário.', 31, 'especialista', 'Técnico', 99, { action: 'Movimento', peCost: '3 PE por categoria' })

power('Camuflar Ocultismo', 'Com ação livre, esconda símbolos e sigilos gravados ou desenhados em objetos ou em sua pele, tornando-os visíveis apenas para você. Ao conjurar um ritual, pode pagar +2 PE para dispensar gestos e componentes. Outros seres só identificam essa conjuração se passarem em Ocultismo (DT 25).', 33, 'ocultista', { action: 'Livre para esconder sigilos', peCost: '+2 PE para conjuração discreta' })
power('Criar Selo', 'Pode fabricar selos de rituais que conhece. Cada selo exige uma ação de interlúdio e PE iguais ao custo de conjuração do ritual. Pode manter simultaneamente um número de selos igual à sua Presença.', 33, 'ocultista', { action: 'Interlúdio', peCost: 'Custo de conjuração do ritual' })
power('Envolto em Mistério', 'Pode usar uma aparência assustadora para manipular pessoas ignorantes ou supersticiosas, a critério do mestre. Em regra, recebe +5 em Enganação e Intimidação contra pessoas sem treinamento em Ocultismo.', 33, 'ocultista')
power('Especialista em Elemento', 'Escolha um elemento. A DT para resistir a seus rituais desse elemento aumenta em +2.', 33, 'ocultista', { choices: 'Um elemento' })
power('Ferramentas Paranormais', 'Reduza em I a categoria de um item paranormal. Pode ativar itens paranormais sem pagar os respectivos custos em PE.', 33, 'ocultista', { choices: 'Um item paranormal' })
power('Fluxo de Poder', 'Pode manter dois efeitos sustentados de rituais ao mesmo tempo com uma única ação livre. Pague separadamente o custo de cada efeito.', 33, 'ocultista', { minNex: 60, prerequisites: 'NEX 60%', action: 'Livre para sustentar' })
power('Guiado pelo Paranormal', 'Uma vez por cena, pode gastar 2 PE para fazer uma ação de investigação adicional.', 34, 'ocultista', { peCost: '2 PE', frequency: 'Uma vez por cena' })
power('Identificação Paranormal', 'Recebe +10 em testes de Ocultismo para identificar criaturas, objetos ou rituais.', 34, 'ocultista')
power('Improvisar Componentes', 'Uma vez por cena, gaste uma ação completa e faça Investigação (DT 15). Se passar, encontra objetos utilizáveis como componentes de um elemento escolhido. O mestre decide se o ambiente permite esse uso.', 34, 'ocultista', { action: 'Completa', frequency: 'Uma vez por cena', choices: 'Um elemento' })
power('Intuição Paranormal', 'Ao facilitar uma investigação, soma seu Intelecto ou sua Presença ao teste, à sua escolha.', 34, 'ocultista')
power('Mestre em Elemento', 'Escolha um elemento para o qual já tenha Especialista em Elemento. O custo de seus rituais desse elemento diminui em 1 PE.', 34, 'ocultista', { minNex: 45, prerequisites: 'Especialista em Elemento no elemento escolhido; NEX 45%', choices: 'Um elemento' })
power('Ritual Potente', 'Some Intelecto às rolagens de dano ou aos efeitos de cura de seus rituais.', 34, 'ocultista', { prerequisites: 'Intelecto 2' })
power('Ritual Predileto', 'Escolha um ritual conhecido e reduza seu custo em 1 PE. Essa redução acumula com reduções de outras fontes.', 34, 'ocultista', { choices: 'Um ritual conhecido' })
power('Tatuagem Ritualística', 'Reduza em 1 PE o custo de rituais de alcance pessoal que tenham você como alvo.', 34, 'ocultista')

track('Ampliar Ritual', 'Ao conjurar um ritual, pode gastar mais 2 PE para aumentar o alcance em um passo, de curto para médio, médio para longo ou longo para extremo, ou dobrar sua área.', 34, 'ocultista', 'Conduíte', 10, { peCost: '+2 PE' })
track('Acelerar Ritual', 'Uma vez por rodada, pode aumentar em 4 PE o custo de um ritual para conjurá-lo com ação livre.', 34, 'ocultista', 'Conduíte', 40, { action: 'Livre', peCost: '+4 PE', frequency: 'Uma vez por rodada' })
track('Anular Ritual', 'Quando for alvo de um ritual, pode pagar PE iguais ao custo pago pelo conjurador e disputar Ocultismo contra ele. Se vencer, anule o ritual e todos os seus efeitos.', 34, 'ocultista', 'Conduíte', 65, { peCost: 'Igual ao custo pago pelo ritual adversário' })
track('Canalizar o Medo', 'Aprenda o ritual Canalizar o Medo.', 34, 'ocultista', 'Conduíte', 99)
track('Poder do Flagelo', 'Ao conjurar, pode pagar o custo em PE de um ritual com seus próprios PV, gastando 2 PV por PE substituído. Esses PV só podem ser recuperados com descanso.', 34, 'ocultista', 'Flagelador', 10, { peCost: 'Pode substituir 1 PE por 2 PV' })
track('Abraçar a Dor', 'Ao sofrer dano não paranormal, pode gastar uma reação e 2 PE para reduzi-lo à metade.', 34, 'ocultista', 'Flagelador', 40, { action: 'Reação', peCost: '2 PE' })
// O poder começa na p. 34; somente sua frase final foi consultada na p. 35.
track('Absorver Agonia', 'Ao reduzir um ou mais inimigos a 0 PV com um ritual, receba PE temporários iguais ao círculo do ritual utilizado.', 34, 'ocultista', 'Flagelador', 65, {}, 35)

export const ordemClassAbilities = entries
