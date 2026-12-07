export const MINIMUM_PARTICIPANT_CENTS = 50_000;

/** Costos de creación por cupo. Los importes se expresan en centavos de ARS. */
export function tournamentCreationCostCents(participantCount:number){
 if(!Number.isInteger(participantCount) || participantCount<2 || participantCount>64)throw new Error('La cantidad de participantes no es válida.');
 return participantCount>20?500_000:participantCount>10?200_000:100_000;
}

/** Cada parte cubre el mayor entre el costo prorrateado y el mínimo configurado. */
export function participantShareCents(participantCount:number,minimumCents=MINIMUM_PARTICIPANT_CENTS){
 const total=Math.max(tournamentCreationCostCents(participantCount),minimumCents*participantCount);
 return Math.ceil(total/participantCount);
}

/** La opción gratuita permite ensayar el flujo sin alterar la tarifa futura. */
export function participationPricing(settings:any,mode:string){
 const configuredCents=settings?.amountCents;
 const standardAmountCents=Number.isSafeInteger(configuredCents) && configuredCents>=MINIMUM_PARTICIPANT_CENTS && configuredCents<=100_000_000 ? configuredCents : MINIMUM_PARTICIPANT_CENTS;
 const freeEntries=settings?.freeEntries===true;
 return {amountCents:0,standardAmountCents,participantAmountCents:freeEntries?0:standardAmountCents,freeEntries,creationCosts:[100_000,200_000,500_000],currency:'ARS',enabled:settings?.enabled ?? true,mode};
}
