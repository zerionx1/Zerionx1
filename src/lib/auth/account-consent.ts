export const ACCOUNT_CONSENT_VERSION="2026-12-23-v1";
export const OAUTH_CONSENT_KEY="zerion-account-consent";
export type AccountConsent={version:string;adult:boolean;policies:boolean};
export function validAccountConsent(value:unknown):value is AccountConsent{
 if(!value||typeof value!=="object")return false;const c=value as Partial<AccountConsent>;return c.version===ACCOUNT_CONSENT_VERSION&&c.adult===true&&c.policies===true;
}
export function accountConsent(adult:boolean,policies:boolean):AccountConsent{return {version:ACCOUNT_CONSENT_VERSION,adult,policies};}
export function recordedAccountConsent(value:unknown):boolean{if(!validAccountConsent(value))return false;const at=(value as AccountConsent&{acceptedAt?:unknown}).acceptedAt;return typeof at==="string"&&Number.isFinite(Date.parse(at))&&Date.parse(at)<=Date.now()+1000;}
