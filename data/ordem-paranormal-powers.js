import { digest } from '../utils/crypto.js'
import { homebrews } from '../models/homebrew.model.js'

const source = {
  type: 'book', title: 'Ordem Paranormal RPG',
  file: 'iniciativa-t20-ordem-paranormal-rpg-v1-2-vs-1-4.pdf',
  printedRange: [114, 143], pageNumbering: 'printed',
}

export function ordemParanormalTemplate(page, data) {
  return {
    _id: digest(`ordem-paranormal-114-143:${data.category}:${data.name}`).slice(0, 24),
    kind: 'homebrews',
    data: homebrews.parse(data),
    source: { ...source, page },
  }
}

const powers = [
  [114, 'Variável', 'Aprender Ritual', 'Aprenda um ritual de 1º círculo e, se quiser, troque um ritual conhecido por outro. O círculo disponível sobe para 2º em NEX 45% e 3º em NEX 75%. Conta como poder do elemento escolhido e respeita seu limite de rituais.', { repeatable: true }],
  [114, 'Variável', 'Resistir a <Elemento>', 'Escolha Conhecimento, Energia, Morte ou Sangue. Você recebe resistência 10 ao elemento e o poder conta como sendo dele. Com afinidade, a resistência passa a 20.'],
  [114, 'Conhecimento', 'Expansão de Conhecimento', 'Aprenda um poder de outra classe cujos pré-requisitos cumpra. Com afinidade, aprenda um segundo.', { prerequisites: 'Conhecimento 1' }],
  [114, 'Conhecimento', 'Percepção Paranormal', 'Ao procurar pistas, repita um dado que tenha resultado menor que 10 e aceite o novo resultado. Com afinidade, pode repetir até dois dados.'],
  [114, 'Conhecimento', 'Precognição', 'Receba +2 em Defesa e nas resistências. Com afinidade, fique imune a desprevenido.', { prerequisites: 'Conhecimento 1' }],
  [114, 'Conhecimento', 'Sensitivo', 'Receba +5 em Diplomacia, Intimidação e Intuição. Com afinidade, em testes opostos com essas perícias, o oponente perde 1d20.'],
  [115, 'Conhecimento', 'Visão do Oculto', 'Enxergue no escuro e ganhe +5 em Percepção. Com afinidade, ignore camuflagem.'],
  [115, 'Energia', 'Afortunado', 'Uma vez por rolagem, repita um resultado 1 em um dado diferente de d20. Com afinidade, você também pode repetir um 1 em d20 uma vez por teste.'],
  [115, 'Energia', 'Campo Protetor', 'Ao esquivar, gaste 1 PE para obter +5 em Defesa. Com afinidade, também ganha +5 em Reflexos e, até seu próximo turno, um sucesso em Reflexos que reduziria dano à metade evita todo o dano.', { prerequisites: 'Energia 1', peCost: '1 PE' }],
  [115, 'Energia', 'Causalidade Fortuita', 'Reduza em 5 a DT para procurar pistas até achar uma pista na cena. Com afinidade, a redução se mantém.'],
  [115, 'Energia', 'Golpe de Sorte', 'Seus ataques têm +1 na margem de ameaça. Com afinidade, também ganham +1 no multiplicador de crítico.', { prerequisites: 'Energia 1' }],
  [115, 'Energia', 'Manipular Entropia', 'Gaste 2 PE para outro alvo em alcance curto repetir um dado de perícia. Com afinidade, escolha quantos dados ele repete.', { prerequisites: 'Energia 1', peCost: '2 PE' }],
  [115, 'Morte', 'Encarar a Morte', 'Em cenas de ação, o limite de gasto sobe em 1 PE sem afetar a DT de seus efeitos. Com afinidade, o bônus total passa a 3 PE.'],
  [115, 'Morte', 'Escapar da Morte', 'Uma vez por cena, fique com 1 PV ao sofrer dano que o zeraria, salvo dano massivo. Com afinidade, evite todo o dano ou fique com 1 PV em caso de dano massivo.', { prerequisites: 'Morte 1' }],
  [115, 'Morte', 'Potencial Aprimorado', 'Ganhe +1 PE máximo para cada 5% de NEX, inclusive retroativamente. Com afinidade, ganhe +2 PE por faixa de 5%.'],
  [115, 'Morte', 'Potencial Reaproveitado', 'Uma vez por rodada, passe em uma resistência para ganhar 2 PE temporários cumulativos até o fim da cena. Com afinidade, ganhe 3 PE.'],
  [115, 'Morte', 'Surto Temporal', 'Uma vez por cena no seu turno, gaste 3 PE para uma ação padrão extra. Com afinidade, use uma vez por turno.', { prerequisites: 'Morte 2', peCost: '3 PE' }],
  [116, 'Sangue', 'Anatomia Insana', 'Um resultado par em 1d4 ignora o dano adicional de crítico ou ataque furtivo. Com afinidade, fique imune aos efeitos de ambos.', { prerequisites: 'Sangue 2' }],
  [116, 'Sangue', 'Arma de Sangue', 'Use uma ação de movimento e 2 PE para criar uma arma natural simples, leve e corpo a corpo que causa 1d6 de Sangue até o fim da cena. Uma vez por turno, ao agredir, gaste 1 PE para atacar com ela também. Com afinidade, torna-se permanente e causa 1d10.', { peCost: '2 PE para criar, 1 PE para atacar' }],
  [116, 'Sangue', 'Sangue de Ferro', 'Ganhe +2 PV máximos para cada 5% de NEX, inclusive retroativamente. Com afinidade, ganhe +5 em Fortitude e imunidade a venenos e doenças.'],
  [116, 'Sangue', 'Sangue Fervente', 'Enquanto machucado, ganhe +1 em Agilidade ou Força. Faça a escolha a cada ativação. Com afinidade, o bônus sobe para +2.', { prerequisites: 'Sangue 2' }],
  [116, 'Sangue', 'Sangue Vivo', 'Ao ficar machucado pela primeira vez na cena, ganhe cura acelerada 2, limitada à metade dos PV máximos. Termina com a cena ou ao deixar de estar machucado. Com afinidade, a cura sobe para 5.', { prerequisites: 'Sangue 1' }],
]

