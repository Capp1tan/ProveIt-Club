import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { confirmClubPhone, confirmUserAttribute, fetchUserAttributes, loadProfile, sendUserAttributeVerificationCode, updateUserAttribute } from '../../auth-client.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import './AuthPage.css';

const countries = [['AR','Argentina','+549'],['CL','Chile','+56'],['PY','Paraguay','+595'],['UY','Uruguay','+598'],['PE','Perú','+51'],['BR','Brasil','+55']];
const countryFor = (number='') => number.startsWith('+549') || number.startsWith('+54') ? 'AR' : number.startsWith('+56') ? 'CL' : number.startsWith('+595') ? 'PY' : number.startsWith('+598') ? 'UY' : number.startsWith('+51') ? 'PE' : number.startsWith('+55') ? 'BR' : '';
function phoneValue(country, value) {
  const raw=value.trim();
  if(raw.startsWith('+'))return `+${raw.replace(/\D/g,'')}`;
  return (countries.find(([id])=>id===country)?.[2] || '')+raw.replace(/\D/g,'').replace(/^0+/, '');
}
function spanishError(error,fallback){
  const messages={
    CodeDeliveryFailureException:'No pudimos enviar el SMS. Revisá el número e intentá nuevamente.',
    InvalidSmsRoleAccessPolicyException:'El servicio de SMS todavía no está habilitado en AWS. Contactá al administrador.',
    InvalidSmsRoleTrustRelationshipException:'El servicio de SMS todavía no está habilitado en AWS. Contactá al administrador.',
    LimitExceededException:'Se alcanzó el límite temporal de mensajes. Esperá unos minutos antes de pedir otro código.',
    TooManyRequestsException:'Se alcanzó el límite temporal de solicitudes. Esperá unos minutos e intentá otra vez.',
    TooManyFailedAttemptsException:'Hubo demasiados intentos incorrectos. Pedí un código nuevo más tarde.',
    CodeMismatchException:'El código no coincide. Revisá el SMS e intentá nuevamente.',
    ExpiredCodeException:'El código venció. Pedí uno nuevo para continuar.',
    AliasExistsException:'Ese teléfono ya está asociado a otra cuenta de ProveIt.',
  };
  if(messages[error?.name])return messages[error.name];
  const message=String(error?.message || '');
  return /[áéíóúñ¿¡]/i.test(message)?message:fallback;
}

