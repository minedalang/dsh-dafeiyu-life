const ACCOUNT_SCOPE=/^[a-f0-9]{16}$/

export function resolveLifeWillingnessScope({platformReady=false,trustedAccountTag='',localSessionScope=''}={}){
  const account=String(trustedAccountTag||''),local=String(localSessionScope||'')
  return platformReady&&ACCOUNT_SCOPE.test(account)?account:local
}

export function isLocalLifeWillingnessScope(scope,{platformReady=false,trustedAccountTag='',localSessionScope=''}={}){
  const account=String(trustedAccountTag||''),local=String(localSessionScope||'')
  return Boolean(local&&scope===local&&!(platformReady&&ACCOUNT_SCOPE.test(account)))
}
