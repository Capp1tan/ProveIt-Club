// Sólo servidor: importes en centavos, claves en secretos y comprobación contra MP.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, QueryCommand, UpdateCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { createHash } from 'node:crypto';
import { assertActiveTournament } from '../lifecycle';
import {respond} from '../respond-invitation/handler';
import {participationPricing} from '../../../shared/tournament-pricing';
export const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
export const table = (key: string) => process.env[key]!;
export const read = async (key: string, id: string): Promise<any> => (await db.send(new GetCommand({TableName:table(key),Key:{id},ConsistentRead:true}))).Item;
export const mode = () => process.env.MERCADOPAGO_MODE === 'preview' ? 'PREVIEW' : process.env.MERCADOPAGO_MODE === 'live' ? 'LIVE' : 'TEST';
export async function mp(path: string, body?: any, method?:string, extraHeaders:Record<string,string>={}): Promise<any> {
  if(mode()==='PREVIEW') throw new Error('Los pagos están desactivados en esta vista previa.');
  const isQrOrder = path === '/v1/orders' || path.startsWith('/v1/orders/');
  const token = isQrOrder ? process.env.MERCADOPAGO_QR_ACCESS_TOKEN : process.env.MERCADOPAGO_ACCESS_TOKEN;
  if(!token) throw new Error('Los pagos todavía no están configurados.');
  const response=await fetch('https://api.mercadopago.com'+path,{method:method || (body?'POST':'GET'),headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...extraHeaders},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(8000)});
  if(!response.ok) {
    // Nunca devolver respuestas del proveedor con datos privados o credenciales.
    const failure = await response.json().catch(() => null);
    const code = failure?.code || failure?.errors?.[0]?.code;
    console.warn('mercadopago_api_error',{
      status:response.status,path:path.split('?')[0],
      code:typeof code==='string' && /^[a-z0-9_]{1,80}$/i.test(code) ? code : undefined,
    });
    if(response.status===401 || response.status===403)throw new Error('Mercado Pago rechazó la autorización. Avisale a Administración para que revise la configuración de cobros.');
    if(response.status===409)throw new Error('Mercado Pago no pudo retomar este intento de cobro. Esperá un momento y reintentá desde esta misma solicitud.');
    if(response.status===400)throw new Error('Mercado Pago rechazó los datos del cobro. Avisale a Administración si el problema persiste.');
    throw new Error('Mercado Pago no pudo responder al cobro. Probá nuevamente en unos instantes.');
  }
  return response.json();
}
export async function isCreator(sub: string) {return (await read('CLAIM_TABLE_NAME','creator'))?.accountSub===sub;}
// Permiso privado asociado al sub estable: nunca se acepta un rol del navegador.
export async function creationExemption(sub:string) {
  if(await isCreator(sub))return {enabled:true,source:'CREATOR',revision:null};
  const grant=await read('CLAIM_TABLE_NAME','creation-exempt:'+sub);
  return {enabled:grant?.enabled===true,source:grant?.enabled===true?'ADMIN':null,revision:grant?.revision || null};
}
export async function fee() {
  const settings=await read('BILLING_SETTINGS_TABLE_NAME','participation');
  const paymentProvider=settings?.paymentProvider==='MERCADOPAGO_QR'?'MERCADOPAGO_QR':'MERCADOPAGO';
  const mercadoPagoQrReady=Boolean(process.env.MERCADOPAGO_QR_ACCESS_TOKEN && process.env.MERCADOPAGO_QR_POS_ID);
  if(mode()==='PREVIEW')return {...participationPricing({...settings,enabled:true,freeEntries:true},mode()),paymentProvider,mercadoPagoQrReady};
  // Si todavía no existe una fila de configuración, el sitio permanece en
  // modo gratuito de prueba. Sólo una decisión administrativa explícita puede
  // activar los cobros más adelante.
  return {...participationPricing({...settings,freeEntries:settings?.freeEntries!==false},mode()),paymentProvider,mercadoPagoQrReady};
}
export async function configuredPaymentProvider(){return (await fee()).paymentProvider;}
export async function assertBillingAccess(sub:string) {
  if(mode()==='PREVIEW')return;
  if(mode()==='TEST' && !(await fee()).freeEntries && !(await creationExemption(sub)).enabled)throw new Error('Los pagos están en preparación. Por ahora sólo el Creador puede probar el proceso.');
}
export function publicCheckout(row:any) {
  // Las mutaciones no necesitan enviar el borrador ni el identificador del pagador.
  return {id:row.id,kind:row.kind,tournamentId:row.tournamentId,participantProfileId:row.participantProfileId,entryConfirmed:row.entryConfirmed,payerMode:row.payerMode,participantAmountCents:row.participantAmountCents,tournamentName:row.tournamentName,createdBySub:row.createdBySub,status:row.status,amountCents:row.amountCents,currency:row.currency,paymentMode:row.paymentMode,paymentProvider:row.paymentProvider || 'MERCADOPAGO',checkoutUrl:row.deletedAt?null:row.checkoutUrl,qrPayload:row.deletedAt?null:row.qrPayload,qrExpiresAt:qrExpiry(row),expiresAt:row.expiresAt,createdAt:row.createdAt,updatedAt:row.updatedAt,deletedAt:row.deletedAt};
}
export async function ensureCheckout(row:any,sub:string) {
  if(row.createdBySub!==sub)throw new Error('Esta solicitud no te pertenece.');
  if(row.deletedAt)throw new Error('La solicitud o el torneo fueron eliminados. No vuelvas a pagar este enlace.');
  if(row.status==='EXEMPT')return publicCheckout(row);
  if(row.kind==='CREATION' && !row.payload && row.status==='PENDING')throw new Error('Este cobro de creación pertenece al flujo anterior. Iniciá un torneo nuevo.');
  if(row.paymentMode!==mode())throw new Error('Este enlace pertenece al entorno anterior. Creá un torneo nuevo para obtener un pago real.');
  if(row.status==='APPROVED' || row.checkoutUrl || row.paymentOrderId || row.status==='REVERSED')return publicCheckout(row);
  if(Date.parse(row.expiresAt)<=Date.now())throw new Error('La solicitud venció. Creá un nuevo borrador.');
  if(row.paymentMode!==mode())throw new Error('Esta solicitud pertenece a otro entorno de pagos. Creá un nuevo borrador.');
  const now=new Date().toISOString(),lease=Date.now()+45000;
  try {await db.send(new UpdateCommand({TableName:table('PAYMENT_TABLE_NAME'),Key:{id:row.id},UpdateExpression:'SET leaseUntil = :lease',ConditionExpression:'attribute_not_exists(checkoutUrl) AND attribute_not_exists(paymentOrderId) AND (#s = :pending) AND (attribute_not_exists(leaseUntil) OR leaseUntil < :now)',ExpressionAttributeNames:{'#s':'status'},ExpressionAttributeValues:{':lease':lease,':now':Date.now(),':pending':'PENDING'}}));}
  catch(error){if((error as Error).name!=='ConditionalCheckFailedException')throw error;return publicCheckout(await read('PAYMENT_TABLE_NAME',row.id));}
  try {
    const provider=row.paymentProvider || 'MERCADOPAGO';
    if(provider==='MERCADOPAGO_QR')return await createQrOrder(row,lease);
    const account=await mp('/users/me');
    if(account.site_id!=='MLA')throw new Error('La cuenta de cobro debe operar en Argentina.');
    if(mode()==='LIVE' && account.tags?.includes('test_user'))throw new Error('La cuenta de cobro todavía corresponde a un vendedor ficticio. Contactá al administrador.');
    const back='https://proveitclub.win/pago.html?id='+encodeURIComponent(row.id);
    const preference=await mp('/checkout/preferences',{
      items:[{id:row.kind==='ENTRY'?'tournament-entry':'tournament-creation',title:row.kind==='ENTRY'?'ProveIt Club — inscripción a '+row.tournamentName:'ProveIt Club — creación de '+row.tournamentName,description:row.kind==='ENTRY'?'Inscripción individual al torneo; no es un aporte a un fondo de premios':'Costo fijo de creación del torneo',currency_id:'ARS',quantity:1,unit_price:row.amountCents/100}],
      external_reference:row.id,metadata:{proveit_checkout:row.id},
      back_urls:{success:back,pending:back,failure:back},auto_return:'approved',
      notification_url:process.env.PAYMENT_WEBHOOK_URL,
      expires:true,expiration_date_from:now,expiration_date_to:row.expiresAt,
      payment_methods:{excluded_payment_types:[{id:'ticket'},{id:'atm'}],installments:1},
      statement_descriptor:'PROVEIT CLUB',
    });
    const checkoutUrl=row.paymentMode==='TEST' ? preference.sandbox_init_point : preference.init_point;
    if(!/^https:\/\/(?:www|sandbox)\.mercadopago\.com\.ar\//.test(checkoutUrl || ''))throw new Error('Mercado Pago no devolvió una dirección de cobro válida.');
    await db.send(new UpdateCommand({TableName:table('PAYMENT_TABLE_NAME'),Key:{id:row.id},UpdateExpression:'SET checkoutUrl=:url, preferenceId=:pref, collectorId=:collector, updatedAt=:now REMOVE leaseUntil',ConditionExpression:'leaseUntil=:lease AND #s=:pending',ExpressionAttributeNames:{'#s':'status'},ExpressionAttributeValues:{':url':checkoutUrl,':pref':String(preference.id),':collector':String(account.id),':now':now,':lease':lease,':pending':'PENDING'}}));
    return publicCheckout({...row,checkoutUrl,updatedAt:now});
  } catch(error) {
    // No se comparte ningún checkout si no se pudo guardar su referencia primero.
    await db.send(new UpdateCommand({TableName:table('PAYMENT_TABLE_NAME'),Key:{id:row.id},UpdateExpression:'REMOVE leaseUntil',ConditionExpression:'leaseUntil=:lease',ExpressionAttributeValues:{':lease':lease}})).catch(()=>{});
    throw error;
  }
}
const QR_DURATION_MS = 5 * 60_000;
function legacyQrDuration(row:any) {
  return Math.max(30_000,Math.min(900_000,Math.floor((Date.parse(row.expiresAt)-Date.parse(row.createdAt))/1000)*1000));
}
function qrExpiry(row:any) {
  if(row.paymentProvider!=='MERCADOPAGO_QR' || !row.paymentOrderId)return undefined;
  if(row.qrExpiresAt)return row.qrExpiresAt;
  // Las ordenes anteriores usaban una duracion de hasta 15 minutos.
  const created=Date.parse(row.createdAt), deadline=Date.parse(row.expiresAt), issued=Date.parse(row.updatedAt);
  if(!Number.isFinite(created) || !Number.isFinite(deadline) || !Number.isFinite(issued))return undefined;
  return new Date(issued+legacyQrDuration(row)).toISOString();
}

async function createQrOrder(row:any,lease:number,previousOrderId?:string) {
  const posId=process.env.MERCADOPAGO_QR_POS_ID;
  if(!posId)throw new Error('El QR de Mercado Pago todavía no está configurado.');
  const ref=previousOrderId
    ? 'qr-'+createHash('sha256').update(row.id+':'+previousOrderId).digest('hex').slice(0,48)
    : row.id;
  const title=(row.kind==='ENTRY'?'Inscripción a ':'Creación de ')+row.tournamentName;
  const amount=(row.amountCents/100).toFixed(2);
  // Un intento previo sin respuesta guardada debe conservar su clave y su cuerpo.
  const legacyAttempt=!previousOrderId && !row.qrExternalReference;
  const durationMs=legacyAttempt?legacyQrDuration(row):QR_DURATION_MS;
  const duration=legacyAttempt?`PT${Math.floor(durationMs/60_000)}M${(durationMs/1000)%60}S`:'PT5M';
  const order=await mp('/v1/orders',{
    type:'qr',total_amount:amount,description:`ProveIt Club - ${title}`.slice(0,150),
    external_reference:ref,expiration_time:duration,
    config:{qr:{external_pos_id:posId,mode:'dynamic'}},
    transactions:{payments:[{amount}]},
    items:[{title:title.slice(0,150),unit_price:amount,quantity:1,unit_measure:'unit'}],
  },'POST',{'X-Idempotency-Key':previousOrderId?ref:`qr-${legacyAttempt?'v2':'v3'}-${row.id}`});
  const qrPayload=order?.type_response?.qr_data;
  if(!validQrOrder(row,order,order?.id,ref) || typeof qrPayload!=='string' || !qrPayload || qrPayload.length>12000) {
    throw new Error('Mercado Pago no devolvió un QR válido.');
  }
  const issued=Date.parse(order.created_date || order.date_created);
  const qrExpiresAt=new Date((Number.isFinite(issued)?issued:Date.now())+durationMs).toISOString();
  const updatedAt=new Date().toISOString();
  await db.send(new UpdateCommand({
    TableName:table('PAYMENT_TABLE_NAME'),Key:{id:row.id},
    UpdateExpression:'SET paymentProvider=:provider,paymentOrderId=:order,qrPayload=:qr,qrExternalReference=:ref,qrExpiresAt=:expiry,updatedAt=:now REMOVE leaseUntil,lastCheckedAt',
    ConditionExpression:'leaseUntil=:lease AND #s=:pending AND attribute_not_exists(deletedAt) AND '+(previousOrderId?'paymentOrderId=:previous':'attribute_not_exists(paymentOrderId)'),
    ExpressionAttributeNames:{'#s':'status'},
    ExpressionAttributeValues:{':provider':'MERCADOPAGO_QR',':order':order.id,':qr':qrPayload,':ref':ref,':expiry':qrExpiresAt,':now':updatedAt,':lease':lease,':pending':'PENDING',...(previousOrderId?{':previous':previousOrderId}:{})},
  }));
  return publicCheckout({...row,paymentProvider:'MERCADOPAGO_QR',paymentOrderId:order.id,qrPayload,qrExpiresAt,updatedAt});
}

export async function renewMercadoPagoQr(row:any) {
  if(row.paymentProvider!=='MERCADOPAGO_QR' || row.status!=='PENDING' || row.deletedAt || row.paymentMode!==mode())return publicCheckout(row);
  if(!row.paymentOrderId)return ensureCheckout(row,row.createdBySub);
  if(Date.parse(qrExpiry(row) || '')>Date.now())return publicCheckout(row);

  const previous=row.paymentOrderId, lease=Date.now()+45_000;
  try {
    await db.send(new UpdateCommand({
      TableName:table('PAYMENT_TABLE_NAME'),Key:{id:row.id},UpdateExpression:'SET leaseUntil=:lease',
      ConditionExpression:'paymentOrderId=:previous AND #s=:pending AND attribute_not_exists(deletedAt) AND (attribute_not_exists(leaseUntil) OR leaseUntil < :now)',
      ExpressionAttributeNames:{'#s':'status'},
      ExpressionAttributeValues:{':previous':previous,':pending':'PENDING',':lease':lease,':now':Date.now()},
    }));
  } catch(error) {
    if((error as Error).name!=='ConditionalCheckFailedException')throw error;
    return publicCheckout(await read('PAYMENT_TABLE_NAME',row.id));
  }

  const path='/v1/orders/'+encodeURIComponent(previous);
  try {
    let order=await mp(path);
    if(!validQrOrder(row,order,previous))throw new Error('No pudimos verificar el estado del QR anterior.');
    if(order.status==='created' && Date.parse(row.expiresAt)>Date.now()){
      try {await mp(path+'/cancel',undefined,'POST',{'X-Idempotency-Key':'cancel-qr-'+previous});}
      catch { /* Ante una respuesta ambigua confirma el estado antes de emitir otro QR. */ }
      order=await mp(path);
      if(!validQrOrder(row,order,previous))throw new Error('No pudimos verificar el estado del QR anterior.');
    }
    if(order.status==='processed'){
      await applyQrOrder(row,order,previous);
      return publicCheckout(await read('PAYMENT_TABLE_NAME',row.id));
    }
    if(Date.parse(row.expiresAt)<=Date.now())throw new Error('La solicitud de pago venció. Volvé al torneo o creá un borrador nuevo.');
    if(!['expired','canceled'].includes(order.status))throw new Error('Mercado Pago todavía está verificando el QR anterior. Consultá el pago antes de pedir otro.');
    if(row.kind==='ENTRY'){
      const terms=JSON.parse(row.payload);
      const invitation=await read('INVITATION_TABLE_NAME',terms.invitationId);
      const tournament=await read('TOURNAMENT_TABLE_NAME',row.tournamentId);
      assertActiveTournament(tournament);
      if(!invitation || invitation.recipientSub!==row.createdBySub || invitation.status!=='PENDING' ||
        tournament.winnerProfileId || tournament.status==='COMPLETED' ||
        (tournament.termsVersion || 0)!==terms.termsVersion || (invitation.termsVersion || 0)!==terms.termsVersion ||
        tournament.participantIds?.[row.rosterIndex]!==row.participantProfileId || tournament.rosterStatuses?.[row.rosterIndex]!=='PENDING' ||
        tournament.entryFeeCents!==row.amountCents)throw new Error('La inscripción cambió. Volvé al torneo para revisar las condiciones.');
    }
    return await createQrOrder(row,lease,previous);
  } finally {
    await db.send(new UpdateCommand({
      TableName:table('PAYMENT_TABLE_NAME'),Key:{id:row.id},UpdateExpression:'REMOVE leaseUntil',
      ConditionExpression:'leaseUntil=:lease',ExpressionAttributeValues:{':lease':lease},
    })).catch(()=>{});
  }
}
export async function finishEntry(row:any){
 if(row.kind!=='ENTRY' || row.status!=='APPROVED' || row.deletedAt)return false;
 try{const terms=JSON.parse(row.payload);const invitation=await respond({identity:{sub:row.createdBySub},arguments:{invitationId:terms.invitationId,accept:true,acceptTerms:true,termsVersion:terms.termsVersion,acceptOrganizerDecision:terms.acceptOrganizerDecision}});
  if(invitation.status!=='ACCEPTED')return false;
  await db.send(new UpdateCommand({TableName:table('PAYMENT_TABLE_NAME'),Key:{id:row.id},UpdateExpression:'SET entryConfirmed=:yes',ConditionExpression:'#s=:approved AND attribute_not_exists(deletedAt)',ExpressionAttributeNames:{'#s':'status'},ExpressionAttributeValues:{':yes':true,':approved':'APPROVED'}}));return true;
 }catch{console.warn('entry_acceptance_pending',{checkoutId:row.id});return false;}
}
export async function reconcilePayment(paymentId:string) {
  if(!/^\d{1,30}$/.test(paymentId))return;
  // El cuerpo del webhook y el retorno del navegador nunca son prueba del cobro.
  const payment=await mp('/v1/payments/'+paymentId);
  if(!/^[0-9a-f-]{36}$/i.test(payment.external_reference || ''))return;
  const row=await read('PAYMENT_TABLE_NAME',payment.external_reference);
  if(!row || !row.collectorId || String(payment.collector_id)!==row.collectorId)return;
  if(payment.live_mode!==(row.paymentMode==='LIVE') || row.paymentMode!==mode() || payment.currency_id!=='ARS')return;
  const amount=Number(payment.transaction_amount);
  if(!Number.isFinite(amount) || Math.round(amount*100)!==row.amountCents)return;
  if(payment.metadata?.proveit_checkout!==row.id)return;
  if((row.paymentProvider || 'MERCADOPAGO')!=='MERCADOPAGO')return;
  await applyVerifiedPayment(row,payment);
}
export async function reconcileMercadoPagoQrOrder(checkoutId:string) {
  if(!/^[0-9a-f-]{36}$/i.test(checkoutId || ''))return;
  const target=await read('PAYMENT_TABLE_NAME',checkoutId),orderId=target?.paymentOrderId;
  return reconcileMercadoPagoQrTarget(target,orderId);
}
export async function reconcileMercadoPagoQrOrderById(orderId:string) {
  if(!/^ORD[A-Za-z0-9]{10,40}$/.test(orderId || ''))return;
  const result=await db.send(new QueryCommand({TableName:table('PAYMENT_TABLE_NAME'),IndexName:'byPaymentOrder',KeyConditionExpression:'paymentOrderId=:orderId',ExpressionAttributeValues:{':orderId':orderId},Limit:1}));
  return reconcileMercadoPagoQrTarget(result.Items?.[0],orderId);
}
async function reconcileMercadoPagoQrTarget(target:any,orderId:string) {
  if(!target || !/^ORD[A-Za-z0-9]{10,40}$/.test(orderId || '') || target.paymentOrderId!==orderId || target.paymentProvider!=='MERCADOPAGO_QR' || target.paymentMode!==mode())return false;
  const order=await mp('/v1/orders/'+encodeURIComponent(orderId));
  if(!validQrOrder(target,order,orderId))return false;
  await applyQrOrder(target,order,orderId);
  return true;
}
function validQrOrder(target:any,order:any,orderId:string,ref=target.qrExternalReference || target.id){
  const amount=Number(order?.total_amount);
  return /^ORD[A-Za-z0-9]{10,40}$/.test(orderId || '') && order?.id===orderId &&
    order.external_reference===ref && (order.currency || order.currency_id)==='ARS' &&
    Number.isFinite(amount) && Math.round(amount*100)===target.amountCents;
}
async function applyQrOrder(target:any,order:any,orderId:string){
  const amount=Number(order.total_amount);
  const partialRefund=order.status_detail==='partially_refunded' || (Number(order.transactions?.payments?.[0]?.refunded_amount || 0)>0 && Number(order.transactions.payments[0].refunded_amount)<amount);
  const reversed=order.status==='refunded' && !partialRefund;
  if(reversed || order.status==='processed'){
    const payment={id:orderId,status:reversed?'refunded':'approved',transaction_amount:amount,currency_id:'ARS',transaction_amount_refunded:reversed?amount:0,external_reference:target.id,metadata:{proveit_checkout:target.id},live_mode:target.paymentMode==='LIVE'};
    await applyVerifiedPayment(target,payment);
  }
}
async function expireExternal(row:any,now:string){
  if(row.preferenceId)await mp('/checkout/preferences/'+encodeURIComponent(row.preferenceId),{expires:true,expiration_date_to:now},'PUT').catch(()=>{console.warn('preference_expiration_pending');});
}
async function applyVerifiedPayment(row:any,payment:any) {
  const now=new Date().toISOString();
  if(row.kind==='ENTRY'){await reconcileEntry(row,payment);return;}
  if(['refunded','charged_back'].includes(payment.status) && row.paymentId===String(payment.id)) {
    if(row.status==='REVERSED')return;
    // Se conserva el registro: nunca se borra el torneo ni se inicia una devolución.
    await db.send(new TransactWriteCommand({TransactItems:[
      {Update:{TableName:table('PAYMENT_TABLE_NAME'),Key:{id:row.id},UpdateExpression:'SET #s=:s, updatedAt=:now',ConditionExpression:'paymentId=:pid',ExpressionAttributeNames:{'#s':'status'},ExpressionAttributeValues:{':s':'REVERSED',':now':now,':pid':String(payment.id)}}},
      {Update:{TableName:table('TOURNAMENT_TABLE_NAME'),Key:{id:row.id},UpdateExpression:'SET creationPaymentStatus=:s, updatedAt=:now, membershipRevision=if_not_exists(membershipRevision,:zero)+:one',ConditionExpression:'attribute_exists(id)',ExpressionAttributeValues:{':s':'REVERSED',':now':now,':zero':0,':one':1}}},
    ]}));return;
  }
  if(payment.status!=='approved' || Number(payment.transaction_amount_refunded || 0)>0 || row.status==='REVERSED')return;
  const expire=()=>expireExternal(row,now);
  if(row.status==='APPROVED'){if(row.paymentId===String(payment.id))await expire();return;}
  if(row.deletedAt || await read('CLAIM_TABLE_NAME','deleted-account:'+row.createdBySub)) {await expire();return;}
  const payload=JSON.parse(row.payload);
  // Una única transacción publica torneo, invitaciones y recibo interno.
  const tournament={...payload.tournament,creationPaymentStatus:'APPROVED',paymentMode:row.paymentMode,updatedAt:now};
  try {await db.send(new TransactWriteCommand({TransactItems:[
    {Put:{TableName:table('CLAIM_TABLE_NAME'),Item:{id:'payment:'+String(payment.id),accountSub:row.createdBySub,createdAt:now,updatedAt:now,__typename:'UniqueClaim'},ConditionExpression:'attribute_not_exists(id)'}},
    {Put:{TableName:table('TOURNAMENT_TABLE_NAME'),Item:tournament,ConditionExpression:'attribute_not_exists(id)'}},
    ...payload.invites.map((invite:any)=>({Put:{TableName:table('INVITATION_TABLE_NAME'),Item:{...invite,createdAt:now,updatedAt:now},ConditionExpression:'attribute_not_exists(id)'}})),
    {Update:{TableName:table('PAYMENT_TABLE_NAME'),Key:{id:row.id},UpdateExpression:'SET #s=:approved, paymentId=:pid, updatedAt=:now',ConditionExpression:'#s=:pending AND attribute_not_exists(deletedAt)',ExpressionAttributeNames:{'#s':'status'},ExpressionAttributeValues:{':approved':'APPROVED',':pending':'PENDING',':pid':String(payment.id),':now':now}}},
    {ConditionCheck:{TableName:table('CLAIM_TABLE_NAME'),Key:{id:'deleted-account:'+row.createdBySub},ConditionExpression:'attribute_not_exists(id)'}},
  ]}));}
  catch(error) {if((error as Error).name!=='TransactionCanceledException' || (await read('PAYMENT_TABLE_NAME',row.id))?.status!=='APPROVED')throw error;}
  // Reduce la posibilidad de volver a pagar usando un enlace guardado.
  // Si el proveedor falla, la siguiente conciliación vuelve a intentarlo.
  await expire();
}

async function reconcileEntry(row:any,payment:any){
 const now=new Date().toISOString();
 const expire=()=>expireExternal(row,now);
 if((['refunded','charged_back'].includes(payment.status) || Number(payment.transaction_amount_refunded || 0)>0) && row.paymentId===String(payment.id)){
  if(row.status==='REVERSED')return;
  // El historial queda intacto, pero se bloquea el inicio o la decisión de un torneo impago.
  for(let attempt=0;attempt<4;attempt++){
   const t=await read('TOURNAMENT_TABLE_NAME',row.tournamentId),payments=t?.entryPaymentStatuses ? [...t.entryPaymentStatuses] : [];
   if(t){payments[row.rosterIndex]='REVERSED';}
   try{await db.send(new TransactWriteCommand({TransactItems:[
    {Update:{TableName:table('PAYMENT_TABLE_NAME'),Key:{id:row.id},UpdateExpression:'SET #s=:reversed,updatedAt=:now',ConditionExpression:'paymentId=:pid',ExpressionAttributeNames:{'#s':'status'},ExpressionAttributeValues:{':reversed':'REVERSED',':now':now,':pid':String(payment.id)}}},
    ...(t?[{Update:{TableName:table('TOURNAMENT_TABLE_NAME'),Key:{id:t.id},UpdateExpression:'SET entryPaymentStatuses=:payments,updatedAt=:now,membershipRevision=:next',ConditionExpression:'membershipRevision=:old',ExpressionAttributeValues:{':payments':payments,':now':now,':next':(t.membershipRevision || 0)+1,':old':t.membershipRevision || 0}}}]:[]),
   ]}));return;}catch(e){if((e as Error).name!=='TransactionCanceledException' || attempt===3)throw e;}
  }return;
 }
 if(payment.status!=='approved' || Number(payment.transaction_amount_refunded || 0)>0 || row.status==='REVERSED')return;
 if(row.status==='APPROVED'){if(row.paymentId===String(payment.id)){await finishEntry(row);await expire();}return;}
 // El recibo se conserva incluso si el organizador canceló o cambiaron las reglas.
 try{await db.send(new TransactWriteCommand({TransactItems:[
  {Put:{TableName:table('CLAIM_TABLE_NAME'),Item:{id:'payment:'+String(payment.id),accountSub:row.createdBySub,createdAt:now,updatedAt:now,__typename:'UniqueClaim'},ConditionExpression:'attribute_not_exists(id)'}},
  {Update:{TableName:table('PAYMENT_TABLE_NAME'),Key:{id:row.id},UpdateExpression:'SET #s=:approved,paymentId=:pid,updatedAt=:now',ConditionExpression:'#s=:pending',ExpressionAttributeNames:{'#s':'status'},ExpressionAttributeValues:{':approved':'APPROVED',':pending':'PENDING',':pid':String(payment.id),':now':now}}},
 ]}));}catch(e){if((e as Error).name!=='TransactionCanceledException' || (await read('PAYMENT_TABLE_NAME',row.id))?.status!=='APPROVED')throw e;}
 await finishEntry(await read('PAYMENT_TABLE_NAME',row.id));await expire();
}
