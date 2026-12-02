import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import { schemas, profile } from '../models/index.js'
import { extras, ids } from '../models/shared.js'
const agent=JSON.parse(readFileSync(new URL('../examples/agent.json',import.meta.url)));
const ritual = {
  name: 'Chama', desc: 'Uma chama ritualística', category: 'ritual',
  elements: ['Fogo', 'Conhecimento'], area: 'Esfera de 3 m', circle: 2,
  execution: 'Uma ação', range: '9 m', effect: 'Causa dano', resistances: 'Reflexos reduz à metade',
  baseDice: 2, maxFinalDice: 6,
}

test('rituais validam os novos campos e mantêm homebrews antigos compatíveis', () => {
  assert.deepEqual(schemas.homebrews.parse(ritual), { ...ritual, extras: {} })
  const old = schemas.homebrews.parse({ name: 'Antigo', desc: 'Descrição antiga', category: 'ritual' })
  assert.deepEqual(old.elements, [])
  assert.equal(old.baseDice, 0)
  assert.equal(old.maxFinalDice, 0)
  assert.ok(schemas.homebrews.safeParse({ name: 'Item', desc: 'Descrição', category: 'item' }).success)
  for (const invalid of [{ elements: 'Fogo' }, { elements: [2] }, { circle: 1.5 }, { circle: -1 },
    { baseDice: '2' }, { baseDice: -1 }, { maxFinalDice: 1 }, { maxFinalDice: 6.5 }, { area: 3 },
    { execution: [] }, { range: 9 }, { effect: {} }, { resistances: [] }]) {
    assert.equal(schemas.homebrews.safeParse({ ...ritual, ...invalid }).success, false, JSON.stringify(invalid))
  }
})

test('rituais nas fichas são validados sem perder campos legados ou extras', () => {
  for (const schema of [schemas.beings, schemas.agents, schemas.threats]) {
    const { class: role, ...input } = structuredClone(agent)
    if (schema === schemas.agents) input.class = role
    if (schema === schemas.threats) input.vd = 80
    const { category, desc, ...entry } = ritual
    input.habilities.extras = { custom: true, dossier: { custom: 'preservar', rituals: [
      { ...entry, description: desc, custom: 'preservar' }, { name: 'Ritual antigo', description: 'Legado' },
    ] } }
    assert.deepEqual(schema.parse(input).habilities.extras, input.habilities.extras)
    input.habilities.extras.dossier.rituals[0].maxFinalDice = 1
    const invalid = schema.safeParse(input)
    assert.equal(invalid.success, false)
    assert.deepEqual(invalid.error.issues[0].path, ['habilities', 'extras', 'dossier', 'rituals', 0, 'maxFinalDice'])
  }
})
test('atributos atuais iniciam nos máximos em fichas antigas e preservam valores explícitos', () => {
  const names = ['pv', 'dp', 'shield', 'defense', 'sanity', 'ammo']
  for (const schema of [schemas.beings, schemas.agents, schemas.threats]) {
    const { class: role, ...input } = structuredClone(agent)
    if (schema === schemas.agents) input.class = role
    if (schema === schemas.threats) input.vd = 80
    delete input.atributes.defense
    for (const name of names) delete input.atributes[`current-${name}`]
    input.atributes.pv = -1
    input.atributes.shield = 0
    const parsed = schema.parse(input)
    assert.equal(parsed.atributes.defense, 0)
    for (const name of names) {
      assert.equal(parsed.atributes[`current-${name}`], parsed.atributes[name])
      parsed.atributes[name] = 20
      parsed.atributes[`current-${name}`] = 0
    }
    assert.deepEqual(schema.parse(parsed), parsed)
    for (const name of names) {
      const invalid = structuredClone(parsed)
      invalid.atributes[`current-${name}`] = '10'
      assert.equal(schema.safeParse(invalid).success, false)
    }
  }
})
test('extras preservam valores heterogêneos e usam objeto vazio por padrão', () => {
  const input = { text: 'ritual', count: 2, enabled: true, nested: { tags: ['a'] }, empty: null }
  assert.deepEqual(extras.parse(input), input)
  assert.deepEqual(extras.parse(undefined), {})
  assert.equal(extras.safeParse([]).success, false)
})
test('referências rejeitam coleções excessivas e IDs repetidos', () => {
  const input = Array.from({ length: 501 }, (_, i) => i.toString(16).padStart(24, '0'))
  assert.equal(ids.safeParse(input.slice(0, 500)).success, true)
  assert.equal(ids.safeParse(input).success, false)
  assert.equal(ids.safeParse([input[0], input[0]]).success, false)
})
test('investigação aceita bônus e mantém compatibilidade com fichas antigas', () => {
  const legacy = structuredClone(agent)
  delete legacy.habilities.lasts.investigation
  assert.ok(schemas.agents.safeParse(legacy).success)
  const updated = structuredClone(legacy)
  updated.habilities.lasts.investigation = 15
  assert.equal(schemas.agents.parse(updated).habilities.lasts.investigation, 15)
  updated.habilities.lasts.investigation = '15'
  assert.equal(schemas.agents.safeParse(updated).success, false)
})
test('agente e ameaça preservam todos os campos de being',()=>{
  const {class:role,...being}=agent;
  assert.deepEqual(schemas.beings.parse(being),being);
  assert.equal(schemas.agents.parse(agent).class,role);
  assert.equal(schemas.threats.parse({...being,vd:80}).vd,80);
  for(const schema of [schemas.beings,schemas.agents,schemas.threats]){
    const copy=structuredClone(being);delete copy.caractheristics['player-name'];
    assert.equal(schema.safeParse(copy).success,false);
  }
});
test('ordem das datas e limites de dificuldade',()=>{
  const data={name:'Torre',desc:'Missão',start:'2026-01-01T00:00:00Z',end:'2026-01-02T00:00:00Z',users:[],enemies:[],locals:[],dificulty:{level:1,'rolling-minimum-level':5}};
  assert.ok(schemas.campaigns.safeParse(data).success);
  assert.ok(!schemas.campaigns.safeParse({...data,end:'2025-01-01T00:00:00Z'}).success);
  assert.ok(!schemas.campaigns.safeParse({...data,dificulty:{...data.dificulty,'rolling-level-cap':3}}).success);
});
test('perfil aceita URL HTTPS e rejeita campos de conta',()=>{
  assert.ok(profile.safeParse({name:'Vigia',image:'https://example.org/avatar.png'}).success);
  assert.ok(!profile.safeParse({owner:'outro'}).success);
});
