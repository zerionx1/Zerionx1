export type WilsonInterval={low:number;high:number};
export function wilsonInterval(wins:number,total:number,z=1.96):WilsonInterval{if(total<=0)return{low:0,high:1};const p=wins/total,z2=z*z,den=1+z2/total,center=(p+z2/(2*total))/den,margin=(z*Math.sqrt((p*(1-p)+z2/(4*total))/total))/den;return{low:Math.max(0,center-margin),high:Math.min(1,center+margin)}}
export function betaSmoothedProbability(wins:number,losses:number,alpha=2,beta=2){const total=wins+losses;return total>0?(wins+alpha)/(total+alpha+beta):0.5}