const references = [
  [114, 'Transcender e escolher poderes paranormais', 'Transcender dá um poder paranormal e custa a Sanidade que seria obtida naquele avanço de NEX. Cumpra todos os pré-requisitos e escolha cada poder só uma vez, salvo exceções. Pré-requisitos como Morte 2 exigem dois outros poderes daquele elemento.'],
  [114, 'Afinidade Elemental', 'Em NEX 50%, escolha Conhecimento, Energia, Morte ou Sangue. A primeira transcendência a partir daí concede afinidade. Você dispensa componentes do seu elemento, pode aprender rituais que exijam essa afinidade e pode repetir poderes desse elemento para receber seus benefícios de afinidade. Ganhe +2d20 contra seu elemento e sofra −2d20 contra o opressor.'],
  [116, 'Respondendo ao Outro Lado', 'Ao transcender, um Marcado pode ser confrontado por perguntas íntimas de uma entidade. A cena representa o interesse do Outro Lado por quem pode estabelecer esse contato e pelas experiências de que as entidades carecem.'],
  [117, 'Classificação de rituais e sigilos', 'Rituais se comunicam com o Outro Lado por sigilos e se classificam por elemento e círculo, do 1º ao 4º. Os sigilos exprimem seis grupos de ideias, como absorver e defender, acelerar e emitir, libertar e reverter, criar e invocar, aprisionar e conter, e transformar. O mesmo ritual pode se manifestar de formas visuais diferentes.'],
  [118, 'Relação entre elementos', 'Sangue oprime Conhecimento, que oprime Energia, que oprime Morte, que oprime Sangue. Medo é neutro. Uma criatura sofre −2d20 ao resistir a um ritual do elemento que a oprime e ganha +2d20 ao resistir a um ritual do próprio elemento.'],
  [119, 'Aprendendo rituais', 'O poder Aprender Ritual permite conhecer até um número de rituais igual ao Intelecto. Rituais concedidos pelas habilidades de classe do ocultista ficam fora desse limite.'],
  [119, 'Conjurando rituais', 'Pague 1, 3, 6 ou 10 PE para os círculos 1 a 4 e use a ação do ritual. Uma mão livre e componentes do elemento são necessários, salvo exceções como Medo para componentes. Condição ruim exige Vontade DT 15 + PE e condição terrível DT 20 + PE; sofrer dano durante a conjuração exige DT igual ao dano. Falhar perde o ritual e os PE. Só um ritual de ação livre pode ser lançado por rodada. Conjuração maior que uma ação completa deixa você desprevenido.'],
  [119, 'Alcance, alvos e linha de efeito', 'Pessoal parte do conjurador, toque integra a ação, e curto, médio, longo e extremo correspondem a 9, 18, 36 e 90 m. Ilimitado pode alcançar qualquer lugar no mundo. Alvos devem ser percebidos. O mestre pode permitir escolher uma área sem percebê-la com Ocultismo DT 20 + PE. Uma barreira sólida bloqueia a linha de efeito. Áreas podem ser cones, cubos, esferas, linhas ou formatos próprios. Redirecionar um ritual que permita isso gasta ação padrão.'],
  [120, 'Duração e encerramento de rituais', 'Efeitos instantâneos se resolvem imediatamente. Outros duram uma cena, um tempo definido, até uma descarga ou permanentemente. Sustentar custa 1 PE com ação livre no início do turno, com limite de um ritual sustentado. Um alvo direto leva o efeito consigo; uma área afeta quem entra e deixa de afetar quem sai. O conjurador pode dissipar seus rituais em alcance como ação livre. Sua morte encerra os sustentados.'],
  [121, 'Resistência e formas avançadas', 'A DT de resistência usa 10 + limite de PE + Presença. O ritual indica se o sucesso anula, desacredita, reduz parcialmente ou corta à metade antes da resistência a dano. Desacreditar exige interação; quem percebe a ilusão pode alertar aliados com ação livre. Use uma única forma avançada por conjuração, pagando o adicional e cumprindo o círculo ou a afinidade exigidos, dentro do limite de PE.'],
  [121, 'O Custo do Paranormal e Invocando o Medo', 'Ao conjurar outro elemento, teste Ocultismo DT 20 + PE. Falhar custa Sanidade igual ao gasto em PE; falhar por 5 ou mais remove ainda 1 ponto permanente. Apenas Marcados conjuram Medo, sem componentes ou afinidade. Eles perdem Sanidade igual ao custo e mais 1 ponto permanente na forma básica, 2 na discente ou 3 na verdadeira.'],
]

export const ordemParanormalPowers = powers.map(([page, element, name, desc, rules]) =>
  ordemParanormalTemplate(page, { name, desc, category: 'ability', extras: {
    rules: { type: 'paranormal', element, ...rules },
  } }),
)

export const ordemRitualReferences = references.map(([page, name, desc]) =>
  ordemParanormalTemplate(page, { name, desc, category: 'ability', extras: {
    rules: { type: 'reference' },
  } }),
)
