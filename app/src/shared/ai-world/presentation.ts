/** Localize only an unambiguous canonical object token, not arbitrary names or rules. */
type LabelledKind = {name:string;emoji:string};

export function aiWorldKindLabel(kind:LabelledKind):string {
  return kind.name==='pie' && kind.emoji.replace(/[\uFE0E\uFE0F]/gu,'')==='🥧' ? 'пирог' : kind.name;
}

export function aiWorldKindChange(before:LabelledKind,after:LabelledKind):string|undefined {
  const prior=aiWorldKindLabel(before), next=aiWorldKindLabel(after);
  if(prior!==next)return 'Было: '+prior+'. Теперь: '+next+'.';
}
