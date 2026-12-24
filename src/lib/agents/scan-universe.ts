import "server-only";
import {coreSymbols} from "@/config/core-symbols";
export const ZERION_CORE_SCAN_SYMBOLS=coreSymbols;
export async function resolveScanUniverse(){return [...coreSymbols]}
