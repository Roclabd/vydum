import { safeText } from '../text-policy.ts';
import { aiWorldEditResponseSchema, aiWorldResponseSchema } from './plan.ts';

const nonNames = /(?:^| )(?:не|никто|без|или|либо|герой|игрок|персонаж|кто|если|когда|это|мой)(?: |$)/iu;

/** Only an explicit short name before the first full stop. Never infer a
 * protagonist from another noun in the idea or from the aim of an edit. */
export function explicitAiWorldHero(text: string): string | undefined {
  const match=/^\s*(?:я|(?:мой +)?герой) *[—–:-] *([а-яё]{3,18}(?: +[а-яё]{2,18})?)[.!] +\S/iu.exec(text.normalize('NFC'));
  const name=match?.[1].replace(/ +/gu,' ');
  if (!name || name.length>24 || nonNames.test(name)||!safeText(name)) return;
  return name;
}

const normalized=(value:string)=>value.normalize('NFC').trim().replace(/ +/gu,' ').toLowerCase();
export function matchesExplicitAiWorldHero(text:string,name:string): boolean {
  const actor=explicitAiWorldHero(text);
  return !actor || normalized(actor)===normalized(name);
}

export function aiWorldProviderSchema(text:string,editing:boolean):Record<string,unknown> {
  if (editing) return aiWorldEditResponseSchema;
  const actor = explicitAiWorldHero(text);
  if (!actor) return aiWorldResponseSchema;
  const properties=aiWorldResponseSchema.properties as Record<string,unknown>;
  const hero=properties.hero as {properties:Record<string,unknown>};
  // This is the same JSON Schema dialect and only narrows one string
  // field; mechanics and visual choice remain model-authored.
  return {...aiWorldResponseSchema,properties:{...properties,hero:{...hero,
    properties:{...hero.properties,name:{type:'string',enum:[actor]}},
  }}};
}
