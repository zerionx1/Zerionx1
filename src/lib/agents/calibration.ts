import "server-only";
import { adminSelect } from "@/lib/supabase/admin-rest";
import { betaSmoothedProbability,wilsonInterval } from "./calibration-math";
export type CalibrationInput={market:string;timeframe:string;side:"buy"|"sell";setupKey:string;regime:string;rawScore:number};
export type CalibrationResult={state:"calibrated"|"collecting";probability:number|null;low:number|null;high:number|null;sample:number;wins:number;losses:number;bucket:string;minimumSample:number};
const MIN_SAMPLE=40;
function pct(v:number){return Number((v*100).toFixed(1))}
async function rows(query:string){return adminSelect("signal_outcomes",`${query}&outcome=in.(win,loss)&order=resolved_at.desc&limit=600`).catch(()=>[])}
export async function getCalibratedProbability(input:CalibrationInput):Promise<CalibrationResult>{const exact=`market=eq.${encodeURIComponent(input.market)}&timeframe=eq.${encodeURIComponent(input.timeframe)}&side=eq.${input.side}&setup_key=eq.${encodeURIComponent(input.setupKey)}&regime=eq.${encodeURIComponent(input.regime)}`,broad=`market=eq.${encodeURIComponent(input.market)}&timeframe=eq.${encodeURIComponent(input.timeframe)}&side=eq.${input.side}`;let data=await rows(exact),bucket=`${input.market}:${input.timeframe}:${input.side}:${input.setupKey}:${input.regime}`;if(data.length<MIN_SAMPLE){data=await rows(broad);bucket=`${input.market}:${input.timeframe}:${input.side}:all`;}const wins=data.filter(r=>r.outcome==="win").length,losses=data.filter(r=>r.outcome==="loss").length,total=wins+losses;if(total<MIN_SAMPLE)return{state:"collecting",probability:null,low:null,high:null,sample:total,wins,losses,bucket,minimumSample:MIN_SAMPLE};const p=betaSmoothedProbability(wins,losses),ci=wilsonInterval(wins,total);return{state:"calibrated",probability:pct(p),low:pct(ci.low),high:pct(ci.high),sample:total,wins,losses,bucket,minimumSample:MIN_SAMPLE}}
export const calibrationMinimumSample=MIN_SAMPLE;
