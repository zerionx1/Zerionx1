import "server-only";
import {coreSymbols} from "@/config/core-symbols";
export const ZERION_CORE_SCAN_SYMBOLS=coreSymbols.map(s=>s==="EURUSD"?"SOL/USDT":s);
export async function resolveScanUniverse(){return [...ZERION_CORE_SCAN_SYMBOLS]}
