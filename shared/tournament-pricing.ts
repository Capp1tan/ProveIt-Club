export const MINIMUM_PARTICIPANT_CENTS = 50_000;

/** Costos de creación por cupo. Los importes se expresan en centavos de ARS. */
export function tournamentCreationCostCents(participantCount:number){
 if(!Number.isInteger(participantCount) || participantCount<2 || participantCount>64)throw new Error('La cantidad de participantes no es válida.');
 return participantCount>20?500_000:participantCount>10?200_000:100_000;
}

/** Si pagan los participantes, cada parte cubre el costo prorrateado, con mínimo de $500. */
export function participantShareCents(participantCount:number){
 const total=Math.max(tournamentCreationCostCents(participantCount),MINIMUM_PARTICIPANT_CENTS*participantCount);
 return Math.ceil(total/participantCount);
}

/** La opción gratuita permite ensayar el flujo sin alterar la tarifa futura. */
export function participationPricing(settings:any,mode:string){
 const standardAmountCents=MINIMUM_PARTICIPANT_CENTS,freeEntries=settings?.freeEntries===true;
 return {amountCents:0,standardAmountCents,participantAmountCents:freeEntries?0:standardAmountCents,freeEntries,creationCosts:[100_000,200_000,500_000],currency:'ARS',enabled:settings?.enabled ?? true,mode};
}
