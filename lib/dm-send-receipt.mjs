/** Extract the platform message key from known MCP tool-result envelopes.
 * Never invent a receipt: an unrecognized success envelope remains uncertain.
 */
export function extractBiliDmReceiptId(value) {
  const seen=new Set();
  const exact=x=>typeof x==='number'?Number.isSafeInteger(x):x&&typeof x==='object'?Object.values(x).every(exact):true;
  const visit=(node,depth=0)=>{
    if(depth>6||node==null)return '';
    if(typeof node==='string'){
      const text=node.trim();
      if(!text||text.length>200_000||(!text.startsWith('{')&&!text.startsWith('[')))return '';
      try{return visit(JSON.parse(text),depth+1)}catch{return ''}
    }
    if(Array.isArray(node)){
      for(const item of node){const found=visit(item,depth+1);if(found)return found;}
      return '';
    }
    if(typeof node!=='object'||seen.has(node))return '';
    seen.add(node);
    for(const key of ['msg_key','message_key','msgKey']){
      const raw=node[key];
      if((typeof raw==='string'||typeof raw==='number')&&String(raw).trim()){
        const key=String(raw).trim();return exact(raw)&&key.length<=160?key:'';
      }
      if(raw&&typeof raw==='object'){
        try{
          const stable=Array.isArray(raw)?raw:Object.fromEntries(Object.entries(raw).sort(([a],[b])=>a.localeCompare(b)));
          const encoded=JSON.stringify(stable);
          if(encoded&&encoded!=='{}'&&encoded!=='[]')return exact(raw)&&encoded.length<=160?encoded:'';
        }catch{}
      }
    }
    for(const key of ['data','structuredContent','content','result','output','text']){
      const found=visit(node[key],depth+1);if(found)return found;
    }
    return '';
  };
  return visit(value);
}

// Structured transport diagnostics only; never infer success or replay from a failure.
export function dmSendFailureFacts(result){
  const failure_stage=['platform-code','receipt-missing','send-exception'].includes(result?.failure_stage)
    ?result.failure_stage:result?.success===true?'receipt-missing':'adapter-unconfirmed';
  return {failure_stage,...(Number.isSafeInteger(result?.platform_code)?{platform_code:result.platform_code}:{}),
    ...(['ResponseCodeException','NetworkException','TimeoutError','OutboundHeld','RuntimeError','ValueError','OSError','ConnectionError'].includes(result?.error_type)?{error_type:result.error_type}:{})};
}
export function dmSendFailureDiagnostic(result){
  const facts=dmSendFailureFacts(result);
  return `${facts.failure_stage}${facts.platform_code!==undefined?` code=${facts.platform_code}`:''}${facts.error_type?` type=${facts.error_type}`:''}`;
}

// Optional passive SDK wire evidence. These fields are not delivery evidence.
export function dmSendWireDiagnostic(result){
  const d=result?.send_diagnostic;
  if(!d||typeof d!=='object')return '';
  const fields=[];
  if(['observer-unavailable','not-observed','form-unavailable','form-observed'].includes(d.wire))fields.push('wire='+d.wire);
  if(typeof d.sdk_version==='string'&&/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(d.sdk_version))fields.push('sdk='+d.sdk_version);
  for(const key of ['post_count','text_utf8_bytes','form_content_utf8_bytes','http_status'])if(Number.isSafeInteger(d[key])&&d[key]>=0&&d[key]<=100000)fields.push(key+'='+d[key]);
  if(Number.isSafeInteger(d.response_platform_code)&&Math.abs(d.response_platform_code)<=999999999)fields.push('response_platform_code='+d.response_platform_code);
  for(const key of ['response_message_present','platform_dm_restricted','sender_present','credential_csrf_present','credential_session_present','credential_device_present','receiver_positive_int','sender_matches','receiver_matches','receiver_type_matches','message_type_matches','content_matches','csrf_present','csrf_matches','timestamp_present','device_present','wbi_present']){
    if(typeof d[key]==='boolean')fields.push(key+'='+Number(d[key]));
  }
  return fields.join(' ');
}

// Evidence, not a delivery verdict. Only the actual observed POST can establish
// a platform response; SDK exceptions alone may originate before that request.
export function dmSendFailureEvidence(result){
  const d=result?.send_diagnostic
  if(result?.success!==false||d?.post_count!==1||!Number.isSafeInteger(d.response_platform_code)||
    d.response_platform_code===0||d.response_platform_code!==result.platform_code)return null
  return {source:'dm-post',platformCode:d.response_platform_code,messagePresent:d.response_message_present===true}
}

// The MCP caller already authenticated and dispatched this exact request.
// The manual wrapper independently returns the actual receiver; never use a
// nested key from a failed, mismatched or unrecognized wrapper.
export function confirmedDmTextReceipt(tool,args,value){
  if(!['bili_send_message','bili_send_message_manual','bili_reply_existing_dm_manual'].includes(tool))return '';
  let row=value;
  if(typeof row==='string')try{row=JSON.parse(row)}catch{return ''}
  if(tool==='bili_send_message')return row?.success===true?extractBiliDmReceiptId(row):'';
  return row?.ok===true&&row.action==='dm'&&String(row.receiver_uid)===String(args?.receiver_uid)&&row.receipt?.success===true
    ?extractBiliDmReceiptId(row.receipt):'';
}
