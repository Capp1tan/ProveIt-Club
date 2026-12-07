import {adminConsole} from '../functions/admin-console/resource';
import { a, defineData, type ClientSchema } from '@aws-amplify/backend';
import { clubAccount } from '../functions/club-account/resource';
import { respondInvitation } from '../functions/respond-invitation/resource';
import { createTournament } from '../functions/create-tournament/resource';
import { social } from '../functions/social/resource';

/**
 * Perfil público solo para personas con sesión iniciada.
 * Cada usuario puede modificar su propio perfil; el correo no se almacena aquí.
 */
import { billing } from '../functions/billing/resource';
import { maintenance } from '../functions/maintenance/resource';

const schema = a.schema({
  // Aviso público mínimo para una sala legible por cuentas del club; sin datos privados del invitado.
  TournamentLobbySignal:a.customType({id:a.id().required(),tournamentId:a.id().required(),status:a.string().required(),changedAt:a.datetime().required()}),
  answerTournamentInvitation:a.mutation().arguments({invitationId:a.id().required(),accept:a.boolean().required(),acceptOrganizerDecision:a.boolean(),acceptTerms:a.boolean(),termsVersion:a.integer()})
    .returns(a.ref('TournamentLobbySignal')).authorization(allow=>[allow.authenticated()]).handler(a.handler.function(respondInvitation)),
  tournamentCompetition:a.mutation().arguments({tournamentId:a.id().required(),action:a.string().required(),ready:a.boolean(),fromProfileId:a.id(),toProfileId:a.id(),reason:a.string(),drawRevision:a.integer()}).returns(a.ref('TournamentLobbySignal')).authorization(allow=>[allow.authenticated()]).handler(a.handler.function(respondInvitation)),
  onTournamentLobby:a.subscription().for([a.ref('answerTournamentInvitation'),a.ref('tournamentCompetition')]).arguments({tournamentId:a.id().required()})
    .authorization(allow=>[allow.authenticated()]).handler(a.handler.custom({entry:'./lobby-signal.js'})),
  // Avisos mínimos: no transmiten mensajes ni perfiles. El receptor se filtra
  // por el sub real del token, sin aceptar destinatarios desde el navegador.
  ChatSignal:a.customType({eventId:a.string().required(),recipients:a.string().required().array().required()}),
  clubChatSend:a.mutation().arguments({selfProfileId:a.id(),targetProfileId:a.id(),roomType:a.string(),roomId:a.id(),body:a.string(),messageId:a.id()})
    .returns(a.ref('ChatSignal')).authorization(allow=>[allow.authenticated()]).handler(a.handler.function(social)),
  onClubChat:a.subscription().for(a.ref('clubChatSend')).authorization(allow=>[allow.authenticated()])
    .handler(a.handler.custom({entry:'./chat-signal.js'})),
  // El resolver vuelve a comprobar el Creador; ninguna consulta administrativa es pública.
  clubAdmin:a.mutation().arguments({action:a.string().required(),collection:a.string(),targetId:a.string(),cursor:a.string(),search:a.string(),roomKey:a.string(),reason:a.string(),enabled:a.boolean(),revision:a.string(),path:a.string(),contentType:a.string(),size:a.integer(),title:a.string(),detail:a.string()}).returns(a.string()).authorization(allow=>[allow.authenticated()]).handler(a.handler.function(adminConsole)),
  // Una única puerta validada: el cliente nunca puede listar mensajes de otras salas.
  clubSocial:a.mutation().arguments({action:a.string().required(),selfProfileId:a.id(),targetProfileId:a.id(),roomType:a.string(),roomId:a.id(),body:a.string(),messageId:a.id(),cursor:a.string(),after:a.string(),seenCount:a.integer()}).returns(a.string()).authorization(allow=>[allow.authenticated()]).handler(a.handler.function(social)),
  clubCommunity:a.mutation().arguments({action:a.string().required(),targetProfileId:a.id(),cursor:a.string(),path:a.string(),contentType:a.string(),size:a.integer(),tournamentId:a.id(),chestId:a.id(),judgeId:a.id(),positive:a.boolean(),reason:a.string(),status:a.string(),reportId:a.string(),description:a.string(),conflicts:a.string()}).returns(a.string()).authorization(allow=>[allow.authenticated()]).handler(a.handler.function(social)),
  Profile: a
    .model({
      nickname: a.string().required(),
      bio: a.string(),
      avatarPath: a.string(),
      accountComplete: a.boolean(),
      visibility:a.string(), socialLinks:a.string(), judgeEnabled:a.boolean(),
    })
    .secondaryIndexes(index=>[index('avatarPath').name('byAvatarPath').queryField('profilesByAvatarPath')])
    .authorization((allow) => [
      allow.owner().to(['read']),
    ]),
  // El teléfono nunca se publica en Profile. Sólo su dueño puede leerlo.
  PrivateAccount: a.model({ accountSub: a.string().required(), country:a.string(), phoneNumber: a.string().required(), phoneVerified: a.boolean().required(), revision: a.integer().required() })
    .authorization(allow => [allow.ownerDefinedIn('accountSub').identityClaim('sub').to(['read'])]),
  UniqueClaim: a.model({ accountSub: a.string().required() })
    .authorization(allow => [allow.ownerDefinedIn('accountSub').identityClaim('sub').to(['read'])]),
  ClubBadge: a.model({ accountSub: a.string().required(), accountUsername: a.string(), code: a.string().required(), label:a.string(), color:a.string(), effect:a.string() })
    .authorization(allow => [allow.ownerDefinedIn('accountSub').identityClaim('sub').to(['read'])]),
  ClubAccess: a.customType({ isCreator: a.boolean().required(),phoneOptional:a.boolean() }),
  deleteClubTournament: a.mutation().arguments({ tournamentId: a.id().required(), confirmation:a.string() }).returns(a.boolean()).authorization(allow=>[allow.authenticated()]).handler(a.handler.function(maintenance)),
  deleteMyClubAccount: a.mutation().arguments({ confirmation: a.string().required() }).returns(a.boolean()).authorization(allow=>[allow.authenticated()]).handler(a.handler.function(maintenance)),
  initializeClubAccess: a.mutation().returns(a.ref('ClubAccess')).authorization(allow => [allow.authenticated()]).handler(a.handler.function(clubAccount)),
  setClubPhoneOptional:a.mutation().arguments({profileId:a.id().required(),phoneOptional:a.boolean().required()}).returns(a.ref('ClubAccess')).authorization(allow=>[allow.authenticated()]).handler(a.handler.function(clubAccount)),
  manageClubBadge: a.mutation().arguments({ profileId: a.id().required(), code: a.string().required(), enabled: a.boolean().required(), label:a.string(),color:a.string(),effect:a.string() })
    .returns(a.ref('ClubAccess')).authorization(allow => [allow.authenticated()]).handler(a.handler.function(clubAccount)),
  saveClubProfile: a.mutation().arguments({ profileId: a.id(), nickname: a.string().required(), bio: a.string(), avatarPath: a.string(), phoneNumber: a.string(), country:a.string(), visibility:a.string(), socialLinks:a.string(), judgeEnabled:a.boolean() })
    .returns(a.ref('Profile')).authorization(allow => [allow.authenticated()]).handler(a.handler.function(clubAccount)),
  confirmClubPhone: a.mutation().arguments({ country:a.string().required() })
    .returns(a.boolean()).authorization(allow=>[allow.authenticated()]).handler(a.handler.function(clubAccount)),
  // Solicitudes de cobro privadas: sólo la cuenta que paga puede consultarlas.
  TournamentPayment: a.model({
    createdBySub:a.string().required(),tournamentName:a.string().required(),status:a.string().required(),
    kind:a.string(),tournamentId:a.id(),participantProfileId:a.id(),rosterIndex:a.integer(),entryConfirmed:a.boolean(),payerMode:a.string(),participantAmountCents:a.integer(),
    amountCents:a.integer().required(),currency:a.string().required(),paymentMode:a.string().required(),
    payload:a.string(),checkoutUrl:a.string(),preferenceId:a.string(),collectorId:a.string(),paymentId:a.string(),
    paymentProvider:a.string(),qrPayload:a.string(),paymentOrderId:a.string(),qrExpiresAt:a.datetime(),qrExternalReference:a.string(),
    expiresAt:a.datetime().required(),leaseUntil:a.float(),lastCheckedAt:a.float(),deletedAt:a.datetime(),
  }).secondaryIndexes(index=>[index('paymentOrderId').name('byPaymentOrder').queryField('paymentsByOrder')])
    .authorization(allow=>[allow.ownerDefinedIn('createdBySub').identityClaim('sub').to(['read'])]),
  BillingSettings: a.model({amountCents:a.integer().required(),enabled:a.boolean().required(),freeEntries:a.boolean(),paymentProvider:a.string()})
    .authorization(allow=>[allow.authenticated().to(['read'])]),
  TournamentFee: a.customType({amountCents:a.integer().required(),currency:a.string().required(),enabled:a.boolean().required(),mode:a.string().required(),canPay:a.boolean().required(),exempt:a.boolean(),exemptionSource:a.string(),standardAmountCents:a.integer(),participantAmountCents:a.integer(),freeEntries:a.boolean(),creationCosts:a.integer().array(),paymentProvider:a.string().required(),mercadoPagoQrReady:a.boolean().required()}),
  getTournamentFee:a.query().returns(a.ref('TournamentFee')).authorization(allow=>[allow.authenticated()]).handler(a.handler.function(billing)),
  setTournamentFee:a.mutation().arguments({amountCents:a.integer().required(),enabled:a.boolean().required(),freeEntries:a.boolean(),paymentProvider:a.string()}).returns(a.ref('TournamentFee')).authorization(allow=>[allow.authenticated()]).handler(a.handler.function(billing)),
  prepareTournamentEntryPayment:a.mutation().arguments({invitationId:a.id().required(),acceptTerms:a.boolean().required(),termsVersion:a.integer().required(),acceptOrganizerDecision:a.boolean()}).returns(a.ref('TournamentPayment')).authorization(allow=>[allow.authenticated()]).handler(a.handler.function(billing)),
  checkTournamentPayment:a.mutation().arguments({checkoutId:a.id().required(),renewQr:a.boolean()}).returns(a.ref('TournamentPayment')).authorization(allow=>[allow.authenticated()]).handler(a.handler.function(billing)),
  // Las cuentas pueden consultar torneos. Sólo la función validada los escribe.
  Tournament: a.model({
    name: a.string().required(),
    activity: a.string().required(),
    format: a.string().required(),
    description: a.string(),
    overview:a.string(),coverPath:a.string(),prizeImagePath:a.string(),participantLimit:a.integer(),prizeExpected:a.boolean(),entryFeeCents:a.integer(),entryPaymentStatuses:a.string().array(),creationCostCents:a.integer(),payerMode:a.string(),
    participantIds: a.string().required().array().required(),
    participantNames: a.string().required().array().required(),
    judgeIds: a.string().required().array().required(),
    judgeNames: a.string().required().array().required(),
    treasurerId: a.string(),
    treasurerName: a.string(),
    createdBySub: a.string().required(),
    status: a.string().required(),
    deletedAt: a.datetime(),
    deletedBySub: a.string(),
    featured: a.boolean(),
    featuredAt: a.datetime(),
    // Opcionales para conservar los torneos anteriores; obligatorios al crear nuevos.
    arbitrationMode: a.string(),
    consentVersion: a.string(),
    organizerConsentAt: a.datetime(),
    startsAt: a.datetime(),
    timeZone: a.string(),
    creationPaymentStatus:a.string(),
    paymentMode:a.string(),
    winnerProfileId: a.id(),
    runnerUpProfileId:a.id(),thirdPlaceProfileId:a.id(),
    winnerName: a.string(),
    decidedBySub: a.string(),
    decidedByLabel: a.string(),
    decidedAt: a.datetime(),
    // Estados alineados con participantes, jueces y tesorero. Ausente en torneos anteriores.
    rosterStatuses: a.string().required().array(),
    membershipRevision: a.integer(),
    draw: a.string(),teams:a.string(),competitionVersion:a.integer(),competitionState:a.string(),
    termsVersion:a.integer(), conflicts:a.string(), clubRewards:a.boolean(), resultReason:a.string(), resultKind:a.string(),
    prizeHolder:a.string(), prizeFunder:a.string(), prizeFundingStatus:a.string(), prizeType:a.string(),
    // Premio provisional, editable sólo a través de la función que comprueba al juez.
    prizeTitle:a.string(), prizeDescription:a.string(), prizeLinks:a.string(), prizeAttachments:a.string(),
    prizeRevision:a.integer(), prizeUpdatedAt:a.datetime(), prizeUpdatedBySub:a.string(),
  }).authorization(allow => [allow.authenticated().to(['read'])]),
  TournamentInvitation: a.model({
    tournamentId: a.id().required(),
    tournamentName: a.string().required(),
    recipientSub: a.string().required(),
    profileId: a.id().required(),
    role: a.string().required(),
    rosterIndex: a.integer().required(),entryFeeCents:a.integer(),
    status: a.string().required(),
    invitedBySub: a.string().required(),
    arbitrationMode: a.string(),
    consentVersion: a.string(),
    consentAcceptedAt: a.datetime(),
    startsAt: a.datetime(),
    timeZone: a.string(),
    rulesSnapshot: a.string(), termsChangedBy:a.string(), termsVersion:a.integer(), termsAcceptedAt:a.datetime(), conflictsSnapshot:a.string(),
  }).secondaryIndexes(index=>[index('recipientSub').sortKeys(['status']).name('byRecipientStatus').queryField('invitationsByRecipient')])
    .authorization(allow => [allow.ownerDefinedIn('recipientSub').identityClaim('sub').to(['read'])]),
  PrizeUpload:a.customType({path:a.string().required(),url:a.string().required()}),
  prepareClubPrizeUpload:a.mutation().arguments({tournamentId:a.id().required(),uploadContentType:a.string().required(),uploadSize:a.integer().required()}).returns(a.ref('PrizeUpload')).authorization(allow=>[allow.authenticated()]).handler(a.handler.function(respondInvitation)),
  saveClubTournamentPrize:a.mutation().arguments({tournamentId:a.id().required(),prizeTitle:a.string().required(),prizeDescription:a.string(),prizeLinks:a.string(),prizeAttachments:a.string(),prizeRevision:a.integer().required(),prizeHolder:a.string(),prizeFunder:a.string(),prizeFundingStatus:a.string(),prizeType:a.string()}).returns(a.ref('Tournament')).authorization(allow=>[allow.authenticated()]).handler(a.handler.function(respondInvitation)),
  recordClubDuelResult: a.mutation().arguments({ tournamentId: a.id().required(), winnerProfileId: a.id().required(), matchId:a.string(), runnerUpProfileId:a.id(),thirdPlaceProfileId:a.id(),resultReason:a.string(),resultKind:a.string() })
    .returns(a.ref('Tournament')).authorization(allow => [allow.authenticated()]).handler(a.handler.function(respondInvitation)),
  prepareTournamentDraw: a.mutation().arguments({ tournamentId: a.id().required() })
    .returns(a.ref('Tournament')).authorization(allow => [allow.authenticated()])
    .handler(a.handler.function(respondInvitation)),
  respondToTournamentInvitation: a.mutation().arguments({
    invitationId: a.id().required(),
    accept: a.boolean().required(),
    acceptOrganizerDecision: a.boolean(), acceptTerms:a.boolean(), termsVersion:a.integer(),
  }).returns(a.ref('TournamentInvitation'))
    .authorization(allow => [allow.authenticated()])
    .handler(a.handler.function(respondInvitation)),
  createClubTournament: a.mutation().arguments({
    tournamentId: a.id().required(),
    manualOrder: a.id().array(),
    payerMode:a.string(),
    arbitrationMode: a.string().required(),
    startsAt: a.datetime().required(),
    timeZone: a.string().required(),
    acceptOrganizerDecision: a.boolean(),
    name: a.string().required(),
    activity: a.string().required(),
    format: a.string().required(),
    description: a.string(), conflicts:a.string(),
    overview:a.string(),coverPath:a.string(),prizeImagePath:a.string(),participantLimit:a.integer(),prizeExpected:a.boolean(),
    prizeType:a.string(),prizeTitle:a.string(),prizeDescription:a.string(),prizeHolder:a.string(),prizeFunder:a.string(),
    participantIds: a.string().required().array().required(), teams:a.string(),
    judgeIds: a.string().required().array().required(),
    treasurerId: a.string(),
  }).returns(a.ref('TournamentPayment'))
    .authorization(allow => [allow.authenticated()])
    .handler(a.handler.function(createTournament)),
});

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({ schema });



