export const DEFAULT_PARTICIPANT_MINIMUM_CENTS = 50_000;
export const MAX_PARTICIPANT_MINIMUM_CENTS = 100_000_000;

export function isParticipantMinimum(value: number){
 return Number.isSafeInteger(value) && value >= 0 && value <= MAX_PARTICIPANT_MINIMUM_CENTS;
}

/** Costos de creación por cupo. Los importes se expresan en centavos de ARS. */
export function tournamentCreationCostCents(participantCount:number){
 if(!Number.isInteger(participantCount) || participantCount<2 || participantCount>64)throw new Error('La cantidad de participantes no es válida.');
 return participantCount>20?500_000:participantCount>10?200_000:100_000;
}

/** Cada parte cubre el mayor entre el costo prorrateado y el mínimo configurado. */
export function participantShareCents(participantCount:number,minimumCents=DEFAULT_PARTICIPANT_MINIMUM_CENTS){
 return Math.max(Math.ceil(tournamentCreationCostCents(participantCount)/participantCount),minimumCents);
}

/** La opción gratuita permite ensayar el flujo sin alterar la tarifa futura. */
export function participationPricing(settings:any,mode:string){
 const configuredCents=settings?.amountCents;
 const standardAmountCents=isParticipantMinimum(configuredCents) ? configuredCents : DEFAULT_PARTICIPANT_MINIMUM_CENTS;
 const freeEntries=settings?.freeEntries===true;
 return {amountCents:0,standardAmountCents,participantAmountCents:freeEntries?0:standardAmountCents,freeEntries,creationCosts:[100_000,200_000,500_000],currency:'ARS',enabled:settings?.enabled ?? true,mode};
}