export default function VerifyPhonePage() {
  const { status, phoneVerified, refresh }=useAuth();
  const location=useLocation(),navigate=useNavigate();
  const forceEdit=new URLSearchParams(location.search).get('cambiar')==='1';
  const [country,setCountry]=useState('');
  const [phone,setPhone]=useState('');
  const [code,setCode]=useState('');
  const [step,setStep]=useState('phone');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [isError,setIsError]=useState(false);

  useEffect(()=>{
    let active=true;
    if(status!=='signed-in')return undefined;
    void Promise.all([fetchUserAttributes(),loadProfile({includePrivate:true})]).then(async([attributes,loaded])=>{
      if(!active)return;
      const number=attributes.phone_number || '';
      let signupDraft={};try{signupDraft=JSON.parse(sessionStorage.getItem('proveit:signup-country') || '{}');}catch{}
      setPhone(number || (signupDraft.email===attributes.email?.toLowerCase()?signupDraft.phone || '':''));
      let preferred=countryFor(number) || loaded.account?.country || '';
      if(signupDraft.email===attributes.email?.toLowerCase())preferred=countryFor(number) || signupDraft.phoneCountry || signupDraft.country || preferred;
      setCountry(preferred);
      if(attributes.phone_number_verified==='true' && preferred && !forceEdit){
        setBusy(true);
        try{await confirmClubPhone(preferred);if(active){await refresh();navigate(location.state?.from || '/perfil',{replace:true});}}
        catch(error){if(active){setMessage(error?.message || 'No pudimos asociar el teléfono verificado.');setIsError(true);}}
        finally{if(active)setBusy(false);}
      }
    }).catch(error=>{if(active){setMessage(error?.message || 'No pudimos cargar los datos de tu teléfono.');setIsError(true);}});
    return()=>{active=false;};
  },[status,forceEdit]);

  useEffect(()=>{
    if(status==='signed-in' && phoneVerified===true && !forceEdit)navigate(location.state?.from || '/perfil',{replace:true});
  },[status,phoneVerified,forceEdit]);

  async function requestCode(event){
    event.preventDefault();if(busy)return;
    if(!country){setMessage('Elegí el país de tu teléfono.');setIsError(true);return;}
    const number=phoneValue(country,phone);
    if(number.length<9 || number.length>16){setMessage('Ingresá un número válido con código de país.');setIsError(true);return;}
    setBusy(true);setMessage('Enviando código por SMS…');setIsError(false);
    try{
      const result=await updateUserAttribute({userAttribute:{attributeKey:'phone_number',value:number}});
      if(result.nextStep?.updateAttributeStep==='CONFIRM_ATTRIBUTE_WITH_CODE'){
        setStep('code');setMessage('Te enviamos un código por SMS. Ingresalo para confirmar que el teléfono es tuyo.');
      }else{
        await confirmClubPhone(country);
        await refresh();navigate(location.state?.from || '/perfil',{replace:true});
      }
    }catch(error){setMessage(spanishError(error,'No pudimos enviar el SMS. Revisá el número e intentá otra vez.'));setIsError(true);}
    finally{setBusy(false);}
  }

  async function confirmCode(event){
    event.preventDefault();if(busy)return;
    setBusy(true);setMessage('Verificando el código…');setIsError(false);
    try{
      await confirmUserAttribute({userAttributeKey:'phone_number',confirmationCode:code.trim()});
      await confirmClubPhone(country);
      await refresh();
      navigate(location.state?.from || '/perfil',{replace:true});
    }catch(error){setMessage(spanishError(error,'El código no es válido o venció. Pedí otro e intentá nuevamente.'));setIsError(true);}
    finally{setBusy(false);}
  }

  async function resend(){
    if(busy)return;setBusy(true);setMessage('Solicitando otro código…');setIsError(false);
    try{await sendUserAttributeVerificationCode({userAttributeKey:'phone_number'});setMessage('Te enviamos otro código por SMS.');}
    catch(error){setMessage(spanishError(error,'No pudimos reenviar el código.'));setIsError(true);}
    finally{setBusy(false);}
  }

  if(status!=='signed-in')return <main className="react-auth-page"><section className="react-auth-card"><p className="react-eyebrow">PROVEIT CLUB · SEGURIDAD</p><h1>Iniciá sesión</h1><p>Necesitás entrar para verificar el teléfono de tu cuenta.</p><Link className="react-primary" to="/ingresar">Ir a ingresar ↗</Link></section></main>;
  return <main className="react-auth-page"><section className="react-auth-card">
    <p className="react-eyebrow">PROVEIT CLUB · SEGURIDAD DE CUENTA</p>
    <h1>Verificá tu teléfono.</h1>
    <p>Usamos un código por SMS para confirmar que controlás este número y limitar cuentas duplicadas. El teléfono queda privado.</p>
    <form className="react-auth-form" onSubmit={step==='phone'?requestCode:confirmCode}>
      {step==='phone' ? <>
        <label>País<select required value={country} onChange={event=>setCountry(event.target.value)} disabled={busy}><option value="">Elegí tu país</option>{countries.map(([id,name,prefix])=><option key={id} value={id}>{name} ({prefix})</option>)}</select></label>
        <label>Teléfono privado<input required type="tel" autoComplete="tel" maxLength={24} value={phone} onChange={event=>setPhone(event.target.value)} disabled={busy} placeholder="Código de área y número" /><small>Incluí código de área. Si el número es correcto, podés dejar el que ya figura.</small></label>
        <button className="react-primary" type="submit" disabled={busy}>{busy?'Enviando…':'Enviar código por SMS'} <span aria-hidden="true">↗</span></button>
      </> : <>
        <label>Código SMS<input required inputMode="numeric" autoComplete="one-time-code" value={code} onChange={event=>setCode(event.target.value)} disabled={busy} /></label>
        <button className="react-primary" type="submit" disabled={busy}>{busy?'Verificando…':'Confirmar teléfono'} <span aria-hidden="true">↗</span></button>
        <button type="button" className="react-auth-secondary" onClick={resend} disabled={busy}>Reenviar código</button>
        <button type="button" className="react-auth-secondary" onClick={()=>{setStep('phone');setMessage('');setCode('');}} disabled={busy}>Cambiar teléfono</button>
      </>}
      {message&&<p className={`react-auth-message${isError?' is-error':''}`} role={isError?'alert':'status'}>{message}</p>}
    </form>
    <p className="react-auth-back"><Link to="/">Volver a ProveIt</Link></p>
  </section></main>;
}
