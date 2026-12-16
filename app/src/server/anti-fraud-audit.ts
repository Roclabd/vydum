type Rule = 4 | 5 | 6 | 7;
type Count = Readonly<{ rule: Rule; count: number }>;
type Schedule = (run: () => void) => void;

const prefixRule = new Map<string,Rule>([
  ['ai-world-generation',4],['ai-world-ip',4],['ai-world-generation-ip',4],
  ['login',5],['generate-ip',5],
  ['publish',7],['publish-save',7],['journey-publish',7],['space-publish',7],['ai-world-publish',7],['publish-new',7],
]);

export function antiFraudRule(rateKey:string):Rule|undefined {
  const end=rateKey.indexOf(':');
  return end<0?undefined:prefixRule.get(rateKey.slice(0,end));
}

const scheduleBatch:Schedule=run=>{setTimeout(run,60_000).unref();};

/** Report a counter per rule and minute, never an address, player, text,
 * URL, request ID or individual event. Full logs cannot slow the request. */
export function createAntiFraudAudit(
  signal:(value:Count)=>void = value=>console.info('VYDUM_ANTIFRAUD '+JSON.stringify(value)),
  schedule:Schedule = scheduleBatch,
) {
  const counts=new Map<Rule,number>();
  return (rule:Rule|undefined)=>{
    if (rule!==4&&rule!==5&&rule!==6&&rule!==7)return;
    const before=counts.get(rule)??0;
    counts.set(rule,Math.min(Number.MAX_SAFE_INTEGER,before+1));
    if (before)return;
    schedule(()=>{
      const count=counts.get(rule)??0;
      counts.delete(rule);
      if(count)try{signal({rule,count});}catch { /* telemetry cannot affect requests */ }
    });
  };
}
